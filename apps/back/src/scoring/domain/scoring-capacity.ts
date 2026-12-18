/**
 * Shared provider-capacity policy. Callers must store every read/modify/write
 * atomically across instances (e.g. Redis WATCH/MULTI). State contains no CV,
 * visitor IP, or provider credentials.
 */
const FALLBACK_WAIT_MS = 60_000;
const DEFAULT_PROBE_LEASE_MS = 120_000;
const parisClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parisParts(at: number) {
  const values = Object.fromEntries(
    parisClock.formatToParts(at).map(({ type, value }) => [type, Number(value)]),
  );
  return {
    year: values.year!,
    month: values.month!,
    day: values.day!,
    hour: values.hour!,
    minute: values.minute!,
    second: values.second!,
  };
}

function utcForParisWallTime(wallTimeAsUtc: number): number {
  // Both supported boundaries (midnight and 14:00) are unambiguous in Paris.
  // Compute the offset at the boundary, not the offset at the time of the request.
  let instant = wallTimeAsUtc;
  for (let i = 0; i < 3; i += 1) {
    const { year, month, day, hour, minute, second } = parisParts(instant);
    const localAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    if (localAsUtc === wallTimeAsUtc) return instant;
    instant += wallTimeAsUtc - localAsUtc;
  }
  return instant;
}

export function parisCapacityWindow(now: number) {
  const { year, month, day } = parisParts(now);
  return {
    dayKey: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    reserveUntil: utcForParisWallTime(Date.UTC(year, month - 1, day, 14)),
    nextDayAt: utcForParisWallTime(Date.UTC(year, month - 1, day + 1)),
  };
}

export interface ScoringCapacitySettings {
  readonly dailyCalls: number | null;
  readonly reserveUntilAfternoon: boolean;
  readonly ipQuotaEnabled: boolean;
  readonly publicZeroBudget: boolean;
}

export function scoringCapacitySettings(input: {
  readonly mode: "public" | "self-hosted";
  readonly model: string;
  readonly dailyCalls?: number | null;
  readonly reserveUntilAfternoon?: boolean;
  readonly ipQuotaEnabled?: boolean;
}): ScoringCapacitySettings {
  const isPublic = input.mode === "public";
  if (isPublic && !/^[^\s/:]+\/[^\s/:]+:free$/.test(input.model)) {
    throw new Error("Public scoring requires an explicitly pinned :free model");
  }
  const dailyCalls = input.dailyCalls ?? (isPublic ? 50 : null);
  if (dailyCalls !== null && (!Number.isSafeInteger(dailyCalls) || dailyCalls < 0)) {
    throw new Error("Daily scoring capacity must be a non-negative integer");
  }
  const reserveUntilAfternoon = isPublic || (input.reserveUntilAfternoon ?? false);
  if (reserveUntilAfternoon && dailyCalls === null) {
    throw new Error("An afternoon reserve requires a daily call limit");
  }
  return {
    dailyCalls,
    reserveUntilAfternoon,
    ipQuotaEnabled: isPublic || (input.ipQuotaEnabled ?? false),
    publicZeroBudget: isPublic,
  };
}

type Circuit =
  | { readonly state: "open"; readonly resumeAt: number }
  | { readonly state: "probing"; readonly id: string; readonly expiresAt: number };

export interface ScoringCapacityState {
  readonly dayKey: string;
  readonly calls: number;
  readonly circuit?: Circuit;
}

export type ScoringAvailability =
  | { readonly status: "available" }
  | { readonly status: "reserved" | "daily-limit" | "suspended"; readonly retryAt: number }
  | { readonly status: "checking"; readonly probeAvailable: boolean; readonly retryAt?: number };

function currentState(
  state: ScoringCapacityState | null,
  now: number,
): ScoringCapacityState {
  const { dayKey } = parisCapacityWindow(now);
  return state?.dayKey === dayKey
    ? state
    : { ...state, dayKey, calls: 0 };
}

export function inspectScoringAvailability(
  stored: ScoringCapacityState | null,
  settings: ScoringCapacitySettings,
  now: number,
): ScoringAvailability {
  const state = currentState(stored, now);
  const window = parisCapacityWindow(now);
  if (state.circuit?.state === "open" && now < state.circuit.resumeAt) {
    return { status: "suspended", retryAt: state.circuit.resumeAt };
  }
  if (settings.dailyCalls !== null && state.calls >= settings.dailyCalls) {
    return { status: "daily-limit", retryAt: window.nextDayAt };
  }
  if (settings.reserveUntilAfternoon && settings.dailyCalls !== null &&
      now < window.reserveUntil && state.calls >= Math.floor(settings.dailyCalls / 2)) {
    return { status: "reserved", retryAt: window.reserveUntil };
  }
  if (state.circuit?.state === "probing" && now < state.circuit.expiresAt) {
    return { status: "checking", probeAvailable: false, retryAt: state.circuit.expiresAt };
  }
  return state.circuit
    ? { status: "checking", probeAvailable: true }
    : { status: "available" };
}

export function acquireScoringCall(
  stored: ScoringCapacityState | null,
  settings: ScoringCapacitySettings,
  input: { readonly now: number; readonly requestId: string; readonly hasOffers: boolean },
):
  | { readonly allowed: true; readonly state: ScoringCapacityState; readonly probeId?: string }
  | { readonly allowed: false; readonly state: ScoringCapacityState; readonly availability: ScoringAvailability } {
  const state = currentState(stored, input.now);
  const availability = inspectScoringAvailability(state, settings, input.now);
  if (!input.hasOffers || (availability.status !== "available" &&
      !(availability.status === "checking" && availability.probeAvailable))) {
    return { allowed: false, state, availability };
  }
  const next = { ...state, calls: state.calls + 1 };
  if (availability.status === "checking") {
    return {
      allowed: true,
      probeId: input.requestId,
      state: { ...next, circuit: {
        state: "probing",
        id: input.requestId,
        expiresAt: input.now + DEFAULT_PROBE_LEASE_MS,
      } },
    };
  }
  return { allowed: true, state: next };
}

export function retryAfterTime(header: string | null, now: number): number {
  const value = header?.trim();
  if (value) {
    const isHttpDate = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value);
    const parsed = /^\d+$/.test(value)
      ? now + Number(value) * 1000
      : isHttpDate ? Date.parse(value) : NaN;
    if (Number.isFinite(parsed) && parsed <= 8_640_000_000_000_000) {
      return Math.max(now, parsed);
    }
  }
  return now + FALLBACK_WAIT_MS;
}

export function recordProviderOverload(
  stored: ScoringCapacityState | null,
  retryAfter: string | null,
  now: number,
): ScoringCapacityState {
  const state = currentState(stored, now);
  const pending = state.circuit?.state === "open" ? state.circuit.resumeAt : now;
  const resumeAt = Math.max(pending, retryAfterTime(retryAfter, now));
  return { ...state, circuit: { state: "open", resumeAt } };
}

export function recordProbeResult(
  stored: ScoringCapacityState,
  input: { readonly now: number; readonly probeId: string; readonly validScores: number },
): ScoringCapacityState {
  const state = currentState(stored, input.now);
  if (state.circuit?.state !== "probing" || state.circuit.id !== input.probeId) return state;
  if (input.validScores <= 0) return recordProviderOverload(state, null, input.now);
  return { dayKey: state.dayKey, calls: state.calls };
}
