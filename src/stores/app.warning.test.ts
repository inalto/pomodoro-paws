// A backend warning (the browser refuses to store data) must reach the store, once.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WasmBackendOptions } from '@/backend/wasm';

const hooks = vi.hoisted(() => ({ warn: null as null | ((warning: 'storage_unavailable' | 'state_corrupt') => void) }));

vi.mock('@/backend/wasm', async () => {
  const { createFakeBackend } = await import('@/backend/fake');
  return {
    createWasmBackend: async (options: WasmBackendOptions) => {
      hooks.warn = options.onWarning ?? null;
      return createFakeBackend();
    },
  };
});

import { setBackendForTests } from '@/backend';
import { notifications as text } from '@/i18n/it/notifications';
import { clearToasts, toasts } from '@/toast';
import { __resetForTests, app, initApp, start } from './app';

describe('backend warnings', () => {
  afterEach(() => {
    clearToasts();
    __resetForTests();
    setBackendForTests(null);
  });

  it('shows up as app.warning and as a toast, while the timer keeps working', async () => {
    await initApp();
    expect(app.ready).toBe(true);
    expect(app.warning).toBeNull();
    expect(toasts).toHaveLength(0);

    hooks.warn?.('storage_unavailable');
    expect(app.warning).toBe('storage_unavailable');
    expect(toasts.map((t) => [t.kind, t.message])).toEqual([['error', text.storageUnavailable]]);

    await start();
    expect(app.timer.status).toBe('running');

    hooks.warn?.('state_corrupt');
    expect(app.warning).toBe('storage_unavailable'); // the first one stays
    expect(toasts.map((t) => t.message)).toEqual([text.storageUnavailable, text.stateCorrupt]);
  });
});
