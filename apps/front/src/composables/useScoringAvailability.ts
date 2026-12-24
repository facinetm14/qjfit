import { computed, ref } from 'vue';

type AvailabilityStatus = 'available' | 'reserved' | 'daily-limit' | 'suspended'
  | 'checking' | 'capacity-unavailable' | 'source-unavailable';

export interface ScoringAvailability {
  readonly status: AvailabilityStatus;
  readonly retryAt?: string;
  readonly probeAvailable?: boolean;
  readonly enforced: boolean;
  readonly ipQuotaEnabled?: boolean;
  readonly jobSourcesConfigured?: boolean;
}

const CHECK_INTERVAL_MS = 30_000;
const FAILURE_INTERVAL_MS = 60_000;
const HTTP_TIMEOUT_MS = 5_000;
const statuses = new Set(['available', 'reserved', 'daily-limit', 'suspended', 'checking', 'capacity-unavailable', 'source-unavailable']);

function parseAvailability(value: unknown): ScoringAvailability | null {
  if (!value || typeof value !== 'object' || !('status' in value)
      || typeof value.status !== 'string' || !statuses.has(value.status)) return null;
  const status = value.status as AvailabilityStatus;
  const retryAt = 'retryAt' in value && typeof value.retryAt === 'string'
    && Number.isFinite(Date.parse(value.retryAt)) ? value.retryAt : undefined;
  if (status !== 'available' && status !== 'checking' && status !== 'source-unavailable' && !retryAt) return null;
  return {
    status,
    enforced: !('enforced' in value) || value.enforced !== false,
    ...(retryAt ? { retryAt } : {}),
    ...('probeAvailable' in value && typeof value.probeAvailable === 'boolean' ? { probeAvailable: value.probeAvailable } : {}),
    ...('jobSourcesConfigured' in value && typeof value.jobSourcesConfigured === 'boolean' ? { jobSourcesConfigured: value.jobSourcesConfigured } : {}),
    ...('ipQuotaEnabled' in value && typeof value.ipQuotaEnabled === 'boolean' ? { ipQuotaEnabled: value.ipQuotaEnabled } : {})
  };
}

function unavailable(now: number): ScoringAvailability {
  return { status: 'capacity-unavailable', enforced: true, retryAt: new Date(now + FAILURE_INTERVAL_MS).toISOString() };
}

export function canUploadForAvailability(value: ScoringAvailability | null): boolean {
  return !!value && value.jobSourcesConfigured !== false && value.status !== 'source-unavailable' && (!value.enforced || value.status === 'available' ||
    (value.status === 'checking' && value.probeAvailable === true));
}

export function scoringAvailabilityMessage(value: ScoringAvailability | null): string | null {
  if (!value) return 'Vérification de la disponibilité de la notation…';
  if (value.jobSourcesConfigured === false || value.status === 'source-unavailable') return 'Aucune source d’offres disponible actuellement. Consultez l’exemple avec un CV fictif.';
  if (!value.enforced || value.status === 'available') return null;
  const paris = value.retryAt
    ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' })
      .format(new Date(value.retryAt))
    : null;
  const retry = paris ? ` Reprise prévue à ${paris} (heure de Paris).` : ' Réessayez dans quelques instants.';
  if (value.status === 'reserved') return 'La tranche gratuite du matin est épuisée.' + retry;
  if (value.status === 'daily-limit') return 'Le quota de notation de la journée est épuisé.' + retry;
  if (value.status === 'suspended') return 'Le fournisseur de notation est momentanément saturé.' + retry;
  if (value.status === 'checking') {
    return value.probeAvailable
      ? 'La prochaine analyse vérifiera la reprise. Votre essai est rendu si aucun résultat n’est obtenu.'
      : 'Une analyse est déjà en train de vérifier la reprise.';
  }
  return 'La disponibilité de la notation ne peut pas être vérifiée.' + retry;
}

export function useScoringAvailability() {
  const availability = ref<ScoringAvailability | null>(null);
  const canUpload = computed(() => canUploadForAvailability(availability.value));
  const message = computed(() => scoringAvailabilityMessage(availability.value));
  const checking = ref(false);
  let current: AbortController | null = null;
  let wake: ReturnType<typeof setTimeout> | undefined;
  let active = false;

  async function refresh() {
    if (!active || current) return;
    clearTimeout(wake);
    const request = new AbortController();
    current = request;
    checking.value = true;
    const timeout = setTimeout(() => request.abort(), HTTP_TIMEOUT_MS);
    try {
      const response = await fetch('/api/scoring/availability', { cache: 'no-store', signal: request.signal });
      const parsed = response.ok || response.status === 503 ? parseAvailability(await response.json()) : null;
      if (current === request) availability.value = parsed ?? unavailable(Date.now());
    } catch {
      if (current === request) availability.value = unavailable(Date.now());
    } finally {
      clearTimeout(timeout);
      if (current === request) {
        current = null;
        checking.value = false;
        if (active) {
          const until = availability.value?.retryAt ? Date.parse(availability.value.retryAt) - Date.now() : CHECK_INTERVAL_MS;
          const wait = Math.min(60_000, Math.max(5_000, until));
          wake = setTimeout(() => { void refresh(); }, wait);
        }
      }
    }
  }

  function start() {
    if (active) return;
    active = true;
    void refresh();
  }

  function stop() {
    active = false;
    clearTimeout(wake);
    const request = current;
    current = null;
    request?.abort();
    checking.value = false;
  }

  return { availability, canUpload, message, checking, start, stop, refresh };
}
