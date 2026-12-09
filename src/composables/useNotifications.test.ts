// Browser side of the notifications (the Tauri side is in useNotifications.tauri.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendForTests } from '@/backend';
import { createFakeBackend } from '@/backend/fake';
import type { FakeBackend } from '@/backend/fake';
import { notifications as text } from '@/i18n/it/notifications';
import { __resetForTests, initApp, saveSettings } from '@/stores/app';
import type { Phase, PkEvent, Session } from '@/types';
import { __resetNotificationsForTests, notificationContent, useNotifications } from './useNotifications';

interface Shown {
  title: string;
  options: NotificationOptions;
  close: ReturnType<typeof vi.fn>;
  onclick: (() => void) | null;
}

/** A stand-in for the browser's Notification class. */
function stubNotification(permission: NotificationPermission, answer: NotificationPermission = 'granted') {
  const shown: Shown[] = [];
  class FakeNotification {
    static permission: NotificationPermission = permission;
    static requestPermission = vi.fn(async () => {
      FakeNotification.permission = answer;
      return answer;
    });
    static failing = false;
    onclick: (() => void) | null = null;
    close = vi.fn();
    constructor(public title: string, public options: NotificationOptions = {}) {
      if (FakeNotification.failing) throw new TypeError('Illegal constructor');
      shown.push(this);
    }
  }
  vi.stubGlobal('Notification', FakeNotification);
  return { shown, api: FakeNotification };
}

function session(task = ''): Session {
  return {
    id: 'session-1', phase: 'focus', task, planned_ms: 1, actual_ms: 1, started_at_ms: 0, ended_at_ms: 1,
    completed: true, tz_offset_min: 0, updated_at_ms: 1, deleted: false, device_id: 'd',
  };
}

function completed(phase: Phase, next: Phase, autoStarted = false, task = ''): Extract<PkEvent, { type: 'phase_completed' }> {
  return { type: 'phase_completed', phase, session: { ...session(task), phase }, next_phase: next, auto_started: autoStarted };
}

function setPage(visibility: 'visible' | 'hidden', focused: boolean): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  vi.spyOn(document, 'hasFocus').mockReturnValue(focused);
}

