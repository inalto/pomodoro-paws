// The browser backend against a stub engine: persistence, wake-ups, other tabs, broken storage.
// The real WebAssembly core is not needed here (its own test is wasm-pkg.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Envelope, Outcome, PkEvent, Request, Session, TimerState } from '@/types';
import { CORRUPT_KEY, CORRUPT_LATER_KEY, STATE_KEY, createWasmBackend, newId } from './wasm';
import type { BackendWarning, EngineFactory, EventChannel, PkEngineLike, StorageLike, WasmBackend } from './wasm';

const PHASE_MS = 60_000;
const T0 = new Date(2026, 11, 9, 10, 0, 0).getTime();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface StubState {
  device_id: string;
  ends_at: number | null;
  session_id: string | null;
  completed: string[];
  note: string;
}

interface StubCall {
  envelope: Envelope;
  now: number;
  id: string;
}

function timer(state: StubState): TimerState {
  return {
    phase: 'focus', status: state.ends_at === null ? 'idle' : 'running', ends_at_ms: state.ends_at,
    remaining_ms: PHASE_MS, duration_ms: PHASE_MS, cycle_index: 0, task: '', session_id: state.session_id,
    started_at_ms: null,
  };
}

function session(id: string): Session {
  return {
    id, phase: 'focus', task: '', planned_ms: PHASE_MS, actual_ms: PHASE_MS, started_at_ms: 0, ended_at_ms: 0,
    completed: true, tz_offset_min: 0, updated_at_ms: 0, deleted: false, device_id: 'd',
  };
}

/** A tiny stand-in for the wasm `PkEngine`: one timer, one free-text value, a list of completed sessions. */
function stubEngines() {
  const calls: StubCall[] = [];
  const created: { saved: string | undefined; seed: string }[] = [];

  const factory: EngineFactory = (saved, seed) => {
    const state: StubState = saved === undefined
      ? { device_id: seed, ends_at: null, session_id: null, completed: [], note: '' }
      : (JSON.parse(saved) as StubState); // throws on a corrupt state, like the real constructor
    if (typeof state.device_id !== 'string') throw new Error('not a saved state');
    created.push({ saved, seed });

    const engine: PkEngineLike = {
      call(envelopeJson, now, id) {
        const envelope = JSON.parse(envelopeJson) as Envelope;
        calls.push({ envelope, now, id });
        const request = envelope.request;
        const events: PkEvent[] = [];
        let outcome: Outcome = { response: { type: 'ok' }, events };
        if (request.type === 'timer') {
          if (request.command.type === 'start' && state.ends_at === null) {
            state.ends_at = now + PHASE_MS;
            state.session_id = id;
            events.push({ type: 'timer_changed', timer: timer(state) });
          } else if (request.command.type === 'tick' && state.ends_at !== null && now >= state.ends_at) {
            const done = state.session_id ?? id;
            state.completed.push(done);
            state.ends_at = null;
            state.session_id = null;
            events.push(
              { type: 'timer_changed', timer: timer(state) },
              { type: 'phase_completed', phase: 'focus', session: session(done), next_phase: 'short_break', auto_started: false },
              { type: 'data_changed' },
            );
          }
          outcome = { response: { type: 'timer', timer: timer(state) }, events };
        } else if (request.type === 'set_prefs') {
          state.note = String(request.prefs);
          events.push({ type: 'prefs_changed', prefs: state.note });
          outcome = { response: { type: 'prefs', prefs: state.note }, events };
        } else if (request.type === 'delete_session') {
          state.note = `deleted ${request.id}`; // changes data, reports no event
        } else if (request.type === 'recent_tasks') {
          outcome = { response: { type: 'tasks', tasks: [state.note, ...state.completed] }, events };
        }
        return JSON.stringify(outcome);
      },
      save: () => JSON.stringify(state),
      next_wake_ms: () => state.ends_at ?? undefined,
    };
    return engine;
  };

  return { factory, calls, created };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const storage = {
    failing: false,
    /** Write as another tab would: not subject to this tab's failures. */
    writeFromElsewhere: (key: string, value: string) => {
      data.set(key, value);
    },
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      if (storage.failing) throw new DOMException('quota', 'QuotaExceededError');
      data.set(key, value);
    }),
  };
  return storage satisfies StorageLike & { failing: boolean };
}

