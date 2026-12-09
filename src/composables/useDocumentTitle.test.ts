import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import type { EffectScope } from 'vue';
import { setBackendForTests } from '@/backend';
import { createFakeBackend } from '@/backend/fake';
import { APP_NAME } from '@/config';
import { __resetForTests, initApp, pause, reset, resume, selectPhase, start } from '@/stores/app';
import { useDocumentTitle } from './useDocumentTitle';

const MIN = 60_000;
const T0 = new Date(2026, 11, 9, 10, 0, 0).getTime();

describe('useDocumentTitle', () => {
  let scope: EffectScope;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    setBackendForTests(createFakeBackend());
    await initApp();
    document.title = 'before';
    scope = effectScope();
  });

  afterEach(() => {
    scope.stop();
    __resetForTests();
    setBackendForTests(null);
    vi.useRealTimers();
  });

  it('is the plain app name while idle', () => {
    scope.run(() => useDocumentTitle());
    expect(document.title).toBe(APP_NAME);
  });

  it('shows "mm:ss · Focus" while running and follows the countdown', async () => {
    scope.run(() => useDocumentTitle());
    await start();
    expect(document.title).toBe(`25:00 · Focus — ${APP_NAME}`);

    await vi.advanceTimersByTimeAsync(1000);
    expect(document.title).toBe(`24:59 · Focus — ${APP_NAME}`);

    await vi.advanceTimersByTimeAsync(9 * MIN + 59_000);
    expect(document.title).toBe(`15:00 · Focus — ${APP_NAME}`);
  });

  it('is right as soon as the user looks again after a long time in the background', async () => {
    scope.run(() => useDocumentTitle());
    await start();
    vi.setSystemTime(T0 + 10 * MIN);
    document.dispatchEvent(new Event('visibilitychange'));

    expect(document.title).toBe(`15:00 · Focus — ${APP_NAME}`);
  });

  it('marks a paused session', async () => {
    scope.run(() => useDocumentTitle());
    await start();
    await vi.advanceTimersByTimeAsync(30_000);
    await pause();
    expect(document.title).toBe(`⏸ 24:30 · Focus — ${APP_NAME}`);

    await resume();
    expect(document.title).toBe(`24:30 · Focus — ${APP_NAME}`);
  });

  it('names the break phases in Italian', async () => {
    scope.run(() => useDocumentTitle());
    await selectPhase('short_break');
    await start();
    expect(document.title).toBe(`05:00 · Pausa breve — ${APP_NAME}`);

    await reset();
    await selectPhase('long_break');
    await start();
    expect(document.title).toBe(`15:00 · Pausa lunga — ${APP_NAME}`);
  });

  it('goes back to the app name on reset and when the phase ends', async () => {
    scope.run(() => useDocumentTitle());
    await start();
    await reset();
    expect(document.title).toBe(APP_NAME);

    await start();
    await vi.advanceTimersByTimeAsync(25 * MIN);
    expect(document.title).toBe(APP_NAME); // the next phase is proposed, not started
  });

  it('restores the app name when its scope is disposed', async () => {
    scope.run(() => useDocumentTitle());
    await start();
    scope.stop();
    expect(document.title).toBe(APP_NAME);

    await vi.advanceTimersByTimeAsync(5000);
    expect(document.title).toBe(APP_NAME);
  });
});
