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

  it('starts empty when the saved state is missing or corrupt', () => {
    for (const saved of [undefined, '', 'not json', '[1,2]', '{"sessions":42}']) {
      const engine = new PkEngine(saved, 'device-a');
      expect(call(engine, { type: 'get_snapshot' }, T0).response.type).toBe('snapshot');
      expect(listSessions(engine, T0)).toEqual([]);
    }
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
