// The app shell (src/App.vue) against the real store and the in-memory fake backend.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { reactive, toRaw } from 'vue';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';

const mocks = vi.hoisted(() => ({
  miniSupported: true,
  openMini: vi.fn(async () => {}),
  disconnectAudio: vi.fn(),
  connectAudio: vi.fn(),
  stopUpdates: vi.fn(),
  installUpdates: vi.fn(),
}));

vi.mock('@/mini', () => ({ miniSupported: () => mocks.miniSupported, openMini: mocks.openMini }));
vi.mock('@/audio', () => ({ connectAudio: mocks.connectAudio }));
vi.mock('@/updates', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/updates')>()),
  installUpdates: mocks.installUpdates,
}));

import App from '@/App.vue';
import { setBackendForTests } from '@/backend';
import { createFakeBackend, type FakeBackend, type FakeOverrides } from '@/backend/fake';
import { __resetNotificationsForTests } from '@/composables/useNotifications';
import { __resetThemeForTests } from '@/composables/useTheme';
import { APP_NAME } from '@/config';
import { t } from '@/i18n';
import { notifications } from '@/i18n/it/notifications';
import { __resetForTests, app, start } from '@/stores/app';
import { clearToasts, toasts } from '@/toast';
import { installDialogPolyfill } from './dialogPolyfill';

const TimerStub = {
  template: `<main class="page" data-test="timer-stub">
    <h1>Timer</h1>
    <input data-test="field" type="text" />
    <select data-test="choice"><option>a</option></select>
    <input data-test="tick" type="checkbox" />
    <input data-test="slider" type="range" />
    <button type="button" data-test="other">Altro</button>
  </main>`,
};
const SettingsStub = { template: '<main class="page" data-test="settings-stub"><h1>Impostazioni</h1></main>' };
const MiniStub = { template: '<main data-test="mini-stub">mini</main>' };

function makeRouter(): Router {
  const simple = (name: string) => ({ path: `/${name}`, name, component: SettingsStub });
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'timer', component: TimerStub },
      simple('history'), simple('stats'), simple('customize'), simple('settings'), simple('about'),
      { path: '/mini', name: 'mini', component: MiniStub, meta: { bare: true } },
    ],
  });
}

let backend: FakeBackend;
let router: Router;
let wrapper: VueWrapper | undefined;

beforeAll(installDialogPolyfill);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date(2026, 11, 9, 10, 0, 0));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  mocks.miniSupported = true;
  mocks.openMini.mockClear();
  mocks.disconnectAudio.mockClear();
  mocks.connectAudio.mockReset().mockReturnValue(mocks.disconnectAudio);
  mocks.stopUpdates.mockClear();
  mocks.installUpdates.mockReset().mockReturnValue(mocks.stopUpdates);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  clearToasts();
  __resetForTests();
  __resetThemeForTests();
  __resetNotificationsForTests();
  setBackendForTests(null);
  for (const key of ['theme', 'phase', 'motion', 'bare']) delete document.documentElement.dataset[key];
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function open(path = '/', overrides: FakeOverrides = {}): Promise<VueWrapper> {
  backend = createFakeBackend({ prefs: { askDailyGoal: false }, ...overrides });
  setBackendForTests(backend);
  router = makeRouter();
  await router.push(path);
  wrapper = mount(App, { attachTo: document.body, global: { plugins: [router] } });
  await flushPromises();
  return wrapper;
}

async function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  await flushPromises();
  return event;
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await flushPromises();
}

const find = (selector: string) => wrapper!.find(selector);
const resetDialog = () => wrapper!.findAll('dialog').find((d) => d.classes().includes('confirm'))!;
const helpDialog = () => find('[data-test="shortcuts"]');
const skipDialog = () => find('dialog[data-test="skip-confirm"]');

