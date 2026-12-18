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
const TRANSACTION_TIMEOUT_MS = 1_500;
const LAST_VALID_DATE_MS = 8_640_000_000_000_000;

function validInstant(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= LAST_VALID_DATE_MS;
}
const OUTAGE_RETRY_MS = 60_000;

// A GET/CAS retry avoids WATCH state on a shared Redis connection. Exact
// comparison of the revisioned envelope prevents an ABA race after a reset.
const compareAndSwap = `
  local serverTime = redis.call('TIME')
  local now = tonumber(serverTime[1]) * 1000 + math.floor(tonumber(serverTime[2]) / 1000)
  if now >= tonumber(ARGV[4]) then return 2 end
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

function liveProbe(state: ScoringCapacityState | null, probeId: string, now: number): boolean {
  return state?.circuit?.state === "probing" && state.circuit.id === probeId && state.circuit.expiresAt > now;
}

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

  async overload(retryAfter: string | null, probeId?: string): Promise<boolean> {
    try {
      return await this.transact((current, now) => {
        const circuit = current?.circuit;
        if (probeId !== undefined && (!circuit || circuit.state !== "probing" || !liveProbe(current, probeId, now))) {
          return { result: false };
        }
        const validForMs = probeId !== undefined && circuit?.state === "probing" ? circuit.expiresAt - now : undefined;
        return { next: recordProviderOverload(current, retryAfter, now), result: true, ...(validForMs === undefined ? {} : { validForMs }) };
      });
    } catch {
      return false;
    }
  }

  async finishProbe(probeId: string, validScores: number): Promise<boolean> {
    try {
      return await this.transact((current, now) => {
        if (!current || current.circuit?.state !== "probing" || !liveProbe(current, probeId, now)) {
          return { result: false };
        }
        return {
          next: recordProbeResult(current, { now, probeId, validScores }),
          result: true,
          validForMs: current.circuit.expiresAt - now,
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
      readonly validForMs?: number;
    },
  ): Promise<T> {
    const deadline = Date.now() + TRANSACTION_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Scoring capacity transaction timed out")), TRANSACTION_TIMEOUT_MS);
    });
    try {
      return await Promise.race([timeout, this.transactWithin(deadline, transition)]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async transactWithin<T>(
    deadline: number,
    transition: (current: ScoringCapacityState | null, now: number) => {
      readonly next?: ScoringCapacityState;
      readonly result: T;
      readonly validForMs?: number;
    },
  ): Promise<T> {
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS && Date.now() < deadline; attempt += 1) {
      const raw = await this.redis.get(this.key);
      if (Date.now() >= deadline) break;
      const current = readState(raw);
      const { next, result, validForMs } = transition(current?.state ?? null, this.now());
      if (next === undefined) return result;
      const writeDeadline = validForMs === undefined ? deadline : Math.min(deadline, Date.now() + validForMs);
      const updated = JSON.stringify({ revision: (current?.revision ?? 0) + 1, state: next });
      // Redis checks its own clock against the command deadline, so an offline
      // queued EVAL cannot debit later. An ACK lost after a timely write can
      // conservatively consume one slot, but no provider call uses that slot.
      const written = await this.redis.eval(
        compareAndSwap, 1, this.key, raw === null ? "missing" : "present", raw ?? "", updated, String(writeDeadline),
      );
      if (Date.now() >= writeDeadline || written === 2) break;
      if (written === 1) return result;
      if (written !== 0) throw new Error("Invalid scoring capacity CAS response");
    }
    throw new Error("Scoring capacity update contention");
  }
}
