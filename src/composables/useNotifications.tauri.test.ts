// Inside the Tauri shell the host shows the notification; the UI only deals with the permission.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const plugin = vi.hoisted(() => ({
  isPermissionGranted: vi.fn(async () => false),
  requestPermission: vi.fn(async (): Promise<'granted' | 'denied' | 'default'> => 'granted'),
  sendNotification: vi.fn(),
}));

vi.mock('@/config', async (original) => ({ ...(await original<typeof import('@/config')>()), IS_TAURI: true }));
vi.mock('@tauri-apps/plugin-notification', () => plugin);

import { setBackendForTests } from '@/backend';
import { createFakeBackend } from '@/backend/fake';
import type { FakeBackend } from '@/backend/fake';
import { __resetForTests, initApp } from '@/stores/app';
import { __resetNotificationsForTests, useNotifications } from './useNotifications';

describe('useNotifications (Tauri)', () => {
  let backend: FakeBackend;

  beforeEach(async () => {
    plugin.isPermissionGranted.mockReset().mockResolvedValue(false);
    plugin.requestPermission.mockReset().mockResolvedValue('granted');
    backend = createFakeBackend({ kind: 'tauri', settings: { notifications: true } });
    setBackendForTests(backend);
    await initApp();
  });

  afterEach(() => {
    __resetNotificationsForTests();
    __resetForTests();
    setBackendForTests(null);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reads the permission from the plugin', async () => {
    plugin.isPermissionGranted.mockResolvedValue(true);
    const { permission, supported } = useNotifications();

    await vi.waitFor(() => expect(permission.value).toBe('granted'));
    expect(supported.value).toBe(true);
  });

  it('asks through the plugin, and only when not granted yet', async () => {
    const { permission, requestPermission } = useNotifications();

    expect(await requestPermission()).toBe('granted');
    expect(permission.value).toBe('granted');
    expect(plugin.requestPermission).toHaveBeenCalledTimes(1);

    plugin.isPermissionGranted.mockResolvedValue(true);
    expect(await requestPermission()).toBe('granted');
    expect(plugin.requestPermission).toHaveBeenCalledTimes(1);
  });

  it('keeps a refusal instead of showing "not asked yet" again', async () => {
    plugin.requestPermission.mockResolvedValue('denied');
    const { permission, requestPermission, refreshPermission } = useNotifications();

    expect(await requestPermission()).toBe('denied');
    expect(await refreshPermission()).toBe('denied');
    expect(permission.value).toBe('denied');
  });

  it('never shows a notification itself: the host does', () => {
    const shown: string[] = [];
    class FakeNotification {
      static permission = 'granted';
      constructor(title: string) {
        shown.push(title);
      }
    }
    vi.stubGlobal('Notification', FakeNotification);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    useNotifications();

    backend.emit({
      type: 'phase_completed', phase: 'focus', next_phase: 'short_break', auto_started: false,
      session: {
        id: 's', phase: 'focus', task: '', planned_ms: 1, actual_ms: 1, started_at_ms: 0, ended_at_ms: 1,
        completed: true, tz_offset_min: 0, updated_at_ms: 1, deleted: false, device_id: 'd',
      },
    });

    Reflect.deleteProperty(document, 'visibilityState');
    expect(shown).toEqual([]);
    expect(plugin.sendNotification).not.toHaveBeenCalled();
  });
});
