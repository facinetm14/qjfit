import { shallowRef, watch } from 'vue';
import { OFFER_ID, readAvailability, type OfferAvailability } from '../utils/offer-availability.js';

const BATCH_SIZE = 100;
const MAX_IDS = 1000;

export function useOfferAvailability(getIds: () => readonly string[]) {
  const availability = shallowRef<ReadonlyMap<string, OfferAvailability>>(new Map());
  watch(getIds, (values, _previous, onCleanup) => {
    const ids = [...new Set(values.filter(id => OFFER_ID.test(id)))].slice(0, MAX_IDS);
    availability.value = new Map();
    if (!ids.length) return;
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    void (async () => {
      for (let offset = 0; offset < ids.length && !controller.signal.aborted; offset += BATCH_SIZE) {
        const batch = ids.slice(offset, offset + BATCH_SIZE);
        try {
          const response = await fetch('/api/jobs/availability', {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: batch }),
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3500)]),
          });
          if (!response.ok || controller.signal.aborted) return;
          const values = readAvailability(await response.json(), batch);
          if (!controller.signal.aborted) availability.value = new Map([...availability.value, ...values]);
        } catch {
          return; // unavailable is not evidence that an offer closed
        }
      }
    })();
  }, { immediate: true });
  return availability;
}
