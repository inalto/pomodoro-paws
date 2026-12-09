import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendForTests } from '@/backend';
import { createFakeBackend } from '@/backend/fake';
import type { FakeBackend } from '@/backend/fake';
import { __resetForTests, initApp, pause, start } from '@/stores/app';
import { useCountdown } from './useCountdown';

const MIN = 60_000;
const T0 = new Date(2026, 11, 9, 10, 0, 0).getTime();

describe('useCountdown', () => {
  let backend: FakeBackend;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    backend = createFakeBackend();
    setBackendForTests(backend);
    await initApp();
  });

  afterEach(() => {
    __resetForTests();
    setBackendForTests(null);
    vi.useRealTimers();
  });

  it('shows the full duration while idle', () => {
    const { remainingMs, clock, progress, isIdle, isRunning, isPaused } = useCountdown();

    expect(remainingMs.value).toBe(25 * MIN);
    expect(clock.value).toBe('25:00');
    expect(progress.value).toBe(0);
    expect([isIdle.value, isRunning.value, isPaused.value]).toEqual([true, false, false]);
  });

  it('counts down from the end timestamp', async () => {
    const { remainingMs, clock, progress, isRunning } = useCountdown();
    await start();
    expect(isRunning.value).toBe(true);

    await vi.advanceTimersByTimeAsync(250);
    expect(remainingMs.value).toBe(25 * MIN - 250);
    expect(clock.value).toBe('25:00'); // rounded up: 24:59.75 is still shown as 25:00

    await vi.advanceTimersByTimeAsync(750);
    expect(clock.value).toBe('24:59');

    await vi.advanceTimersByTimeAsync(5 * MIN - 1000);
    expect(clock.value).toBe('20:00');
    expect(progress.value).toBeCloseTo(0.2, 10);
  });

  it('shows no drift after a 10-minute gap without timers', async () => {
    const { remainingMs, clock } = useCountdown();
    await start();

    vi.setSystemTime(T0 + 10 * MIN); // the tab was frozen: no interval fired
    document.dispatchEvent(new Event('visibilitychange'));

    expect(remainingMs.value).toBe(15 * MIN);
    expect(clock.value).toBe('15:00');
  });

  it('does not lose a second over a long run of late, irregular refreshes', async () => {
    const { remainingMs } = useCountdown();
    await start();

    // Background tabs fire timers late and irregularly; the display must only depend on the clock.
    let elapsed = 0;
    for (const step of [1000, 1730, 60_000, 999, 4321, 250, 120_000]) {
      elapsed += step;
      vi.setSystemTime(T0 + elapsed);
      await vi.advanceTimersByTimeAsync(250);
      elapsed += 250;
      expect(remainingMs.value).toBe(25 * MIN - elapsed);
    }
  });

  it('sends tick when it reaches zero and moves to the proposed next phase', async () => {
    const { remainingMs, clock, isIdle } = useCountdown();
    await start();
    await vi.advanceTimersByTimeAsync(25 * MIN);

    expect(backend.commands().filter((c) => c === 'tick')).toHaveLength(1);
    expect(isIdle.value).toBe(true);
    expect(remainingMs.value).toBe(5 * MIN);
    expect(clock.value).toBe('05:00');
  });

  it('stands still while paused and clamps progress to 0..1', async () => {
    const { remainingMs, progress, isPaused } = useCountdown();
    await start();
    await vi.advanceTimersByTimeAsync(MIN);
    await pause();
    await vi.advanceTimersByTimeAsync(10 * MIN);

    expect(isPaused.value).toBe(true);
    expect(remainingMs.value).toBe(24 * MIN);

    // A timer whose remaining time exceeds its nominal duration must not give a negative progress.
    backend.emit({ type: 'timer_changed', timer: { ...backend.timer, remaining_ms: 30 * MIN } });
    expect(progress.value).toBe(0);
  });
});