describe('App shell: start-up and layout', () => {
  it('starts the store and renders navigation, background, page and the toast region', async () => {
    await open();
    expect(app.ready).toBe(true);
    expect(find('nav').attributes('aria-label')).toBe(t.common.nav.label);
    expect(find('.background').exists()).toBe(true);
    expect(find('[data-test="timer-stub"]').exists()).toBe(true);
    expect(find('[data-test="toast-list"]').attributes('aria-live')).toBe('polite');
    expect(wrapper!.findAll('main')).toHaveLength(1);
    expect(mocks.connectAudio).toHaveBeenCalledTimes(1);
  });

  it('keeps <html> in sync with theme, phase and motion, and the title with the timer', async () => {
    await open('/', { prefs: { askDailyGoal: false, theme: 'dark', motion: 'reduced' }, timer: { phase: 'short_break' } });
    const root = document.documentElement;
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.phase).toBe('short_break');
    expect(root.dataset.motion).toBe('reduced');
    expect(document.title).toBe(APP_NAME);
    await press(' ');
    expect(document.title).toContain('05:00');
  });

  it('shows a loading state until the first snapshot arrives', async () => {
    let release: () => void = () => {};
    backend = createFakeBackend();
    const snapshot = await backend.call({ type: 'get_snapshot' });
    backend.respondWith('get_snapshot', () => new Promise((resolve) => {
      release = () => resolve(snapshot);
    }));
    setBackendForTests(backend);
    router = makeRouter();
    await router.push('/');
    wrapper = mount(App, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();

    expect(find('[data-test="loading"]').text()).toBe(t.common.loading);
    expect(find('[data-test="loading"]').attributes('aria-busy')).toBe('true');
    expect(find('[data-test="timer-stub"]').exists()).toBe(false);
    // Shortcuts wait for the store.
    await press(' ');
    expect(backend.commands()).toEqual([]);

    release();
    await flushPromises();
    expect(find('[data-test="loading"]').exists()).toBe(false);
    expect(find('[data-test="timer-stub"]').exists()).toBe(true);
  });

  it('shows a fatal error with a way to retry when the core cannot start', async () => {
    backend = createFakeBackend();
    backend.respondWith('get_snapshot', () => {
      throw new Error('wasm non caricato');
    });
    setBackendForTests(backend);
    router = makeRouter();
    await router.push('/');
    wrapper = mount(App, { attachTo: document.body, global: { plugins: [router] } });
    await flushPromises();

    const fatal = find('[data-test="fatal"]');
    expect(fatal.find('[role="alert"]').exists()).toBe(true);
    expect(fatal.text()).toContain(t.common.errorTitle);
    expect(fatal.text()).toContain('wasm non caricato');

    backend.clearResponse('get_snapshot');
    await fatal.find('button').trigger('click');
    await flushPromises();
    expect(find('[data-test="fatal"]').exists()).toBe(false);
    expect(find('[data-test="timer-stub"]').exists()).toBe(true);
  });

  it('renders only the view, on a transparent page, for a bare route (the mini window)', async () => {
    await open('/mini');
    expect(find('[data-test="mini-stub"]').exists()).toBe(true);
    expect(find('nav').exists()).toBe(false);
    expect(find('.background').exists()).toBe(false);
    expect(find('[data-test="toast-list"]').exists()).toBe(false);
    expect(find('dialog').exists()).toBe(false);
    expect(document.documentElement.dataset.bare).toBe('true');
    // The mini window stays silent and has no shortcuts of its own from the shell.
    expect(mocks.connectAudio).not.toHaveBeenCalled();
    await press(' ');
    expect(backend.commands()).toEqual([]);
  });

  it('starts the update notice in the main window only, and stops it on unmount', async () => {
    await open('/mini');
    expect(mocks.installUpdates).not.toHaveBeenCalled();
    wrapper!.unmount();
    wrapper = undefined;
    __resetForTests();
    await open('/');
    expect(mocks.installUpdates).toHaveBeenCalledTimes(1);
    wrapper!.unmount();
    wrapper = undefined;
    expect(mocks.stopUpdates).toHaveBeenCalledTimes(1);
  });

  it('has a skip link that moves the keyboard to the page content', async () => {
    await open();
    const link = find('a.skip-link');
    expect(link.text()).toBe(t.timer.shell.skipLink);
    expect(wrapper!.element.parentElement?.querySelector('a')).toBe(link.element);
    await link.trigger('click');
    expect(document.activeElement).toBe(find('main').element);
  });

  it('moves the keyboard to the new page after navigation', async () => {
    await open();
    await find('[data-test="nav-settings"]').trigger('click');
    await flushPromises();
    expect(find('[data-test="settings-stub"]').exists()).toBe(true);
    expect(document.activeElement).toBe(find('main').element);
    expect(find('[data-test="nav-settings"]').attributes('aria-current')).toBe('page');
  });

  it('shows the storage warning of the backend until it is dismissed', async () => {
    await open();
    expect(find('[data-test="storage-warning"]').exists()).toBe(false);

    // `app` is the read-only view of the store: reactive(toRaw()) gives back the writable one.
    const state = reactive(toRaw(app));
    state.warning = 'storage_unavailable';
    await flushPromises();
    const warning = find('[data-test="storage-warning"]');
    expect(warning.attributes('role')).toBe('status');
    expect(warning.text()).toContain(notifications.storageUnavailable);

    state.warning = 'state_corrupt';
    await flushPromises();
    expect(find('[data-test="storage-warning"]').text()).toContain(notifications.stateCorrupt);

    await find('[data-test="storage-warning"] button').trigger('click');
    expect(find('[data-test="storage-warning"]').exists()).toBe(false);
  });

  it('cleans up on unmount', async () => {
    await open();
    wrapper!.unmount();
    wrapper = undefined;
    expect(mocks.disconnectAudio).toHaveBeenCalledTimes(1);
    await press(' ');
    expect(backend.commands()).toEqual([]);
  });
});

