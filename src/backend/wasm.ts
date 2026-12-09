// Browser backend: pk-core compiled to WebAssembly, with its store kept in localStorage.
//
// The engine lives in memory; after every call that changes something its whole store is written to
// `localStorage['pk.state.v1']`. Other tabs (and the Picture-in-Picture mini view) hear about changes on a
// BroadcastChannel and re-create their engine from the saved state before answering anything else.
import type { Backend } from './backend';
import type { Envelope, Outcome, PkEvent, Request, Response } from '@/types';

export const STATE_KEY = 'pk.state.v1';
/** Where an unreadable saved state is moved, so nothing is destroyed silently. */
export const CORRUPT_KEY = 'pk.state.v1.corrupt';
export const CHANNEL_NAME = 'pk-events';

/** Problems the user should hear about once. */
export type BackendWarning = 'storage_unavailable' | 'state_corrupt';

/** The part of the wasm `PkEngine` this backend needs. Tests inject a stub. */
export interface PkEngineLike {
  call(envelope_json: string, now_ms: number, new_id: string): string;
  save(): string;
  next_wake_ms(): number | undefined;
  free?(): void;
}

export type EngineFactory = (savedStateJson: string | undefined, seedDeviceId: string) => PkEngineLike;

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** The part of `BroadcastChannel` this backend needs. */
export interface EventChannel {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface WasmBackendOptions {
  /** Defaults to the real WebAssembly engine (src/wasm-pkg). */
  engineFactory?: EngineFactory;
  /** Defaults to `window.localStorage`. `null` = nothing can be stored. */
  storage?: StorageLike | null;
  /** Defaults to `new BroadcastChannel('pk-events')` when available. */
  createChannel?: () => EventChannel | null;
  onWarning?: (warning: BackendWarning) => void;
}

export interface WasmBackend extends Backend {
  /** Stop timers and listeners. The backend must not be used afterwards. */
  dispose(): void;
}

const READ_ONLY: ReadonlySet<Request['type']> = new Set<Request['type']>([
  'get_snapshot', 'list_sessions', 'get_stats', 'get_day', 'recent_tasks', 'export', 'preview_import',
]);

/** A request that may change stored data even when it produces no event. */
function writes(request: Request): boolean {
  // A tick either completes the phase (and then it has events) or does nothing.
  if (request.type === 'timer') return request.command.type !== 'tick';
  return !READ_ONLY.has(request.type);
}

const TICK: Request = { type: 'timer', command: { type: 'tick' } };
/** Pause before ticking again when a due tick did not complete the phase. */
const RETRY_MS = 250;
/** Largest delay `setTimeout` handles correctly. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
/** How many completed session ids are remembered to drop duplicate `phase_completed` events. */
const SEEN_LIMIT = 32;

/** A v4 UUID. `crypto.randomUUID` only exists in secure contexts, so there is a fallback. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type WasmModule = typeof import('@/wasm-pkg/pk_wasm.js');

/** Loads the wasm-pack output. A glob keeps tests and type-checking working when it is not built yet. */
async function loadEngineFactory(): Promise<EngineFactory> {
  const loaders = import.meta.glob<WasmModule>('../wasm-pkg/pk_wasm.js');
  const load = loaders['../wasm-pkg/pk_wasm.js'];
  if (!load) throw new Error('WebAssembly core missing: run "npm run build:wasm".');
  const wasm = await load();
  await wasm.default();
  return (saved, seed) => new wasm.PkEngine(saved, seed);
}

function defaultStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null; // access itself can throw when site data is blocked
  }
}

function defaultChannel(): EventChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(CHANNEL_NAME) as unknown as EventChannel;
  } catch {
    return null;
  }
}

function isEventList(value: unknown): value is PkEvent[] {
  return Array.isArray(value) && value.every((e) => typeof e === 'object' && e !== null && typeof (e as { type?: unknown }).type === 'string');
}

