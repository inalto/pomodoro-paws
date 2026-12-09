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
import { audio, connectAudio } from '../index';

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
