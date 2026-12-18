import { onScopeDispose, ref } from 'vue';
import { formatCountdown, msUntil } from '../utils/countdown.js';

const TICK_INTERVAL_MS = 30_000;

export function useCountdown(locale: 'en' | 'fr' = 'en', onElapsed?: () => void) {
  const label = ref('—');
  let timer: ReturnType<typeof setTimeout> | undefined;

  function start(resetAt: Date) {
    stop();

    function tick() {
      const remaining = msUntil(resetAt, new Date());
      label.value = formatCountdown(remaining, locale);
      if (remaining > 0) {
        timer = setTimeout(tick, Math.min(remaining, TICK_INTERVAL_MS));
      } else {
        timer = undefined;
        onElapsed?.();
      }
    }

    tick();
  }

  function stop() {
    clearTimeout(timer);
    timer = undefined;
  }

  onScopeDispose(stop, true);

  return { label, start, stop };
}
