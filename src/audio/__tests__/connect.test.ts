import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { PkEvent, Prefs, TimerState } from '@/types';
import type { AudioEngine } from '../engine';
import { FakeAudioContext } from './fake-audio';

vi.mock('@/stores/app', async () => {
  const { reactive } = await import('vue');
  const { defaultPrefs } = await import('@/prefs');
  const listeners = new Set<(event: PkEvent) => void>();
  const app = reactive({
    ready: true,
    prefs: defaultPrefs(),
    timer: {
      phase: 'focus', status: 'idle', ends_at_ms: null, remaining_ms: 1_500_000, duration_ms: 1_500_000,
      cycle_index: 0, task: '', session_id: null, started_at_ms: null,
    } as TimerState,
  });
  return {
    app,
    onEvent: (listener: (event: PkEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit: (event: PkEvent) => listeners.forEach((listener) => listener(event)),
    listenerCount: () => listeners.size,
  };
});

import * as store from '@/stores/app';
import { audio, BELL_AFTER_MEOW_MS, connectAudio } from '../index';

const mocked = store as unknown as {
  app: { ready: boolean; prefs: Prefs; timer: TimerState };
  emit(event: PkEvent): void;
  listenerCount(): number;
};
const engine = audio as AudioEngine;

const completed = { type: 'phase_completed', phase: 'focus', next_phase: 'short_break', auto_started: false } as PkEvent;

let cleanup: (() => void) | null = null;

function setTimer(patch: Partial<TimerState>): Promise<void> {
  Object.assign(mocked.app.timer, patch);
  return nextTick();
}

function spies() {
  return {
    play: vi.spyOn(engine, 'play'),
    setAmbientActive: vi.spyOn(engine, 'setAmbientActive'),
    setTickTarget: vi.spyOn(engine, 'setTickTarget'),
    applyPrefs: vi.spyOn(engine, 'applyPrefs'),
    stopAll: vi.spyOn(engine, 'stopAll'),
  };
}

beforeEach(async () => {
  FakeAudioContext.instances = [];
  vi.stubGlobal('AudioContext', FakeAudioContext);
  mocked.app.ready = true;
  Object.assign(mocked.app.timer, { phase: 'focus', status: 'idle', ends_at_ms: null });
  await nextTick();
});

afterEach(() => {
  cleanup?.();
  cleanup = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('connectAudio', () => {
  it('rings the bell only when a focus session goes from idle to running', async () => {
    const { play } = spies();
    cleanup = connectAudio();
    expect(play).not.toHaveBeenCalled();

    await setTimer({ status: 'running', ends_at_ms: Date.now() + 1_500_000 });
    expect(play.mock.calls).toEqual([['bell']]);

    await setTimer({ status: 'paused', ends_at_ms: null });
    await setTimer({ status: 'running', ends_at_ms: Date.now() + 1_000_000 });
    expect(play.mock.calls).toEqual([['bell']]); // resume: no bell

    await setTimer({ status: 'idle', phase: 'short_break', ends_at_ms: null });
    await setTimer({ status: 'running', ends_at_ms: Date.now() + 300_000 });
    expect(play.mock.calls).toEqual([['bell']]); // a break starting: no bell

    await setTimer({ status: 'idle', phase: 'focus', ends_at_ms: null });
    await setTimer({ status: 'running', ends_at_ms: Date.now() + 1_500_000 });
    expect(play.mock.calls).toEqual([['bell'], ['bell']]);
  });

  it('does not ring for a session that was already running when the app loaded', async () => {
    const { play, setAmbientActive } = spies();
    mocked.app.ready = false;
    cleanup = connectAudio();
    mocked.app.ready = true;
    await setTimer({ status: 'running', ends_at_ms: Date.now() + 600_000 });
    expect(play).not.toHaveBeenCalled();
    expect(setAmbientActive).toHaveBeenLastCalledWith(true);
  });

  it('meows when a phase completes', () => {
    const { play } = spies();
    cleanup = connectAudio();
    mocked.emit(completed);
    expect(play.mock.calls).toEqual([['meow']]);
    mocked.emit({ type: 'data_changed' });
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('keeps ambient on only while a focus session is running', async () => {
    const { setAmbientActive } = spies();
    cleanup = connectAudio();
    expect(setAmbientActive).toHaveBeenLastCalledWith(false);
    await setTimer({ status: 'running', ends_at_ms: 1 });
    expect(setAmbientActive).toHaveBeenLastCalledWith(true);
    await setTimer({ status: 'paused', ends_at_ms: null });
    expect(setAmbientActive).toHaveBeenLastCalledWith(false);
    await setTimer({ status: 'running', phase: 'long_break', ends_at_ms: 2 });
    expect(setAmbientActive).toHaveBeenLastCalledWith(false);
  });

  it('hands the end time to the tick scheduler while running, null otherwise', async () => {
    const { setTickTarget } = spies();
    cleanup = connectAudio();
    expect(setTickTarget).toHaveBeenLastCalledWith(null);
    await setTimer({ status: 'running', ends_at_ms: 123_456 });
    expect(setTickTarget).toHaveBeenLastCalledWith(123_456);
    await setTimer({ status: 'paused', ends_at_ms: null });
    expect(setTickTarget).toHaveBeenLastCalledWith(null);
  });

  it('applies prefs at once and whenever they change', async () => {
    const { applyPrefs } = spies();
    cleanup = connectAudio();
    expect(applyPrefs).toHaveBeenCalledTimes(1);
    mocked.app.prefs.sound.master = 0.3;
    await nextTick();
    expect(applyPrefs).toHaveBeenCalledTimes(2);
    expect(applyPrefs.mock.calls[1][0]).toMatchObject({ master: 0.3 });
    mocked.app.prefs.sound = { ...mocked.app.prefs.sound, ambient: { rain: 0.5, cafe: 0, lofi: 0 } };
    await nextTick();
    expect(applyPrefs.mock.calls[2][0]).toMatchObject({ ambient: { rain: 0.5 } });
  });

  it('unlocks on the first gesture and resumes on later gestures or when the page is visible again', async () => {
    cleanup = connectAudio();
    expect(FakeAudioContext.instances).toHaveLength(0);
    window.dispatchEvent(new Event('pointerdown'));
    await nextTick();
    expect(FakeAudioContext.instances).toHaveLength(1);
    const ctx = FakeAudioContext.instances[0];
    expect(ctx.state).toBe('running');
    window.dispatchEvent(new Event('keydown'));
    expect(ctx.resumeCalls).toBe(1);

    ctx.setState('interrupted');
    document.dispatchEvent(new Event('visibilitychange'));
    await nextTick();
    expect(ctx.state).toBe('running');
    ctx.setState('suspended');
    window.dispatchEvent(new Event('pointerup'));
    await nextTick();
    expect(ctx.state).toBe('running');
  });

  describe('a focus session that starts by itself', () => {
    const auto = (next: string, started = true) => ({
      type: 'phase_completed', phase: next === 'focus' ? 'short_break' : 'focus', next_phase: next, auto_started: started,
    }) as PkEvent;

    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('rings the bell after the meow', async () => {
      const { play } = spies();
      await setTimer({ status: 'running', phase: 'short_break', ends_at_ms: Date.now() + 1000 });
      cleanup = connectAudio();
      // The core completes the break and starts the focus in one step: running → running.
      await setTimer({ status: 'running', phase: 'focus', ends_at_ms: Date.now() + 1_500_000 });
      mocked.emit(auto('focus'));
      expect(play.mock.calls).toEqual([['meow']]);
      vi.advanceTimersByTime(BELL_AFTER_MEOW_MS - 1);
      expect(play.mock.calls).toEqual([['meow']]);
      vi.advanceTimersByTime(1);
      expect(play.mock.calls).toEqual([['meow'], ['bell']]);
    });

    it('does not ring when the next phase waits for the user, or is a break', async () => {
      const { play } = spies();
      cleanup = connectAudio();
      await setTimer({ status: 'running', phase: 'focus', ends_at_ms: Date.now() + 1_500_000 });
      play.mockClear();
      mocked.emit(auto('focus', false));
      mocked.emit(auto('short_break'));
      vi.advanceTimersByTime(BELL_AFTER_MEOW_MS * 2);
      expect(play.mock.calls).toEqual([['meow'], ['meow']]);
    });

    it('does not ring when the session was paused or left before the bell was due', async () => {
      const { play } = spies();
      await setTimer({ status: 'running', phase: 'short_break', ends_at_ms: Date.now() + 1000 });
      cleanup = connectAudio();
      await setTimer({ status: 'running', phase: 'focus', ends_at_ms: Date.now() + 1_500_000 });
      mocked.emit(auto('focus'));
      await setTimer({ status: 'paused', ends_at_ms: null });
      vi.advanceTimersByTime(BELL_AFTER_MEOW_MS);
      expect(play.mock.calls).toEqual([['meow']]);
    });

    it('cleanup cancels a bell that is still waiting', async () => {
      const { play } = spies();
      await setTimer({ status: 'running', phase: 'short_break', ends_at_ms: Date.now() + 1000 });
      const dispose = connectAudio();
      await setTimer({ status: 'running', phase: 'focus', ends_at_ms: Date.now() + 1_500_000 });
      mocked.emit(auto('focus'));
      dispose();
      vi.advanceTimersByTime(BELL_AFTER_MEOW_MS);
      expect(play.mock.calls).toEqual([['meow']]);
    });
  });

  describe('with the app open in two tabs', () => {
    /** A Web Locks stand-in shared by both "tabs": one holder at a time, the others queue. */
    function fakeLocks() {
      let holder: { release: () => void } | null = null;
      const queue: (() => void)[] = [];
      const grant = (): void => { if (!holder) queue.shift()?.(); };
      return {
        request(_name: string, options: { signal?: AbortSignal }, callback: () => Promise<void>): Promise<void> {
          return new Promise<void>((resolve, reject) => {
            const run = (): void => {
              const mine = { release: () => { if (holder === mine) { holder = null; grant(); } } };
              holder = mine;
              void callback().then(() => { mine.release(); resolve(); });
            };
            options.signal?.addEventListener('abort', () => {
              const at = queue.indexOf(run);
              if (at >= 0) {
                queue.splice(at, 1);
                reject(new DOMException('aborted', 'AbortError'));
              }
            });
            queue.push(run);
            grant();
          });
        },
      };
    }

    const gesture = async (): Promise<void> => {
      window.dispatchEvent(new Event('pointerdown'));
      await nextTick();
      await Promise.resolve();
      await nextTick();
    };

    beforeEach(() => { vi.stubGlobal('navigator', { locks: fakeLocks() }); });

    it('plays nothing automatic before this tab holds the lock, and then exactly once', async () => {
      const { play, setAmbientActive, setTickTarget } = spies();
      const first = connectAudio();
      const second = connectAudio();
      cleanup = () => { first(); second(); };

      // No gesture yet: no tab owns the sound.
      await setTimer({ status: 'running', ends_at_ms: 777 });
      expect(play).not.toHaveBeenCalled();
      expect(setAmbientActive).not.toHaveBeenCalledWith(true);
      await setTimer({ status: 'idle', ends_at_ms: null });

      await gesture(); // both tabs unlock and ask; one gets the lock
      play.mockClear();
      await setTimer({ status: 'running', ends_at_ms: 888 });
      expect(play.mock.calls).toEqual([['bell']]);
      // Both "tabs" drive the one engine of this test: the owner hands over the end time, the
      // other one asks for silence.
      expect(setTickTarget.mock.calls.filter(([target]) => target === 888)).toHaveLength(1);
      expect(setAmbientActive.mock.calls.filter(([active]) => active)).toHaveLength(1);

      play.mockClear();
      mocked.emit(completed);
      expect(play.mock.calls).toEqual([['meow']]);
    });

    it('the tab that takes over picks up ambient and tick where they are, without a bell', async () => {
      const { play, setAmbientActive, setTickTarget } = spies();
      const first = connectAudio();
      const second = connectAudio();
      cleanup = second;
      await gesture();
      await setTimer({ status: 'running', ends_at_ms: 999 });
      play.mockClear();
      setAmbientActive.mockClear();
      setTickTarget.mockClear();

      first(); // the owning tab closes
      await nextTick();
      await Promise.resolve();
      expect(setAmbientActive).toHaveBeenLastCalledWith(true);
      expect(setTickTarget).toHaveBeenLastCalledWith(999);
      expect(play).not.toHaveBeenCalled();

      mocked.emit(completed);
      expect(play.mock.calls).toEqual([['meow']]);
    });

    it('previews are never gated', () => {
      cleanup = connectAudio();
      const preview = vi.spyOn(engine, 'previewAmbient');
      audio.previewAmbient('rain');
      audio.play('bell', true);
      expect(preview).toHaveBeenCalledWith('rain');
    });
  });

  it('cleanup removes listeners and watchers and stops the sound', async () => {
    const { play, stopAll } = spies();
    const dispose = connectAudio();
    expect(mocked.listenerCount()).toBe(1);
    dispose();
    expect(stopAll).toHaveBeenCalled();
    expect(mocked.listenerCount()).toBe(0);
    await setTimer({ status: 'running', ends_at_ms: 5 });
    mocked.emit(completed);
    expect(play).not.toHaveBeenCalled();
  });
});
