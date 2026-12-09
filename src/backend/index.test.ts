import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backend } from './backend';
import type { WasmBackendOptions } from './wasm';

const env = vi.hoisted(() => ({ isTauri: false }));
const wasm = vi.hoisted(() => ({ createWasmBackend: vi.fn() }));
const tauri = vi.hoisted(() => ({ createTauriBackend: vi.fn() }));

vi.mock('@/config', async (original) => ({
  ...(await original<typeof import('@/config')>()),
  get IS_TAURI() {
    return env.isTauri;
  },
}));
vi.mock('./wasm', () => wasm);
vi.mock('./tauri', () => tauri);

import { getBackend, onBackendWarning, setBackendForTests } from './index';

function backend(kind: Backend['kind']): Backend {
  return { kind, call: async () => ({ type: 'ok' }), onEvent: () => () => {} };
}

describe('getBackend', () => {
  beforeEach(() => {
    env.isTauri = false;
    wasm.createWasmBackend.mockReset().mockImplementation(async () => backend('wasm'));
    tauri.createTauriBackend.mockReset().mockImplementation(async () => backend('tauri'));
    setBackendForTests(null);
  });

  afterEach(() => {
    setBackendForTests(null);
  });

  it('uses the WebAssembly backend in a browser and creates it once', async () => {
    const first = getBackend();
    const second = getBackend();

    expect((await first).kind).toBe('wasm');
    expect(await second).toBe(await first);
    expect(wasm.createWasmBackend).toHaveBeenCalledTimes(1);
    expect(tauri.createTauriBackend).not.toHaveBeenCalled();
  });

  it('uses the Tauri backend inside the app shell', async () => {
    env.isTauri = true;

    expect((await getBackend()).kind).toBe('tauri');
    expect(tauri.createTauriBackend).toHaveBeenCalledTimes(1);
    expect(wasm.createWasmBackend).not.toHaveBeenCalled();
  });

  it('can be retried after a failed start', async () => {
    wasm.createWasmBackend.mockRejectedValueOnce(new Error('no wasm'));

    await expect(getBackend()).rejects.toThrow('no wasm');
    expect((await getBackend()).kind).toBe('wasm');
    expect(wasm.createWasmBackend).toHaveBeenCalledTimes(2);
  });

  it('returns the injected backend until it is cleared', async () => {
    const fake = backend('wasm');
    setBackendForTests(fake);

    expect(await getBackend()).toBe(fake);
    expect(wasm.createWasmBackend).not.toHaveBeenCalled();

    setBackendForTests(null);
    expect(await getBackend()).not.toBe(fake);
  });

  it('passes backend warnings on, including one raised before anyone listened', async () => {
    wasm.createWasmBackend.mockImplementation(async (options: WasmBackendOptions) => {
      options.onWarning?.('state_corrupt');
      return {
        ...backend('wasm'),
        call: async () => {
          options.onWarning?.('storage_unavailable');
          return { type: 'ok' };
        },
      };
    });
    const real = await getBackend();
    const seen: string[] = [];
    const off = onBackendWarning((warning) => seen.push(warning));
    expect(seen).toEqual(['state_corrupt']);

    await real.call({ type: 'get_snapshot' });
    expect(seen).toEqual(['state_corrupt', 'storage_unavailable']);

    off();
    await real.call({ type: 'get_snapshot' });
    expect(seen).toHaveLength(2);
  });
});