/** In-process stand-in for BroadcastChannel: a message reaches every other member. */
function channelHub() {
  const members = new Set<EventChannel>();
  const posted: unknown[] = [];
  const join = (): EventChannel => {
    const channel: EventChannel = {
      onmessage: null,
      postMessage(message) {
        posted.push(message);
        for (const other of members) if (other !== channel) other.onmessage?.({ data: structuredClone(message) });
      },
      close: () => {
        members.delete(channel);
      },
    };
    members.add(channel);
    return channel;
  };
  return { join, posted, members };
}

const START: Request = { type: 'timer', command: { type: 'start' } };
const SNAPSHOT: Request = { type: 'get_snapshot' };
const NOTE: Request = { type: 'recent_tasks', limit: 10 };

async function readNote(backend: WasmBackend): Promise<string[]> {
  const response = await backend.call(NOTE);
  return response.type === 'tasks' ? response.tasks : [];
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('WasmBackend', () => {
  const open: WasmBackend[] = [];

  async function create(options: Parameters<typeof createWasmBackend>[0]): Promise<WasmBackend> {
    const backend = await createWasmBackend({ createChannel: () => null, ...options });
    open.push(backend);
    return backend;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });

  afterEach(() => {
    for (const backend of open.splice(0)) backend.dispose();
    Reflect.deleteProperty(document, 'visibilityState');
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('starts a fresh engine with a random device id and stores it at once', async () => {
    const { factory, created } = stubEngines();
    const storage = memoryStorage();
    const backend = await create({ engineFactory: factory, storage });

    expect(backend.kind).toBe('wasm');
    expect(created).toHaveLength(1);
    expect(created[0].saved).toBeUndefined();
    expect(created[0].seed).toMatch(UUID);
    const saved = JSON.parse(storage.getItem(STATE_KEY) ?? 'null') as StubState;
    expect(saved.device_id).toBe(created[0].seed);
  });

  it('loads the saved state on start', async () => {
    const { factory, created } = stubEngines();
    const saved = JSON.stringify({ device_id: 'kept', ends_at: null, session_id: null, completed: ['s1'], note: 'hello' });
    const storage = memoryStorage({ [STATE_KEY]: saved });
    const backend = await create({ engineFactory: factory, storage });

    expect(created[0].saved).toBe(saved);
    expect(await readNote(backend)).toEqual(['hello', 's1']);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('sends the envelope with the local UTC offset, the current time and a fresh UUID', async () => {
    const { factory, calls } = stubEngines();
    const backend = await create({ engineFactory: factory, storage: memoryStorage() });
    vi.setSystemTime(T0 + 1234);
    await backend.call(START);
    await backend.call(SNAPSHOT);

    expect(calls[0].envelope).toEqual({ request: START, tz_offset_min: 0 - new Date().getTimezoneOffset() });
    expect(calls[0].now).toBe(T0 + 1234);
    expect(calls[0].id).toMatch(UUID);
    expect(calls[1].id).not.toBe(calls[0].id);
  });

  it('returns the response and delivers the events to subscribers', async () => {
    const { factory } = stubEngines();
    const backend = await create({ engineFactory: factory, storage: memoryStorage() });
    const seen: PkEvent[] = [];
    const off = backend.onEvent((event) => seen.push(event));

    const response = await backend.call(START);
    expect(response.type).toBe('timer');
    expect(seen.map((e) => e.type)).toEqual(['timer_changed']);

    off();
    await backend.call({ type: 'set_prefs', prefs: 'x' as never });
    expect(seen).toHaveLength(1);
  });

  it('saves after a call with events or a writing request, and not after a plain read', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage();
    const backend = await create({ engineFactory: factory, storage });
    storage.setItem.mockClear();

    await backend.call(SNAPSHOT);
    await backend.call(NOTE);
    await backend.call({ type: 'timer', command: { type: 'tick' } }); // nothing to complete: no event
    expect(storage.setItem).not.toHaveBeenCalled();

    await backend.call(START); // has events
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect((JSON.parse(storage.getItem(STATE_KEY) ?? '{}') as StubState).ends_at).toBe(T0 + PHASE_MS);

    await backend.call({ type: 'delete_session', id: 'abc' }); // writes, but reports no event
    expect(storage.setItem).toHaveBeenCalledTimes(2);
    expect((JSON.parse(storage.getItem(STATE_KEY) ?? '{}') as StubState).note).toBe('deleted abc');
  });

  it('wakes up at the end of the phase and completes it exactly once', async () => {
    const { factory, calls } = stubEngines();
    const storage = memoryStorage();
    const backend = await create({ engineFactory: factory, storage });
    const seen: PkEvent[] = [];
    backend.onEvent((event) => seen.push(event));
    await backend.call(START);

    await vi.advanceTimersByTimeAsync(PHASE_MS - 1);
    expect(seen.filter((e) => e.type === 'phase_completed')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(seen.map((e) => e.type)).toEqual(['timer_changed', 'timer_changed', 'phase_completed', 'data_changed']);
    expect((JSON.parse(storage.getItem(STATE_KEY) ?? '{}') as StubState).completed).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(10 * PHASE_MS);
    const ticks = calls.filter((c) => c.envelope.request.type === 'timer' && c.envelope.request.command.type === 'tick');
    expect(ticks).toHaveLength(1);
    expect(seen.filter((e) => e.type === 'phase_completed')).toHaveLength(1);
  });

  it('completes the phase immediately when the user comes back to a tab whose timers were frozen', async () => {
    const { factory } = stubEngines();
    const backend = await create({ engineFactory: factory, storage: memoryStorage() });
    const seen: PkEvent[] = [];
    backend.onEvent((event) => seen.push(event));
    await backend.call(START);

    // The clock moves on, but no timer fires (a sleeping laptop, a frozen background tab).
    vi.setSystemTime(T0 + 10 * PHASE_MS);
    expect(seen.some((e) => e.type === 'phase_completed')).toBe(false);

    setVisibility('visible');
    expect(seen.filter((e) => e.type === 'phase_completed')).toHaveLength(1);

    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));
    expect(seen.filter((e) => e.type === 'phase_completed')).toHaveLength(1);
  });

  it('does not tick when the tab is merely hidden', async () => {
    const { factory, calls } = stubEngines();
    const backend = await create({ engineFactory: factory, storage: memoryStorage() });
    await backend.call(START);
    vi.setSystemTime(T0 + 10 * PHASE_MS);
    setVisibility('hidden');
    expect(calls).toHaveLength(1);
  });

  it('completes a phase that ended while the page was closed before answering anything', async () => {
    const { factory } = stubEngines();
    const saved = JSON.stringify({ device_id: 'd', ends_at: T0 - 5000, session_id: 'old', completed: [], note: '' });
    const storage = memoryStorage({ [STATE_KEY]: saved });
    const backend = await create({ engineFactory: factory, storage });

    expect(await readNote(backend)).toEqual(['', 'old']);
    expect((JSON.parse(storage.getItem(STATE_KEY) ?? '{}') as StubState).ends_at).toBeNull();
  });

  it('broadcasts events to other tabs, which reload the saved state before answering', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage();
    const hub = channelHub();
    const a = await create({ engineFactory: factory, storage, createChannel: hub.join });
    const b = await create({ engineFactory: factory, storage, createChannel: hub.join });
    const seenByA: PkEvent[] = [];
    const seenByB: PkEvent[] = [];
    a.onEvent((event) => seenByA.push(event));
    b.onEvent((event) => seenByB.push(event));

    await a.call({ type: 'set_prefs', prefs: 'from A' as never });

    expect(seenByA.map((e) => e.type)).toEqual(['prefs_changed']); // not echoed back to the sender
    expect(seenByB).toEqual([{ type: 'prefs_changed', prefs: 'from A' }]);
    expect(await readNote(b)).toEqual(['from A']);

    // And the other way round: nothing A wrote is lost when B writes next.
    await b.call(START);
    expect(seenByA.map((e) => e.type)).toEqual(['prefs_changed', 'timer_changed']);
    const state = JSON.parse(storage.getItem(STATE_KEY) ?? '{}') as StubState;
    expect(state.note).toBe('from A');
    expect(state.ends_at).toBe(T0 + PHASE_MS);
  });

  it('lets only one of two open tabs complete the phase, and both announce it once', async () => {
    const { factory, calls } = stubEngines();
    const storage = memoryStorage();
    const hub = channelHub();
    const a = await create({ engineFactory: factory, storage, createChannel: hub.join });
    const b = await create({ engineFactory: factory, storage, createChannel: hub.join });
    const completedA: PkEvent[] = [];
    const completedB: PkEvent[] = [];
    a.onEvent((event) => event.type === 'phase_completed' && completedA.push(event));
    b.onEvent((event) => event.type === 'phase_completed' && completedB.push(event));

    await a.call(START);
    await vi.advanceTimersByTimeAsync(PHASE_MS + 1000);

    expect(completedA).toHaveLength(1);
    expect(completedB).toHaveLength(1);
    expect((JSON.parse(storage.getItem(STATE_KEY) ?? '{}') as StubState).completed).toHaveLength(1);
    const ticks = calls.filter((c) => c.envelope.request.type === 'timer' && c.envelope.request.command.type === 'tick');
    expect(ticks).toHaveLength(1);
  });

  it('drops a second phase_completed for the same session', async () => {
    const { factory } = stubEngines();
    const hub = channelHub();
    const backend = await create({ engineFactory: factory, storage: memoryStorage(), createChannel: hub.join });
    const seen: PkEvent[] = [];
    backend.onEvent((event) => seen.push(event));
    const other = hub.join();
    const completed: PkEvent = {
      type: 'phase_completed', phase: 'focus', session: session('same'), next_phase: 'short_break', auto_started: false,
    };

    other.postMessage({ events: [completed] });
    other.postMessage({ events: [completed, { type: 'data_changed' }] });
    other.postMessage('garbage');
    other.postMessage({ events: [42] });

    expect(seen.map((e) => e.type)).toEqual(['phase_completed', 'data_changed']);
  });

  it('reloads the state when another tab writes it, even without a channel message', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage();
    const backend = await create({ engineFactory: factory, storage });
    const other: StubState = { device_id: 'd', ends_at: T0 + 5000, session_id: 's', completed: [], note: 'other tab' };
    storage.setItem(STATE_KEY, JSON.stringify(other));
    window.dispatchEvent(new StorageEvent('storage', { key: STATE_KEY }));

    const seen: PkEvent[] = [];
    backend.onEvent((event) => seen.push(event));
    // The wake-up was re-armed for the timer the other tab started.
    await vi.advanceTimersByTimeAsync(5000);
    expect(seen.some((e) => e.type === 'phase_completed')).toBe(true);
    expect(await readNote(backend)).toEqual(['other tab', 's']);
  });

  it('keeps the engine when another tab leaves an unreadable state', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage();
    const backend = await create({ engineFactory: factory, storage });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await backend.call({ type: 'set_prefs', prefs: 'mine' as never });
    storage.setItem(STATE_KEY, '{not json');
    window.dispatchEvent(new StorageEvent('storage', { key: STATE_KEY }));

    expect(await readNote(backend)).toEqual(['mine']);
  });

  it('puts its own state back over an unreadable one from another tab, after keeping a copy', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage();
    const backend = await create({ engineFactory: factory, storage });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await backend.call({ type: 'set_prefs', prefs: 'mine' as never });
    const good = storage.getItem(STATE_KEY);

    storage.writeFromElsewhere(STATE_KEY, '{not json');
    window.dispatchEvent(new StorageEvent('storage', { key: STATE_KEY }));

    // A reload now would find a state it can read, and the odd text is not lost either.
    expect(storage.getItem(STATE_KEY)).toBe(good);
    expect(storage.getItem(CORRUPT_KEY)).toBe('{not json');
    expect(errors).toHaveBeenCalledTimes(1);

    // The tab still follows what other tabs save afterwards.
    const other = { ...(JSON.parse(good ?? '{}') as StubState), note: 'theirs' };
    storage.writeFromElsewhere(STATE_KEY, JSON.stringify(other));
    expect(await readNote(backend)).toEqual(['theirs']);
  });

  it('does not write over an unreadable state from another tab when no copy of it can be kept', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage();
    const warnings: BackendWarning[] = [];
    const backend = await create({ engineFactory: factory, storage, onWarning: (w) => warnings.push(w) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await backend.call({ type: 'set_prefs', prefs: 'mine' as never });

    storage.writeFromElsewhere(STATE_KEY, '{not json');
    storage.failing = true;
    window.dispatchEvent(new StorageEvent('storage', { key: STATE_KEY }));
    storage.failing = false;
    await backend.call({ type: 'set_prefs', prefs: 'still mine' as never });

    expect(storage.getItem(STATE_KEY)).toBe('{not json');
    expect(warnings).toEqual(['storage_unavailable']);
    expect(await readNote(backend)).toEqual(['still mine']);
  });

  it('keeps the timer working in memory when storage fails, and warns exactly once', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage();
    const warnings: BackendWarning[] = [];
    const backend = await create({ engineFactory: factory, storage, onWarning: (w) => warnings.push(w) });
    const seen: PkEvent[] = [];
    backend.onEvent((event) => seen.push(event));
    expect(warnings).toEqual([]);

    storage.failing = true;
    await backend.call(START);
    await backend.call({ type: 'set_prefs', prefs: 'in memory' as never });
    expect(warnings).toEqual(['storage_unavailable']);

    await vi.advanceTimersByTimeAsync(PHASE_MS);
    expect(seen.filter((e) => e.type === 'phase_completed')).toHaveLength(1);
    expect(await readNote(backend)).toHaveLength(2);
    expect(warnings).toEqual(['storage_unavailable']);

    // What is in storage (even if another tab wrote it) is not loaded over the unsaved state in memory…
    const other: StubState = { device_id: 'd', ends_at: null, session_id: null, completed: [], note: 'other tab' };
    storage.writeFromElsewhere(STATE_KEY, JSON.stringify(other));
    window.dispatchEvent(new StorageEvent('storage', { key: STATE_KEY }));
    expect((await readNote(backend))[0]).toBe('in memory');

    // …and once storage works again everything is written.
    storage.failing = false;
    await backend.call({ type: 'set_prefs', prefs: 'saved again' as never });
    const state = JSON.parse(storage.getItem(STATE_KEY) ?? '{}') as StubState;
    expect(state.note).toBe('saved again');
    expect(state.completed).toHaveLength(1);
    expect(warnings).toEqual(['storage_unavailable']);
  });

  it('does not tell other tabs about changes it could not save', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage();
    const hub = channelHub();
    const backend = await create({ engineFactory: factory, storage, createChannel: hub.join });
    storage.failing = true;
    await backend.call(START);
    expect(hub.posted).toEqual([]);
  });

  it('works without any storage (blocked site data)', async () => {
    const { factory } = stubEngines();
    const warnings: BackendWarning[] = [];
    const backend = await create({ engineFactory: factory, storage: null, onWarning: (w) => warnings.push(w) });

    expect(warnings).toEqual(['storage_unavailable']);
    const response = await backend.call(START);
    expect(response.type).toBe('timer');
    expect(warnings).toHaveLength(1);
  });

  it('starts fresh, keeps a copy and warns when the saved state is unreadable', async () => {
    const { factory, created } = stubEngines();
    const storage = memoryStorage({ [STATE_KEY]: '{"broken":' });
    const warnings: BackendWarning[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const backend = await create({ engineFactory: factory, storage, onWarning: (w) => warnings.push(w) });

    expect(warnings).toEqual(['state_corrupt']);
    expect(storage.getItem(CORRUPT_KEY)).toBe('{"broken":');
    expect(created).toHaveLength(1);
    expect(created[0].saved).toBeUndefined();
    expect((await backend.call(START)).type).toBe('timer');
  });

  it('recovers what can still be read of a damaged state, keeps a copy of it and saves the result', async () => {
    const { factory, created } = stubEngines();
    const damaged = '{"device_id":"dev-1","note":"kept","completed":["a","b"],"ends_at":null,"session_id":null,';
    const recovering: EngineFactory = (saved, seed) => factory(saved, seed);
    recovering.recover = (saved, seed) => {
      expect(saved).toBe(damaged);
      const whole = factory(`${saved.slice(0, -1)}}`, seed);
      return { ...whole, skipped_rows: () => 3 };
    };
    const storage = memoryStorage({ [STATE_KEY]: damaged });
    const warnings: BackendWarning[] = [];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const backend = await create({ engineFactory: recovering, storage, onWarning: (w) => warnings.push(w) });

    expect(warnings).toEqual(['state_recovered']);
    expect(storage.getItem(CORRUPT_KEY)).toBe(damaged);
    expect(created).toHaveLength(1); // no empty engine was made on the way
    expect(await readNote(backend)).toEqual(['kept', 'a', 'b']);
    // Saved at once: a reload loads it with the plain constructor.
    const stored = storage.getItem(STATE_KEY) ?? '';
    expect(() => factory(stored, 'other-seed')).not.toThrow();
    expect((JSON.parse(stored) as StubState).device_id).toBe('dev-1');
    expect(errors.mock.calls.some((call) => String(call[0]).includes('3 unreadable entries'))).toBe(true);
  });

  it('starts fresh when nothing of the damaged state can be recovered', async () => {
    const { factory, created } = stubEngines();
    const hopeless: EngineFactory = (saved, seed) => factory(saved, seed);
    hopeless.recover = () => {
      throw new Error('saved state cannot be recovered');
    };
    const storage = memoryStorage({ [STATE_KEY]: 'not json' });
    const warnings: BackendWarning[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await create({ engineFactory: hopeless, storage, onWarning: (w) => warnings.push(w) });

    expect(warnings).toEqual(['state_corrupt']);
    expect(storage.getItem(CORRUPT_KEY)).toBe('not json');
    expect(created).toHaveLength(1);
    expect(created[0].saved).toBeUndefined();
  });

  it('never replaces the first copy of a damaged state: a later one goes next to it', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage({ [STATE_KEY]: '{"second":', [CORRUPT_KEY]: '{"first":' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await create({ engineFactory: factory, storage });

    expect(storage.getItem(CORRUPT_KEY)).toBe('{"first":');
    expect(storage.getItem(CORRUPT_LATER_KEY)).toBe('{"second":');
  });

  it('keeps one copy when the same damaged state is met again', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage({ [STATE_KEY]: '{"first":', [CORRUPT_KEY]: '{"first":' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await create({ engineFactory: factory, storage });

    expect(storage.getItem(CORRUPT_KEY)).toBe('{"first":');
    expect(storage.getItem(CORRUPT_LATER_KEY)).toBeNull();
  });

  it('leaves a damaged state where it is when no copy of it can be stored', async () => {
    const { factory } = stubEngines();
    const storage = memoryStorage({ [STATE_KEY]: '{"broken":' });
    storage.failing = true;
    const warnings: BackendWarning[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const backend = await create({ engineFactory: factory, storage, onWarning: (w) => warnings.push(w) });
    storage.failing = false;
    expect((await backend.call(START)).type).toBe('timer');

    // The only copy of the unreadable text is the one in place: nothing was written over it.
    expect(storage.getItem(STATE_KEY)).toBe('{"broken":');
    expect(warnings).toEqual(['state_corrupt', 'storage_unavailable']);
  });

  it('sends the technical reason of a failed call to the console, not to the caller', async () => {
    const { factory } = stubEngines();
    let detail: string | undefined;
    const telling: EngineFactory = (saved, seed) => ({ ...factory(saved, seed), last_error_detail: () => detail });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const backend = await create({ engineFactory: telling, storage: memoryStorage() });

    await backend.call(SNAPSHOT);
    expect(errors).not.toHaveBeenCalled();

    detail = 'EOF while parsing an object at line 1 column 40';
    const response = await backend.call(SNAPSHOT);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(errors.mock.calls[0].join(' ')).toContain(detail);
    expect(JSON.stringify(response)).not.toContain(detail);
  });

  it('rejects when the engine itself fails', async () => {
    const { factory } = stubEngines();
    const broken: EngineFactory = (saved, seed) => {
      const engine = factory(saved, seed);
      return { ...engine, call: () => { throw new Error('unreachable executed'); } };
    };
    const backend = await create({ engineFactory: broken, storage: memoryStorage() });
    await expect(backend.call(SNAPSHOT)).rejects.toThrow('unreachable executed');
  });

  it('stops everything on dispose', async () => {
    const { factory, calls } = stubEngines();
    const backend = await create({ engineFactory: factory, storage: memoryStorage() });
    await backend.call(START);
    backend.dispose();

    vi.setSystemTime(T0 + 10 * PHASE_MS);
    await vi.advanceTimersByTimeAsync(PHASE_MS);
    window.dispatchEvent(new Event('focus'));
    expect(calls).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    await expect(backend.call(SNAPSHOT)).rejects.toThrow();
  });
});

describe('newId', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns a v4 UUID', () => {
    expect(newId()).toMatch(UUID);
    expect(newId()).not.toBe(newId());
  });

  it('still works where crypto.randomUUID is missing (page not served over HTTPS)', () => {
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
    try {
      expect(newId()).toMatch(UUID);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: original });
    }
  });
});