describe('App shell: keyboard shortcuts', () => {
  it('Space starts, pauses and resumes', async () => {
    await open();
    const first = await press(' ');
    expect(first.defaultPrevented).toBe(true);
    expect(app.timer.status).toBe('running');
    await press(' ');
    expect(app.timer.status).toBe('paused');
    await press(' ');
    expect(app.timer.status).toBe('running');
    expect(backend.commands()).toEqual(['start', 'pause', 'resume']);
  });

  it('on another page the timer keys do nothing, and Space is left to the browser (it scrolls)', async () => {
    await open('/settings');
    for (const key of [' ', 'r', 's', 'm']) {
      const event = await press(key);
      expect(event.defaultPrevented, `"${key}"`).toBe(false);
    }
    expect(backend.commands()).toEqual([]);
    expect(app.timer.status).toBe('idle');
    expect(mocks.openMini).not.toHaveBeenCalled();
    expect(resetDialog().element.hasAttribute('open')).toBe(false);

    // The same keys with the keyboard on the page content, where navigation leaves it.
    const main = find('main').element as HTMLElement;
    main.tabIndex = -1;
    main.focus();
    for (const key of [' ', 's']) expect((await press(key, {}, main)).defaultPrevented).toBe(false);
    expect(backend.commands()).toEqual([]);

    // "?" still opens the list of shortcuts from any page.
    await press('?', { shiftKey: true });
    expect(helpDialog().element.hasAttribute('open')).toBe(true);
  });

  it('work again when the user comes back to the Timer page', async () => {
    await open('/settings');
    await press(' ');
    await router.push('/');
    await flushPromises();
    await press(' ', {}, document.activeElement ?? document.body);
    expect(backend.commands()).toEqual(['start']);
  });

  it('R resets at once when idle, and asks first when a session is under way', async () => {
    await open();
    await press('r');
    expect(backend.commands()).toEqual(['reset']);
    expect(resetDialog().element.hasAttribute('open')).toBe(false);

    await press(' ');
    backend.clearRequests();
    await press('R');
    expect(resetDialog().element.hasAttribute('open')).toBe(true);
    expect(backend.commands()).toEqual([]);

    await resetDialog().find('[data-test="confirm-cancel"]').trigger('click');
    await flushPromises();
    expect(resetDialog().element.hasAttribute('open')).toBe(false);
    expect(app.timer.status).toBe('running');

    await press('r');
    await resetDialog().find('[data-test="confirm-ok"]').trigger('click');
    await flushPromises();
    expect(backend.commands()).toEqual(['reset']);
    expect(app.timer.status).toBe('idle');
  });

  it('S skips the phase', async () => {
    await open();
    await press('s');
    expect(backend.commands()).toEqual(['skip']);
    expect(app.timer.phase).toBe('short_break');
  });

  it('S asks first when it would throw away a focus that is under way', async () => {
    await open();
    await press(' ');
    await advance(10 * 60_000);
    backend.clearRequests();

    await press('s');
    expect(skipDialog().element.hasAttribute('open')).toBe(true);
    expect(skipDialog().text()).toContain('Saltare questo focus?');
    expect(skipDialog().text()).toContain('Il pomodoro in corso non verrà contato.');
    expect(backend.commands()).toEqual([]);

    await skipDialog().find('[data-test="confirm-cancel"]').trigger('click');
    await flushPromises();
    expect(skipDialog().element.hasAttribute('open')).toBe(false);
    expect(app.timer.status).toBe('running');
    expect(app.timer.phase).toBe('focus');
    expect(backend.commands()).toEqual([]);

    await press('S');
    await skipDialog().find('[data-test="confirm-ok"]').trigger('click');
    await flushPromises();
    expect(backend.commands()).toEqual(['skip']);
    expect(app.timer.phase).toBe('short_break');
  });

  it('S skips a focus that has only just started without asking: nothing is lost yet', async () => {
    await open();
    await press(' ');
    await advance(30_000);
    backend.clearRequests();
    await press('s');
    expect(skipDialog().element.hasAttribute('open')).toBe(false);
    expect(backend.commands()).toEqual(['skip']);
    expect(app.timer.phase).toBe('short_break');
  });

  it('S asks for a paused focus too, and skips a running break at once', async () => {
    await open();
    await press(' ');
    await advance(5 * 60_000);
    await press(' ');
    expect(app.timer.status).toBe('paused');
    await press('s');
    expect(skipDialog().element.hasAttribute('open')).toBe(true);
    await skipDialog().find('[data-test="confirm-ok"]').trigger('click');
    await flushPromises();
    expect(app.timer.phase).toBe('short_break');

    // (The platform gives the focus back when a dialog closes; jsdom leaves it on the button.)
    (document.activeElement as HTMLElement | null)?.blur();
    await press(' ');
    expect(app.timer.status).toBe('running');
    await advance(3 * 60_000);
    backend.clearRequests();
    await press('s');
    expect(skipDialog().element.hasAttribute('open')).toBe(false);
    expect(backend.commands()).toEqual(['skip']);
  });

  it('M opens the mini view only where it is supported', async () => {
    await open();
    await press('m');
    expect(mocks.openMini).toHaveBeenCalledTimes(1);

    wrapper!.unmount();
    __resetForTests();
    mocks.miniSupported = false;
    mocks.openMini.mockClear();
    await open();
    await press('m');
    expect(mocks.openMini).not.toHaveBeenCalled();
  });

  it('are ignored while typing in a field or choosing in a select', async () => {
    await open();
    for (const selector of ['[data-test="field"]', '[data-test="choice"]']) {
      const el = find(selector).element as HTMLElement;
      el.focus();
      for (const key of [' ', 'r', 's', 'm', '?']) {
        const event = await press(key, {}, el);
        expect(event.defaultPrevented).toBe(false);
      }
    }
    expect(backend.commands()).toEqual([]);
    expect(mocks.openMini).not.toHaveBeenCalled();
  });

  it('with the keyboard on a control, neither Space nor the letters command the timer', async () => {
    await open();
    for (const selector of ['[data-test="other"]', '[data-test="tick"]', '[data-test="slider"]', '[data-test="nav-stats"]']) {
      const el = find(selector).element as HTMLElement;
      el.focus();
      for (const key of [' ', 'r', 's', 'm']) {
        const event = await press(key, {}, el);
        expect(event.defaultPrevented, `"${key}" on ${selector}`).toBe(false);
      }
    }
    expect(backend.commands()).toEqual([]);
    expect(mocks.openMini).not.toHaveBeenCalled();
    expect(resetDialog().element.hasAttribute('open')).toBe(false);
  });

  it('are ignored while a dialog is open', async () => {
    await open();
    await press(' ');
    await press('r');
    expect(resetDialog().element.hasAttribute('open')).toBe(true);
    backend.clearRequests();
    for (const key of [' ', 'r', 's', 'm']) await press(key);
    expect(backend.commands()).toEqual([]);
    expect(mocks.openMini).not.toHaveBeenCalled();
    expect(app.timer.status).toBe('running');
  });

  it('are ignored while a modal that is not a native <dialog> is open', async () => {
    await open();
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.append(modal);
    for (const key of [' ', 'r', 's', 'm', '?']) {
      const event = await press(key);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(backend.commands()).toEqual([]);
    expect(helpDialog().element.hasAttribute('open')).toBe(false);
    modal.remove();
  });

  it('can be turned off in the preferences: no key does anything, and the list says so', async () => {
    await open('/', { prefs: { askDailyGoal: false, shortcuts: false } });
    for (const key of [' ', 'r', 's', 'm', '?']) {
      const event = await press(key);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(backend.commands()).toEqual([]);
    expect(helpDialog().element.hasAttribute('open')).toBe(false);

    // The button still opens the list, which explains why the keys are quiet.
    await find('[data-test="shortcuts-open"]').trigger('click');
    expect(helpDialog().element.hasAttribute('open')).toBe(true);
    expect(find('[data-test="shortcuts-off"]').text()).toBe(t.timer.shortcuts.off);
  });

  it('are ignored with Ctrl, Cmd or Alt held, and on key repeat', async () => {
    await open();
    await press('r', { ctrlKey: true });
    await press('s', { metaKey: true });
    await press(' ', { altKey: true });
    await press(' ', { repeat: true });
    expect(backend.commands()).toEqual([]);
  });

  it('a "?" button and the "?" key open the list of shortcuts', async () => {
    await open();
    const button = find('[data-test="shortcuts-open"]');
    expect(button.attributes('aria-label')).toBe(t.timer.shortcuts.open);
    expect(helpDialog().element.hasAttribute('open')).toBe(false);

    await button.trigger('click');
    expect(helpDialog().element.hasAttribute('open')).toBe(true);
    const keys = helpDialog().findAll('kbd').map((k) => k.text());
    expect(keys).toEqual([t.timer.shortcuts.space, 'R', 'S', 'M', '?']);
    expect(helpDialog().text()).toContain(t.timer.shortcuts.toggle);

    await find('[data-test="shortcuts-close"]').trigger('click');
    expect(helpDialog().element.hasAttribute('open')).toBe(false);

    await press('?', { shiftKey: true });
    expect(helpDialog().element.hasAttribute('open')).toBe(true);
  });

  it('does not list M where there is no mini view', async () => {
    mocks.miniSupported = false;
    await open();
    expect(helpDialog().findAll('kbd').map((k) => k.text())).not.toContain('M');
  });

  it('a failing command becomes an error toast', async () => {
    await open();
    backend.respondWith('timer', { type: 'error', message: 'boom' });
    await press(' ');
    expect(toasts.map((x) => [x.message, x.kind])).toEqual([[t.timer.shell.actionFailed, 'error']]);
    expect(find('[data-test="toast"]').text()).toContain(t.timer.shell.actionFailed);
  });
});

describe('App shell: quiet feedback', () => {
  it('says nothing on the Timer page, where the banner proposes the next step', async () => {
    await open('/', { settings: { focus_min: 1 } });
    await press(' ');
    await advance(61_000);
    expect(app.timer.phase).toBe('short_break');
    expect(toasts).toHaveLength(0);
  });

  it('on another page a toast says the focus session is over', async () => {
    await open('/settings', { settings: { focus_min: 1 } });
    await start();
    await advance(61_000);
    expect(toasts.map((x) => x.message)).toEqual([t.timer.done.focusElsewhere]);
  });

  it('when the next phase starts on its own there is just a toast', async () => {
    await open('/', { settings: { focus_min: 1, short_break_min: 1, auto_start_breaks: true, auto_start_focus: true } });
    await press(' ');
    await advance(61_000);
    expect(app.timer.status).toBe('running');
    expect(toasts.map((x) => x.message)).toEqual([t.timer.done.focusAutoStarted]);
    await advance(61_000);
    expect(toasts.map((x) => x.message)).toContain(t.timer.done.breakAutoStarted);
  });

  it('congratulates once, quietly, when the goal of the day is reached', async () => {
    await open('/settings', { settings: { focus_min: 1 }, today: { goal: 1 } });
    expect(toasts).toHaveLength(0);
    await start();
    await advance(61_000);
    expect(toasts.map((x) => x.message)).toContain(t.timer.goal.reachedToast);
    expect(toasts.filter((x) => x.message === t.timer.goal.reachedToast)).toHaveLength(1);
  });

  it('does not congratulate when the goal is merely set at or below what is already done', async () => {
    await open('/', { today: { pomodoros: 3, goal: null } });
    backend.today.goal = 2;
    backend.emit({ type: 'data_changed' });
    await flushPromises();
    expect(app.today.goal).toBe(2);
    expect(toasts).toHaveLength(0);
  });

});
