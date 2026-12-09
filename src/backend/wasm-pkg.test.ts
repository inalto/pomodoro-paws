// @vitest-environment node
// The real WebAssembly core, as built by `npm run build:wasm` into src/wasm-pkg.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { PkEngine, initSync } from '../wasm-pkg/pk_wasm.js';

interface Outcome {
  response: { type: string; [key: string]: unknown };
  events: { type: string; [key: string]: unknown }[];
}

const T0 = Date.UTC(2026, 0, 15, 9, 0, 0);
let ids = 0;

function call(engine: PkEngine, request: unknown, nowMs: number): Outcome {
  const envelope = JSON.stringify({ request, tz_offset_min: 60 });
  return JSON.parse(engine.call(envelope, nowMs, `test-id-${++ids}`)) as Outcome;
}

function listSessions(engine: PkEngine, nowMs: number): { id: string; completed: boolean }[] {
  const outcome = call(engine, { type: 'list_sessions', from_ms: 0, to_ms: nowMs + 1 }, nowMs);
  expect(outcome.response.type).toBe('sessions');
  return outcome.response.sessions as { id: string; completed: boolean }[];
}

/** Starts a focus phase at T0 and ticks one second after its end. Returns the tick time. */
function runOneFocus(engine: PkEngine): { endMs: number; ticked: Outcome } {
  const started = call(engine, { type: 'timer', command: { type: 'start' } }, T0);
  expect(started.response.type).toBe('timer');
  const wake = engine.next_wake_ms();
  expect(wake).toBeGreaterThan(T0);
  const endMs = (wake as number) + 1000;
  const ticked = call(engine, { type: 'timer', command: { type: 'tick' } }, endMs);
  return { endMs, ticked };
}

beforeAll(() => {
  const bytes = readFileSync(new URL('../wasm-pkg/pk_wasm_bg.wasm', import.meta.url));
  initSync({ module: bytes });
});

describe('pk-wasm package', () => {
  it('answers get_snapshot on a fresh engine', () => {
    const engine = new PkEngine(undefined, 'device-a');
    const outcome = call(engine, { type: 'get_snapshot' }, T0);
    expect(outcome.response.type).toBe('snapshot');
    expect(outcome.response.snapshot).toBeTypeOf('object');
    expect(outcome.events).toEqual([]);
    expect(engine.next_wake_ms()).toBeUndefined();
  });

  it('completes a phase when called past its end and records the session', () => {
    const engine = new PkEngine(undefined, 'device-a');
    const { endMs, ticked } = runOneFocus(engine);

    const completed = ticked.events.find((event) => event.type === 'phase_completed');
    expect(completed).toBeDefined();
    expect(completed?.phase).toBe('focus');

    const sessions = listSessions(engine, endMs);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].completed).toBe(true);
    expect(sessions[0].id).toBe((completed?.session as { id: string }).id);
  });

  it('keeps the session through save() and a new engine', () => {
    const first = new PkEngine(undefined, 'device-a');
    const { endMs } = runOneFocus(first);
    const before = listSessions(first, endMs);
    const saved = first.save();
    expect(() => JSON.parse(saved)).not.toThrow();

    const second = new PkEngine(saved, 'device-b');
    expect(listSessions(second, endMs)).toEqual(before);
    // The stored device id wins over the new seed, so the saved form is unchanged.
    expect(second.save()).toBe(saved);
  });

  it('starts empty only when there is no saved state', () => {
    for (const saved of [undefined, '', '  \n']) {
      const engine = new PkEngine(saved, 'device-a');
      expect(engine.skipped_rows()).toBe(0);
      expect(call(engine, { type: 'get_snapshot' }, T0).response.type).toBe('snapshot');
      expect(listSessions(engine, T0)).toEqual([]);
    }
  });

  it('refuses a saved state it cannot read in full, instead of starting empty over it', () => {
    const first = new PkEngine(undefined, 'device-a');
    runOneFocus(first);
    const saved = first.save();
    const cutShort = saved.slice(0, -7);
    const oneBadRow = saved.replace('"phase":"focus"', '"phase":"nap"');
    expect(oneBadRow).not.toBe(saved);
    for (const bad of ['not json', '[1,2]', '{"sessions":42}', 'null', '42', cutShort, oneBadRow]) {
      expect(() => new PkEngine(bad, 'device-a'), bad).toThrow(/saved state unreadable/);
    }
  });

  it('recovers every row that can still be read and counts the ones it left out', () => {
    const first = new PkEngine(undefined, 'device-a');
    const { endMs } = runOneFocus(first);
    // A second pomodoro: skip the proposed break, then a whole focus again.
    call(first, { type: 'timer', command: { type: 'skip' } }, endMs);
    call(first, { type: 'timer', command: { type: 'start' } }, endMs);
    const secondEnd = (first.next_wake_ms() as number) + 1000;
    call(first, { type: 'timer', command: { type: 'tick' } }, secondEnd);
    const before = listSessions(first, secondEnd);
    expect(before).toHaveLength(2);

    const damaged = first.save().replace('"phase":"focus"', '"phase":"nap"');
    expect(() => new PkEngine(damaged, 'device-b')).toThrow();

    const recovered = PkEngine.recover(damaged, 'device-b');
    expect(recovered.skipped_rows()).toBe(1);
    const kept = listSessions(recovered, secondEnd);
    expect(kept).toHaveLength(1);
    expect(before.map((s) => s.id)).toContain(kept[0].id);
    // What it saves is a state the constructor accepts again, with the device id it had.
    const again = new PkEngine(recovered.save(), 'device-c');
    expect(listSessions(again, secondEnd)).toEqual(kept);
    expect((call(again, { type: 'get_snapshot' }, T0).response.snapshot as { device_id: string }).device_id).toBe('device-a');

    expect(() => PkEngine.recover('not json', 'device-b')).toThrow(/cannot be recovered/);
    expect(() => PkEngine.recover('[1,2]', 'device-b')).toThrow(/cannot be recovered/);
  });

  it('keeps the technical reason of a failed call apart from the sentence for the user', () => {
    const engine = new PkEngine(undefined, 'device-a');
    expect(engine.last_error_detail()).toBeUndefined();
    const outcome = call(engine, { type: 'import', data: '{"format":"pomodoro-kitty","version":1,' }, T0);
    const detail = engine.last_error_detail();
    expect(detail).toBeTypeOf('string');
    expect(JSON.stringify(outcome.response)).not.toContain(detail as string);
    // The next call that works clears it.
    call(engine, { type: 'get_snapshot' }, T0);
    expect(engine.last_error_detail()).toBeUndefined();
  });

  it('returns an error response for a garbage envelope without throwing', () => {
    const engine = new PkEngine(undefined, 'device-a');
    for (const garbage of ['', '{{{', '42', '{"request":{"type":"no_such_request"}}']) {
      const outcome = JSON.parse(engine.call(garbage, T0, 'id')) as Outcome;
      expect(outcome.response.type).toBe('error');
      expect(outcome.response.message).toBeTypeOf('string');
      expect(outcome.events).toEqual([]);
    }
    // Odd clock values must not throw either, and the engine stays usable.
    expect(() => engine.call('{"request":{"type":"get_snapshot"}}', Number.NaN, '')).not.toThrow();
    expect(call(engine, { type: 'get_snapshot' }, T0).response.type).toBe('snapshot');
  });
});
