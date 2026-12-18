import type { Redis } from "ioredis";
import {
  acquireScoringCall,
  inspectScoringAvailability,
  recordProbeResult,
  recordProviderOverload,
} from "../../../domain/scoring-capacity.js";
import type {
  ScoringCapacitySettings,
  ScoringCapacityState,
} from "../../../domain/scoring-capacity.js";

import type { CapacityAvailability, ScoringCallDecision, ScoringCapacityPort } from "../../../application/ports/scoring-availability.port.js";

const MAX_CAS_ATTEMPTS = 16;
const INSPECTION_TIMEOUT_MS = 1_500;
const LAST_VALID_DATE_MS = 8_640_000_000_000_000;

function validInstant(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= LAST_VALID_DATE_MS;
}
const OUTAGE_RETRY_MS = 60_000;

// A GET/CAS retry avoids WATCH state on a shared Redis connection. Exact
// comparison of the revisioned envelope prevents an ABA race after a reset.
const compareAndSwap = `
  local current = redis.call('GET', KEYS[1])
  if ARGV[1] == 'missing' then
    if current then return 0 end
  elseif current ~= ARGV[2] then
    return 0
  end
  redis.call('SET', KEYS[1], ARGV[3])
  return 1
`;

type RedisCommands = Pick<Redis, "get" | "eval">;

interface StoredCapacity {
  readonly revision: number;
  readonly state: ScoringCapacityState;
}

function readState(raw: string | null): StoredCapacity | null {
  if (raw === null) return null;
  const envelope = JSON.parse(raw) as Partial<StoredCapacity> | null;
  const state = envelope?.state;
  if (!envelope || !Number.isSafeInteger(envelope.revision) ||
      envelope.revision! < 1 || !state ||
      typeof state.dayKey !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(state.dayKey) ||
      !Number.isSafeInteger(state.calls) || state.calls < 0) {
    throw new Error("Invalid scoring capacity state");
  }
  const circuit = state.circuit;
  if (circuit !== undefined && (!circuit || !(
    (circuit.state === "open" && validInstant(circuit.resumeAt)) ||
    (circuit.state === "probing" && typeof circuit.id === "string" &&
      circuit.id.length > 0 && validInstant(circuit.expiresAt))
  ))) {
    throw new Error("Invalid scoring capacity circuit");
  }
  return { revision: envelope.revision!, state };
}

/**
 * Store one key for the whole shared provider quota pool, not one per IP.
 * Use a durable Redis deployment for quotas that must survive a restart.
 * This adapter does not store CV text or provider credentials.
 */
export class RedisScoringCapacityAdapter implements ScoringCapacityPort {
  private pendingInspection: Promise<CapacityAvailability> | undefined;

  constructor(
    private readonly redis: RedisCommands,
    private readonly settings: ScoringCapacitySettings,
    private readonly key = "qjfit:scoring-capacity:v1",
    private readonly now: () => number = Date.now,
    private readonly inspectionTimeoutMs = INSPECTION_TIMEOUT_MS,
  ) {}

  async inspect(): Promise<CapacityAvailability> {
    // A disconnected Redis client may queue GET for much longer than the UI can
    // wait. Bound the HTTP preflight, and do not enqueue repeated inspections.
    if (!this.pendingInspection) {
      this.pendingInspection = this.readAvailability().finally(() => {
        this.pendingInspection = undefined;
      });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.pendingInspection,
        new Promise<CapacityAvailability>((resolve) => {
          timer = setTimeout(() => resolve(this.unavailable()), this.inspectionTimeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async readAvailability(): Promise<CapacityAvailability> {
    try {
      const current = readState(await this.redis.get(this.key));
      return inspectScoringAvailability(current?.state ?? null, this.settings, this.now());
    } catch {
      return this.unavailable();
    }
  }

  async acquire(input: { readonly requestId: string; readonly hasOffers: boolean }): Promise<ScoringCallDecision> {
    if (!input.hasOffers) return { allowed: false, availability: await this.inspect() };
    try {
      return await this.transact<ScoringCallDecision>((current, now) => {
        const decision = acquireScoringCall(current, this.settings, { ...input, now });
        if (!decision.allowed) {
          return { result: { allowed: false, availability: decision.availability } };
        }
        const result = decision.probeId
          ? { allowed: true as const, probeId: decision.probeId }
          : { allowed: true as const };
        return { next: decision.state, result };
      });
    } catch {
      return this.mustFailClosed()
        ? { allowed: false, availability: this.unavailable() }
        : { allowed: true };
    }
  }

  async overload(retryAfter: string | null): Promise<boolean> {
    try {
      return await this.transact((current, now) => ({
        next: recordProviderOverload(current, retryAfter, now),
        result: true,
      }));
    } catch {
      return false;
    }
  }

  async finishProbe(probeId: string, validScores: number): Promise<boolean> {
    try {
      return await this.transact((current, now) => {
        if (current?.circuit?.state !== "probing" || current.circuit.id !== probeId) {
          return { result: false };
        }
        return {
          next: recordProbeResult(current, { now, probeId, validScores }),
          result: true,
        };
      });
    } catch {
      return false;
    }
  }

  private mustFailClosed(): boolean {
    // A personal operator's explicit ceiling is also binding during outages.
    return this.settings.publicZeroBudget || this.settings.dailyCalls !== null;
  }

  private unavailable(): CapacityAvailability {
    return this.mustFailClosed()
      ? { status: "capacity-unavailable", retryAt: this.now() + OUTAGE_RETRY_MS }
      : { status: "available" };
  }

  private async transact<T>(
    transition: (current: ScoringCapacityState | null, now: number) => {
      readonly next?: ScoringCapacityState;
      readonly result: T;
    },
  ): Promise<T> {
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const raw = await this.redis.get(this.key);
      const current = readState(raw);
      const { next, result } = transition(current?.state ?? null, this.now());
      if (next === undefined) return result;
      const updated = JSON.stringify({ revision: (current?.revision ?? 0) + 1, state: next });
      const written = await this.redis.eval(
        compareAndSwap, 1, this.key, raw === null ? "missing" : "present", raw ?? "", updated,
      );
      if (written === 1) return result;
      if (written !== 0) throw new Error("Invalid scoring capacity CAS response");
    }
    throw new Error("Scoring capacity update contention");
  }
}
