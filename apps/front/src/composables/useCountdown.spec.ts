import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { useCountdown } from './useCountdown.js';

describe('useCountdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('formats the time remaining until the given target as soon as it starts', () => {
    vi.setSystemTime(new Date('2026-07-24T22:00:00.000Z'));
    const { label, start } = useCountdown();

    start(new Date('2026-07-25T00:00:00.000Z'));

    expect(label.value).toBe('resets in 2h 00m');
  });

  it('ticks the label down as time passes', () => {
    vi.setSystemTime(new Date('2026-07-24T22:00:00.000Z'));
    const { label, start } = useCountdown();
    start(new Date('2026-07-25T00:00:00.000Z'));

    vi.advanceTimersByTime(60 * 60 * 1000);

    expect(label.value).toBe('resets in 1h 00m');
  });

  it('restarting with a new target resets the countdown', () => {
    vi.setSystemTime(new Date('2026-07-24T22:00:00.000Z'));
    const { label, start } = useCountdown();
    start(new Date('2026-07-25T00:00:00.000Z'));

    start(new Date('2026-07-24T22:30:00.000Z'));

    expect(label.value).toBe('resets in 0h 30m');
  });

  it('announces expiry once at the deadline and formats the French countdown', () => {
    vi.setSystemTime(new Date('2026-07-24T22:00:00.000Z'));
    const onElapsed = vi.fn();
    const { label, start } = useCountdown('fr', onElapsed);
    start(new Date('2026-07-24T22:01:01.000Z'));

    expect(label.value).toBe('dans 0 h 01 min');
    vi.advanceTimersByTime(60_999);
    expect(onElapsed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onElapsed).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(onElapsed).toHaveBeenCalledOnce();
  });
});
