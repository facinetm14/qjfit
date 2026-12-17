import { inject, injectable } from "inversify";
import type { Redis } from "ioredis";
import type { MatchTicketStorePort } from "../../../../application/ports/match-ticket-store.port.js";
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
  return `match-ticket:${id}`;
}

@injectable()
export class RedisMatchTicketStoreAdapter implements MatchTicketStorePort {
  private readonly skillEvidence = new Map<string, NonNullable<CompletedMatchTicket["skillEvidenceByJob"]>>();

  constructor(@inject(TYPES.RedisClient) private readonly redis: Redis) {}

  async createPending(id: string, createdAt: Date): Promise<void> {
    await this.write({ id, status: "pending", createdAt });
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
    if (!skillEvidenceByJob?.size) {
      await this.write(completed);
      return;
    }

    // A poll can observe completion as soon as Redis accepts the write.
    const evidence = Object.fromEntries(skillEvidenceByJob);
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
