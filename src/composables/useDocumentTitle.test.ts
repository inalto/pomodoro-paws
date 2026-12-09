import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, defineComponent, effectScope, h } from 'vue';
import type { EffectScope } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { setBackendForTests } from '@/backend';
import { createFakeBackend } from '@/backend/fake';
import { APP_NAME } from '@/config';
import { __resetForTests, initApp, pause, reset, resume, selectPhase, start } from '@/stores/app';
import { currentTitle, pageTitle, useDocumentTitle } from './useDocumentTitle';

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

  it('names the page after its route, in Italian; the Timer and the mini window have no name', () => {
    expect(pageTitle('history')).toBe('Storico');
    expect(pageTitle('stats')).toBe('Statistiche');
    expect(pageTitle('customize')).toBe('Personalizza');
    expect(pageTitle('settings')).toBe('Impostazioni');
    expect(pageTitle('about')).toBe('Info');
    for (const name of ['timer', 'mini', 'label', 'nope', undefined, null, Symbol('x')]) {
      expect(pageTitle(name)).toBeUndefined();
    }
  });

  it('puts the page before the app name, and the countdown before both', async () => {
    expect(currentTitle('Impostazioni')).toBe(`Impostazioni — ${APP_NAME}`);
    expect(currentTitle()).toBe(APP_NAME);
    await start();
    expect(currentTitle('Storico')).toBe(`25:00 · Focus — Storico — ${APP_NAME}`);
    await pause();
    expect(currentTitle('Storico')).toBe(`⏸ 25:00 · Focus — Storico — ${APP_NAME}`);
  });

  it('follows the router: every page has its own title', async () => {
    const page = defineComponent({ render: () => h('main') });
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'timer', component: page },
        { path: '/history', name: 'history', component: page },
        { path: '/settings', name: 'settings', component: page },
        { path: '/mini', name: 'mini', component: page },
      ],
    });
    const root = defineComponent({
      setup() {
        useDocumentTitle();
        return () => h('div');
      },
    });
    const vueApp = createApp(root);
    vueApp.use(router);
    await router.push('/');
    await router.isReady();
    vueApp.mount(document.createElement('div'));
    expect(document.title).toBe(APP_NAME);

    await router.push('/settings');
    expect(document.title).toBe(`Impostazioni — ${APP_NAME}`);
    await router.push('/history');
    expect(document.title).toBe(`Storico — ${APP_NAME}`);
    await start();
    expect(document.title).toBe(`25:00 · Focus — Storico — ${APP_NAME}`);
    await router.push('/');
    expect(document.title).toBe(`25:00 · Focus — ${APP_NAME}`);
    await router.push('/mini');
    expect(document.title).toBe(`25:00 · Focus — ${APP_NAME}`);
    vueApp.unmount();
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
