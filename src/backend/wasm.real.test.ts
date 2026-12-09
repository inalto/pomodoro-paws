// The browser backend over the real WebAssembly core (src/wasm-pkg, `npm run build:wasm`): what
// happens to a saved state the core refuses to load. The other behaviours are in wasm.test.ts,
// against a stub engine.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PkEngine, initSync } from '../wasm-pkg/pk_wasm.js';
import { CORRUPT_KEY, STATE_KEY, createWasmBackend, engineFactoryOf } from './wasm';
import type { BackendWarning, StorageLike, WasmBackend } from './wasm';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

beforeAll(() => {
  // A path, not a URL: under jsdom `import.meta.url` is not a file URL Node can open.
  initSync({ module: readFileSync(join(__dirname, '..', 'wasm-pkg', 'pk_wasm_bg.wasm')) });
});

describe('WasmBackend over the real core', () => {
  const open: WasmBackend[] = [];
  const factory = engineFactoryOf(PkEngine);

  async function create(storage: StorageLike, warnings: BackendWarning[] = []): Promise<WasmBackend> {
    const backend = await createWasmBackend({
      engineFactory: factory, storage, createChannel: () => null, onWarning: (w) => warnings.push(w),
    });
    open.push(backend);
    return backend;
  }

  /** A saved state with two interrupted focus sessions (ten minutes each) in it. */
  async function savedState(): Promise<string> {
    const storage = memoryStorage();
    const backend = await create(storage);
    for (const task of ['uno', 'due']) {
      await backend.call({ type: 'timer', command: { type: 'set_task', task } });
      await backend.call({ type: 'timer', command: { type: 'start' } });
      vi.setSystemTime(Date.now() + 10 * 60_000);
      await backend.call({ type: 'timer', command: { type: 'skip' } }); // focus → break, recorded as interrupted
      await backend.call({ type: 'timer', command: { type: 'skip' } }); // break → focus
    }
    backend.dispose();
    return storage.getItem(STATE_KEY) ?? '';
  }

  async function sessionTasks(backend: WasmBackend): Promise<string[]> {
    const response = await backend.call({ type: 'list_sessions', from_ms: 0, to_ms: Date.now() + 60_000 });
    return response.type === 'sessions' ? response.sessions.map((s) => s.task) : [];
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 9, 10, 0, 0));
  });

  afterEach(() => {
    for (const backend of open.splice(0)) backend.dispose();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('loads a good saved state as it is, with no warning', async () => {
    const saved = await savedState();
    const warnings: BackendWarning[] = [];
    const storage = memoryStorage({ [STATE_KEY]: saved });
    const backend = await create(storage, warnings);

    expect(await sessionTasks(backend)).toEqual(['uno', 'due']);
    expect(warnings).toEqual([]);
    expect(storage.getItem(CORRUPT_KEY)).toBeNull();
  });

  it('keeps the readable sessions of a state with one bad row, a copy of the original, and warns', async () => {
    const saved = await savedState();
    const damaged = saved.replace('"phase":"focus"', '"phase":"nap"');
    expect(damaged).not.toBe(saved);
    const warnings: BackendWarning[] = [];
    const storage = memoryStorage({ [STATE_KEY]: damaged });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const backend = await create(storage, warnings);

    expect(warnings).toEqual(['state_recovered']);
    expect(storage.getItem(CORRUPT_KEY)).toBe(damaged);
    expect(await sessionTasks(backend)).toHaveLength(1);
    // What is stored now loads with the plain constructor: the next visit starts without a warning.
    expect(() => new PkEngine(storage.getItem(STATE_KEY) ?? undefined, 'seed')).not.toThrow();
  });

  it('starts empty over text that is not a saved state at all, keeping a copy of it', async () => {
    for (const garbage of ['not json', '[1,2]', 'null', '{"sessions":']) {
      const warnings: BackendWarning[] = [];
      const storage = memoryStorage({ [STATE_KEY]: garbage });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const backend = await create(storage, warnings);

      expect(warnings, garbage).toEqual(['state_corrupt']);
      expect(storage.getItem(CORRUPT_KEY)).toBe(garbage);
      expect(await sessionTasks(backend)).toEqual([]);
    }
  });

  it('logs why the core refused an import, and gives the caller only the sentence for the user', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const backend = await create(memoryStorage());
    const response = await backend.call({ type: 'import', data: '{"format":"pomodoro-kitty","version":1,' });

    expect(response.type).toBe('import_report');
    expect(errors).toHaveBeenCalledTimes(1);
    const logged = errors.mock.calls[0].join(' ');
    expect(logged).toMatch(/EOF|line 1/);
    if (response.type === 'import_report') {
      expect(response.report.errors).toHaveLength(1);
      expect(logged).not.toContain(response.report.errors[0]);
      expect(response.report.errors[0]).not.toMatch(/EOF|line \d+ column/);
    }
  });
});
