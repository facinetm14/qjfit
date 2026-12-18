import type { Redis } from "ioredis";
import {
  acquireScoringCall,
  inspectScoringAvailability,
  recordProbeResult,
  recordProviderOverload,
} from "../../../domain/scoring-capacity.js";
import type {
  ScoringAvailability,
  ScoringCapacitySettings,
  ScoringCapacityState,
} from "../../../domain/scoring-capacity.js";

const MAX_CAS_ATTEMPTS = 16;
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
type CapacityAvailability = ScoringAvailability |
  { readonly status: "capacity-unavailable"; readonly retryAt: number };
type CallDecision =
  | { readonly allowed: true; readonly probeId?: string }
  | { readonly allowed: false; readonly availability: CapacityAvailability };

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
    (circuit.state === "open" && Number.isSafeInteger(circuit.resumeAt) && circuit.resumeAt >= 0) ||
    (circuit.state === "probing" && typeof circuit.id === "string" &&
      circuit.id.length > 0 && Number.isSafeInteger(circuit.expiresAt) && circuit.expiresAt >= 0)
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
export class RedisScoringCapacityAdapter {
  constructor(
    private readonly redis: RedisCommands,
    private readonly settings: ScoringCapacitySettings,
    private readonly key = "qjfit:scoring-capacity:v1",
    private readonly now: () => number = Date.now,
  ) {}

  async inspect(): Promise<CapacityAvailability> {
    try {
      const current = readState(await this.redis.get(this.key));
      return inspectScoringAvailability(current?.state ?? null, this.settings, this.now());
    } catch {
      return this.unavailable();
    }
  }

  async acquire(input: { readonly requestId: string; readonly hasOffers: boolean }): Promise<CallDecision> {
    if (!input.hasOffers) return { allowed: false, availability: await this.inspect() };
    try {
      return await this.transact<CallDecision>((current, now) => {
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
      return this.settings.publicZeroBudget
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

  private unavailable(): CapacityAvailability {
    return this.settings.publicZeroBudget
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
