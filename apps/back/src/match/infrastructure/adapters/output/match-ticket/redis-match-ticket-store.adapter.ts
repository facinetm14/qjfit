import { inject, injectable } from "inversify";
import type { Redis } from "ioredis";
import type { MatchRequestClaim, MatchTicketStorePort } from "../../../../application/ports/match-ticket-store.port.js";
import type { MatchScoringResult } from "@scoring/domain/scored-job.entity.js";
import type { SkillEvidence } from "@scoring/domain/score.entity.js";
import type { CompletedMatchTicket, MatchTicket } from "../../../../domain/match-ticket.entity.js";
import { MATCH_TICKET_TTL_MS } from "../../../../domain/match-ticket-policy.js";
import {
  deserializeMatchTicket,
  serializeMatchTicket,
} from "./match-ticket.mapper.js";
import { TYPES } from "@composition-root/container/types.js";

function buildKey(id: string): string {
  return `match-ticket:v2:${id}`;
}

function buildClaimKey(requestId: string): string {
  return `match-claim:v2:${requestId}`;
}

@injectable()
export class RedisMatchTicketStoreAdapter implements MatchTicketStorePort {
  private readonly skillEvidence = new Map<string, NonNullable<CompletedMatchTicket["skillEvidenceByJob"]>>();

  constructor(@inject(TYPES.RedisClient) private readonly redis: Redis) {}

  async createPending(id: string, createdAt: Date): Promise<void> {
    await this.write({ id, status: "pending", createdAt });
  }

  async claimRequest(requestId: string, ticketId: string, fingerprint: string, createdAt: Date): Promise<MatchRequestClaim> {
    const record = JSON.stringify({ ticketId, fingerprint });
    // The deployment uses one Redis instance. Claim and initial ticket become visible together.
    const raw = await this.redis.eval(
      `local previous = redis.call('GET', KEYS[1])
       if previous then return previous end
       redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
       redis.call('SET', KEYS[2], ARGV[3], 'PX', ARGV[2])
       return ARGV[1]`,
      2, buildClaimKey(requestId), buildKey(ticketId), record, MATCH_TICKET_TTL_MS,
      serializeMatchTicket({ id: ticketId, status: "pending", createdAt }),
    );
    if (typeof raw !== "string") throw new Error("Could not claim the match request");
    const claimed = JSON.parse(raw) as { ticketId: string; fingerprint: string };
    if (claimed.fingerprint !== fingerprint) return { kind: "conflict" };
    return { kind: claimed.ticketId === ticketId ? "created" : "replay", ticketId: claimed.ticketId };
  }

  async discardClaim(requestId: string, ticketId: string, fingerprint: string, createdAt: Date): Promise<void> {
    // Cleanup is conditional: do not touch another generation or a finished ticket.
    await this.redis.eval(
      `if redis.call('GET', KEYS[1]) == ARGV[1] and redis.call('GET', KEYS[2]) == ARGV[2]
       then return redis.call('DEL', KEYS[1], KEYS[2]) end
       return 0`,
      2, buildClaimKey(requestId), buildKey(ticketId), JSON.stringify({ ticketId, fingerprint }),
      serializeMatchTicket({ id: ticketId, status: "pending", createdAt }),
    );
  }

  async markCompleted(
    id: string,
    scoring: MatchScoringResult,
    remaining?: number,
    skillEvidenceByJob?: ReadonlyMap<string, readonly SkillEvidence[]>,
  ): Promise<void> {
    const existing = await this.get(id);
    if (!existing) {
      return;
    }
    const completed: CompletedMatchTicket = {
      id,
      status: "completed",
      createdAt: existing.createdAt,
      ...scoring,
      ...(remaining === undefined ? {} : { remaining }),
    };
    // A poll can observe completion as soon as Redis accepts the write.
    const evidence = Object.fromEntries(skillEvidenceByJob ?? []);
    this.skillEvidence.set(id, evidence);
    const expiry = setTimeout(() => this.skillEvidence.delete(id), MATCH_TICKET_TTL_MS).unref();
    try {
      await this.write(completed);
    } catch (error) {
      clearTimeout(expiry);
      this.skillEvidence.delete(id);
      throw error;
    }
  }

  async markFailed(id: string, error: string, remaining?: number): Promise<void> {
    const existing = await this.get(id);
    if (!existing) {
      return;
    }
    await this.write({
      id,
      status: "failed",
      createdAt: existing.createdAt,
      error,
      ...(remaining === undefined ? {} : { remaining }),
    });
  }

  async get(id: string): Promise<MatchTicket | null> {
    const raw = await this.redis.get(buildKey(id));
    const ticket = raw ? deserializeMatchTicket(raw) : null;
    const skillEvidenceByJob = this.skillEvidence.get(id);
    return ticket?.status === "completed" && skillEvidenceByJob
      ? { ...ticket, skillEvidenceByJob }
      : ticket;
  }

  private async write(ticket: MatchTicket): Promise<void> {
    await this.redis.set(
      buildKey(ticket.id),
      serializeMatchTicket(ticket),
      "PX",
      MATCH_TICKET_TTL_MS,
    );
  }
}