export async function createWasmBackend(options: WasmBackendOptions = {}): Promise<WasmBackend> {
  const factory = options.engineFactory ?? (await loadEngineFactory());
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const listeners = new Set<(event: PkEvent) => void>();
  const warned = new Set<BackendWarning>();
  const seenCompleted: string[] = [];
  const seed = newId();
  const channel = (options.createChannel ?? defaultChannel)();

  /** The saved state this engine was built from or last wrote. */
  let lastPersisted: string | null = null;
  /** The last write failed: memory is ahead of storage, so storage must not be loaded over it. */
  let dirty = false;
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  function warn(warning: BackendWarning): void {
    if (warned.has(warning)) return;
    warned.add(warning);
    options.onWarning?.(warning);
  }

  function read(): string | null {
    if (!storage) return null;
    try {
      return storage.getItem(STATE_KEY);
    } catch {
      return null;
    }
  }

  function persist(): boolean {
    const json = engine.save();
    if (storage) {
      try {
        storage.setItem(STATE_KEY, json);
        lastPersisted = json;
        dirty = false;
        return true;
      } catch {
        // Quota exceeded or private mode: keep running in memory and try again on the next change.
      }
    }
    dirty = true;
    warn('storage_unavailable');
    return false;
  }

  function startEngine(): PkEngineLike {
    const saved = read();
    if (saved !== null) {
      try {
        const loaded = factory(saved, seed);
        lastPersisted = saved;
        return loaded;
      } catch (error) {
        console.error('[pk] saved state is unreadable, starting fresh', error);
        try {
          storage?.setItem(CORRUPT_KEY, saved);
        } catch {
          // No room for a copy. Starting fresh still beats an app that can never open again.
        }
        warn('state_corrupt');
      }
    }
    return factory(undefined, seed);
  }

  let engine = startEngine();
  // A fresh engine has just created its device id: store it so the id is stable from the first visit.
  if (lastPersisted === null) persist();

  /** Adopt what another tab saved. Returns true if the engine was replaced. */
  function syncFromStorage(): boolean {
    if (dirty) return false;
    const saved = read();
    if (saved === null || saved === lastPersisted) return false;
    try {
      const next = factory(saved, seed);
      engine.free?.();
      engine = next;
      lastPersisted = saved;
      return true;
    } catch (error) {
      console.error('[pk] could not load the state saved by another tab', error);
      return false;
    }
  }

  function dispatch(events: PkEvent[]): void {
    for (const event of events) {
      if (event.type === 'phase_completed') {
        // Two tabs can reach zero in the same instant: announce each completed session once.
        if (seenCompleted.includes(event.session.id)) continue;
        seenCompleted.push(event.session.id);
        if (seenCompleted.length > SEEN_LIMIT) seenCompleted.shift();
      }
      for (const listener of [...listeners]) {
        try {
          listener(event);
        } catch (error) {
          console.error('[pk] event listener failed', error);
        }
      }
    }
  }

  function scheduleWake(floorMs = 0): void {
    if (wakeTimer !== undefined) clearTimeout(wakeTimer);
    wakeTimer = undefined;
    if (disposed) return;
    const wake = engine.next_wake_ms();
    if (wake == null) return;
    const delay = Math.min(MAX_TIMEOUT_MS, Math.max(floorMs, Number(wake) - Date.now()));
    wakeTimer = setTimeout(tickIfDue, delay);
  }

  function run(request: Request, wakeFloorMs = 0): Outcome {
    const envelope: Envelope = { request, tz_offset_min: -new Date().getTimezoneOffset() };
    const outcome = JSON.parse(engine.call(JSON.stringify(envelope), Date.now(), newId())) as Outcome;
    const events = Array.isArray(outcome.events) ? outcome.events : [];
    const stored = events.length > 0 || writes(request) ? persist() : !dirty;
    if (events.length > 0) {
      // Other tabs reload the saved state when they get this, so only tell them if it was saved.
      if (stored) {
        try {
          channel?.postMessage({ events });
        } catch (error) {
          console.error('[pk] could not notify other tabs', error);
        }
      }
      dispatch(events);
    }
    scheduleWake(wakeFloorMs);
    return outcome;
  }

  /** Complete the phase if its time is up; otherwise just (re)arm the wake-up. */
  function tickIfDue(): void {
    wakeTimer = undefined;
    if (disposed) return;
    try {
      syncFromStorage();
      const wake = engine.next_wake_ms();
      if (wake != null && Number(wake) <= Date.now()) run(TICK, RETRY_MS);
      else scheduleWake();
    } catch (error) {
      console.error('[pk] tick failed', error);
      scheduleWake(1000);
    }
  }

  if (channel) {
    channel.onmessage = (message) => {
      if (disposed) return;
      const data = message.data as { events?: unknown } | null;
      if (!data || !isEventList(data.events)) return;
      syncFromStorage();
      dispatch(data.events);
      scheduleWake();
    };
  }

  const onStorage = (event: StorageEvent): void => {
    // key === null means the whole storage was cleared.
    if (event.key !== null && event.key !== STATE_KEY) return;
    if (syncFromStorage()) scheduleWake();
  };
  const onVisible = (): void => {
    if (document.visibilityState !== 'hidden') tickIfDue();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('focus', tickIfDue);
  window.addEventListener('pageshow', tickIfDue);
  document.addEventListener('visibilitychange', onVisible);

  // A phase that ended while the page was closed is completed before anyone asks for a snapshot.
  tickIfDue();

  return {
    kind: 'wasm',

    async call(request: Request): Promise<Response> {
      if (disposed) throw new Error('backend disposed');
      syncFromStorage();
      return run(request).response;
    },

    onEvent(listener: (event: PkEvent) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose(): void {
      disposed = true;
      if (wakeTimer !== undefined) clearTimeout(wakeTimer);
      wakeTimer = undefined;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', tickIfDue);
      window.removeEventListener('pageshow', tickIfDue);
      document.removeEventListener('visibilitychange', onVisible);
      if (channel) {
        channel.onmessage = null;
        channel.close();
      }
      listeners.clear();
      engine.free?.();
    },
  };
}
