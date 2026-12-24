import { afterEach, describe, expect, it, vi } from 'vitest';
import { canUploadForAvailability, scoringAvailabilityMessage, useScoringAvailability } from './useScoringAvailability.js';

describe('scoring availability before CV selection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('does not open a second probe and announces Paris resume times', () => {
    expect(canUploadForAvailability(null)).toBe(false);
    expect(canUploadForAvailability({ status: 'checking', enforced: true, probeAvailable: false })).toBe(false);
    expect(canUploadForAvailability({ status: 'checking', enforced: true, probeAvailable: true })).toBe(true);
    expect(canUploadForAvailability({ status: 'reserved', enforced: false })).toBe(true);
    expect(scoringAvailabilityMessage({ status: 'reserved', enforced: true, retryAt: '2026-07-24T12:00:00Z' }))
      .toContain('14:00 (heure de Paris)');
  });

  it('blocks CV upload when no source is configured even if scoring quotas are disabled', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status: 'source-unavailable', enforced: false, jobSourcesConfigured: false })));
    const flow = useScoringAvailability();
    flow.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.canUpload.value).toBe(false);
    expect(flow.message.value).toContain('Aucune source d’offres disponible');
    flow.stop();
  });

  it('uses a read-only request and rechecks when the announced outage is over', async () => {
    vi.useFakeTimers();
    const retryAt = new Date(Date.now() + 5_000).toISOString();
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ status: 'suspended', retryAt, enforced: true }, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ status: 'available', enforced: true }));
    vi.stubGlobal('fetch', fetch);
    const flow = useScoringAvailability();
    flow.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.canUpload.value).toBe(false);
    expect(fetch).toHaveBeenCalledWith('/api/scoring/availability', {
      cache: 'no-store', signal: expect.any(AbortSignal)
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(flow.canUpload.value).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    flow.stop();
  });

  it('preserves explicit opt-out but fails closed when the response is invalid', async () => {
    vi.useFakeTimers();
    const retryAt = new Date(Date.now() + 30_000).toISOString();
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ status: 'capacity-unavailable', retryAt, enforced: false }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ error: 'unknown shape' }, { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const flow = useScoringAvailability();
    flow.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(flow.canUpload.value).toBe(true);
    await flow.refresh();
    expect(flow.canUpload.value).toBe(false);
    expect(flow.availability.value?.status).toBe('capacity-unavailable');
    flow.stop();
  });
});
