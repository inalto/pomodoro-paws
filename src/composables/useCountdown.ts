// The countdown as components want it. The clockwork itself lives in the app store (started by
// `initApp()`): `app.remainingMs` is recomputed from `ends_at_ms - Date.now()` every 250 ms and whenever the
// page becomes visible again, so it cannot drift, and a `tick` is sent to the core when it reaches zero.
import { computed } from 'vue';
import type { ComputedRef } from 'vue';
import { app, progress as rawProgress } from '@/stores/app';
import { formatClock } from '@/format';

export interface Countdown {
  /** Milliseconds left in the current phase. */
  remainingMs: ComputedRef<number>;
  /** The same as `mm:ss` (rounded up, so `00:00` only shows when time is really over). */
  clock: ComputedRef<string>;
  /** 0..1 of the current phase done. */
  progress: ComputedRef<number>;
  isRunning: ComputedRef<boolean>;
  isPaused: ComputedRef<boolean>;
  isIdle: ComputedRef<boolean>;
}

export function useCountdown(): Countdown {
  return {
    remainingMs: computed(() => app.remainingMs),
    clock: computed(() => formatClock(app.remainingMs)),
    progress: computed(() => Math.min(1, Math.max(0, rawProgress.value))),
    isRunning: computed(() => app.timer.status === 'running'),
    isPaused: computed(() => app.timer.status === 'paused'),
    isIdle: computed(() => app.timer.status === 'idle'),
  };
}