describe('useNotifications (browser)', () => {
  let backend: FakeBackend;

  beforeEach(async () => {
    backend = createFakeBackend({ settings: { notifications: true } });
    setBackendForTests(backend);
    await initApp();
  });

  afterEach(() => {
    __resetNotificationsForTests();
    __resetForTests();
    setBackendForTests(null);
    Reflect.deleteProperty(document, 'visibilityState');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reports the current permission', async () => {
    stubNotification('denied');
    const { permission, supported } = useNotifications();
    await vi.waitFor(() => expect(permission.value).toBe('denied'));
    expect(supported.value).toBe(true);
  });

  it('reports "unsupported" where the Notification API does not exist', async () => {
    vi.stubGlobal('Notification', undefined);
    const { permission, supported, requestPermission } = useNotifications();

    expect(await requestPermission()).toBe('unsupported');
    expect(permission.value).toBe('unsupported');
    expect(supported.value).toBe(false);

    setPage('hidden', false);
    expect(() => backend.emit(completed('focus', 'short_break'))).not.toThrow();
  });

  it('asks for the permission and remembers the answer', async () => {
    const { api } = stubNotification('default', 'granted');
    const { permission, requestPermission } = useNotifications();

    expect(await requestPermission()).toBe('granted');
    expect(permission.value).toBe('granted');
    expect(api.requestPermission).toHaveBeenCalledTimes(1);

    expect(await requestPermission()).toBe('granted');
    expect(api.requestPermission).toHaveBeenCalledTimes(1); // already answered: the browser is not asked again
  });

  it('reports a refusal', async () => {
    stubNotification('default', 'denied');
    const { permission, requestPermission } = useNotifications();

    expect(await requestPermission()).toBe('denied');
    expect(permission.value).toBe('denied');
  });

  it('survives a browser that throws when asked', async () => {
    const { api } = stubNotification('default');
    api.requestPermission.mockRejectedValueOnce(new Error('not from a user gesture'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { requestPermission } = useNotifications();

    expect(await requestPermission()).toBe('default');
    expect(error).toHaveBeenCalled();
  });

  it('notices a permission changed in the browser settings when the window gets focus again', async () => {
    const { api } = stubNotification('granted');
    const { permission } = useNotifications();
    await vi.waitFor(() => expect(permission.value).toBe('granted'));

    api.permission = 'denied';
    window.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(permission.value).toBe('denied'));
  });

  it('shows a notification when a phase ends while the page is hidden', () => {
    const { shown } = stubNotification('granted');
    useNotifications();
    setPage('hidden', false);

    backend.emit(completed('focus', 'short_break', false, 'Scrivere la tesi'));

    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe('Focus completato');
    expect(shown[0].options.body).toBe('Task: Scrivere la tesi\nTi sei meritato una pausa breve.');
    expect(shown[0].options.tag).toBe('pk-session-1');
    expect(shown[0].options.lang).toBe('it');
  });

  it('shows it when the page is visible but the window is not focused', () => {
    const { shown } = stubNotification('granted');
    useNotifications();
    setPage('visible', false);

    backend.emit(completed('short_break', 'focus'));
    expect(shown.map((n) => n.title)).toEqual(['Pausa breve finita']);
  });

  it('stays quiet when the user is looking at the page', () => {
    const { shown } = stubNotification('granted');
    useNotifications();
    setPage('visible', true);

    backend.emit(completed('focus', 'short_break'));
    expect(shown).toEqual([]);
  });

  it('stays quiet when notifications are off in the settings', async () => {
    const { shown } = stubNotification('granted');
    useNotifications();
    setPage('hidden', false);
    await saveSettings({ notifications: false });

    backend.emit(completed('focus', 'short_break'));
    expect(shown).toEqual([]);

    await saveSettings({ notifications: true }); // applies immediately
    backend.emit(completed('focus', 'short_break'));
    expect(shown).toHaveLength(1);
  });

  it('stays quiet without permission, and for other events', () => {
    const { shown, api } = stubNotification('default');
    useNotifications();
    setPage('hidden', false);

    backend.emit(completed('focus', 'short_break'));
    api.permission = 'denied';
    backend.emit(completed('focus', 'short_break'));
    api.permission = 'granted';
    backend.emit({ type: 'data_changed' });
    backend.emit({ type: 'timer_changed', timer: backend.timer });

    expect(shown).toEqual([]);
  });

  it('shows one notification per phase however many components use the composable', () => {
    const { shown } = stubNotification('granted');
    useNotifications();
    useNotifications();
    useNotifications();
    setPage('hidden', false);

    backend.emit(completed('long_break', 'focus'));
    expect(shown.map((n) => n.title)).toEqual(['Pausa lunga finita']);
  });

  it('brings the window forward and closes the notification on click', () => {
    const { shown } = stubNotification('granted');
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => {});
    useNotifications();
    setPage('hidden', false);
    backend.emit(completed('focus', 'long_break'));

    shown[0].onclick?.();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(shown[0].close).toHaveBeenCalledTimes(1);
  });

  it('does not break the timer where notifications need a service worker', () => {
    const { api, shown } = stubNotification('granted');
    api.failing = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    useNotifications();
    setPage('hidden', false);

    expect(() => backend.emit(completed('focus', 'short_break'))).not.toThrow();
    expect(shown).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });
});

describe('notificationContent', () => {
  it('names what ended and what comes next', () => {
    expect(notificationContent(completed('focus', 'long_break'))).toEqual({
      title: text.title.focus, body: text.next.long_break,
    });
    expect(notificationContent(completed('long_break', 'focus'))).toEqual({
      title: text.title.long_break, body: text.next.focus,
    });
  });

  it('says so when the next phase has already started', () => {
    expect(notificationContent(completed('focus', 'short_break', true)).body).toBe(text.nextStarted.short_break);
    expect(notificationContent(completed('short_break', 'focus', true)).body).toBe(text.nextStarted.focus);
  });

  it('mentions the task of a focus session only', () => {
    expect(notificationContent(completed('focus', 'short_break', false, '  Email  ')).body)
      .toBe(`${text.task('Email')}\n${text.next.short_break}`);
    expect(notificationContent(completed('short_break', 'focus', false, 'Email')).body).toBe(text.next.focus);
  });
});
