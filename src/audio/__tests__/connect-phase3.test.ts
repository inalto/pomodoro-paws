// index.ts tells the engine which phase ended before it asks for the end-of-session sound, so a
// break's end can play its own choice. connect.test.ts keeps asserting that the call itself is
// still play('meow').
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
  };
});

import * as store from '@/stores/app';
import { audio, connectAudio } from '../index';

const mocked = store as unknown as {
  app: { ready: boolean; prefs: Prefs; timer: TimerState };
  emit(event: PkEvent): void;
};
const engine = audio as AudioEngine;

const completed = (phase: 'focus' | 'short_break' | 'long_break'): PkEvent =>
  ({ type: 'phase_completed', phase, next_phase: phase === 'focus' ? 'short_break' : 'focus', auto_started: false }) as PkEvent;

let cleanup: (() => void) | null = null;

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

describe('connectAudio: the end of a phase', () => {
  it.each(['focus', 'short_break', 'long_break'] as const)('says which phase ended, then asks for the end sound (%s)', (phase) => {
    const setEndingPhase = vi.spyOn(engine, 'setEndingPhase');
    const play = vi.spyOn(engine, 'play');
    cleanup = connectAudio();
    mocked.emit(completed(phase));
    expect(setEndingPhase.mock.calls).toEqual([[phase]]);
    expect(play.mock.calls).toEqual([['meow']]);
    expect(setEndingPhase.mock.invocationCallOrder[0]).toBeLessThan(play.mock.invocationCallOrder[0]);
  });

  it('the real engine routes a break\'s end to the chosen sound, and a focus\'s end to a meow', async () => {
    const play = vi.spyOn(engine, 'play');
    Object.assign(mocked.app.prefs.sound, { enabled: true, meow: true });
    mocked.app.prefs.sound.eventSounds = { start: 'bell', breakEnd: 'none' };
    cleanup = connectAudio();
    await engine.unlock();
    const ctx = FakeAudioContext.instances[0];
    const mark = ctx.nodes.length;
    mocked.emit(completed('short_break'));
    expect(ctx.since(mark, 'oscillator')).toHaveLength(0); // "no sound" at the end of a break
    mocked.emit(completed('focus'));
    expect(ctx.since(mark, 'oscillator').some((n) => n.type === 'sawtooth')).toBe(true);
    expect(play.mock.calls).toEqual([['meow'], ['meow']]);
  });

  it('a tab that does not own the sound touches nothing', () => {
    const setEndingPhase = vi.spyOn(engine, 'setEndingPhase');
    const play = vi.spyOn(engine, 'play');
    const request = vi.fn(() => new Promise<void>(() => { /* another tab holds it */ }));
    vi.stubGlobal('navigator', { ...globalThis.navigator, locks: { request } });
    cleanup = connectAudio();
    mocked.emit(completed('short_break'));
    expect(setEndingPhase).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();
  });
});
