import { describe, expect, it } from 'vitest';
import { confirmRankingContext, evaluatedOfferDigests, incrementalSubmission, makeRankingContext } from './incremental-match.js';
import { forgetRanking, readRanking, saveRanking, SAVED_RANKING_TTL_MS } from './saved-ranking.js';

const criteria = { targetRole: 'Backend', minimumSalary: 45000, remotePolicy: 'Full' } as const;
const file = new File(['%PDF-fictif'], 'test.pdf');
const markdown = '# Profil fictif\nNode.js';
const revision = 'a'.repeat(64);
const key = 'b'.repeat(64);
const now = Date.parse('2026-12-01T10:00:00Z');

function storageMock() {
  const values = new Map<string, string>();
  return {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => { values.set(name, value); },
    removeItem: (name: string) => { values.delete(name); },
  };
}

describe('incremental ranking context', () => {
  it('hashes the exact reviewed text/file and pinned context, independently of publication', async () => {
    const baseline = await makeRankingContext(crypto, file, markdown, criteria, revision, key);
    expect(baseline?.contextDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(await makeRankingContext(crypto, file, markdown, { ...criteria, publishedWithinHours: '24' }, revision, key))
      .toEqual(baseline);
    for (const changed of [
      await makeRankingContext(crypto, file, markdown + '\n', criteria, revision, key),
      await makeRankingContext(crypto, new File(['%PDF-other'], 'test.pdf'), markdown, criteria, revision, key),
      await makeRankingContext(crypto, file, markdown, { ...criteria, targetRole: 'Data' }, revision, key),
      await makeRankingContext(crypto, file, markdown, { ...criteria, minimumSalary: 46000 }, revision, key),
      await makeRankingContext(crypto, file, markdown, { ...criteria, remotePolicy: 'Hybrid' }, revision, key),
      await makeRankingContext(crypto, file, markdown, criteria, 'c'.repeat(64), key),
      await makeRankingContext(crypto, file, markdown, criteria, revision, 'd'.repeat(64)),
    ]) expect(changed?.contextDigest).not.toEqual(baseline?.contextDigest);
    expect(await makeRankingContext(crypto, file, markdown, {}, revision, key)).toBeNull();
  });

  it('binds a full result to the backend revision that actually ran after a deploy race', async () => {
    const initial = (await makeRankingContext(crypto, file, markdown, criteria, revision, key))!;
    const currentRevision = 'c'.repeat(64);
    const current = await makeRankingContext(crypto, file, markdown, criteria, currentRevision, key);
    expect(await confirmRankingContext(crypto.subtle, initial, currentRevision)).toEqual(current);
    expect(await confirmRankingContext(crypto.subtle, initial, undefined)).toBeUndefined();
  });

  it('keeps 13 successful exact versions only after opt-in and loses them after erasure or expiry', async () => {
    const storage = storageMock();
    const context = (await makeRankingContext(crypto, file, markdown, criteria, revision, key))!;
    const matching = Array.from({ length: 10 }, (_, n) => ({ id: `job-${n}`, conditionsVersion: '1'.repeat(64) }));
    const fresh = Array.from({ length: 3 }, (_, n) => ({ id: `new-${n}`, conditionsVersion: '2'.repeat(64) }));
    const initial = await evaluatedOfferDigests(crypto.subtle, matching);
    expect(initial).toHaveLength(10);
    expect(incrementalSubmission(true, readRanking(storage, now), context)).toBeUndefined();
    const save = {
      analysedAt: new Date(now).toISOString(), offers: [],
      contextDigest: context.contextDigest, deviceKey: key,
    };
    expect(saveRanking(storage, { ...save, evaluatedOfferDigests: initial! }, now)).toBe(true);
    const previous = readRanking(storage, now);
    expect(incrementalSubmission(false, previous, context)).toBeUndefined();
    expect(incrementalSubmission(true, previous, context)?.evaluatedOfferDigests).toHaveLength(10);
    const all = await evaluatedOfferDigests(crypto.subtle, [...fresh, ...matching, { id: 'unknown' }], initial);
    expect(all).toHaveLength(13);
    expect(saveRanking(storage, { ...save, evaluatedOfferDigests: all! }, now + 1)).toBe(true);
    expect(incrementalSubmission(true, readRanking(storage, now + 1), context)?.evaluatedOfferDigests).toHaveLength(13);
    expect(forgetRanking(storage)).toBe(true);
    expect(incrementalSubmission(true, readRanking(storage, now + 1), context)).toBeUndefined();
    expect(saveRanking(storage, { ...save, evaluatedOfferDigests: all! }, now + 2)).toBe(true);
    expect(readRanking(storage, now + 2 + SAVED_RANKING_TTL_MS)).toBeNull();
  });
});
