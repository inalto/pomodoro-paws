import { describe, expect, it, vi } from 'vitest';
import type { Outcome, PkEvent, Request, TimerState } from '@/types';
import { COMMAND, EVENT_NAME, createTauriBackend } from './tauri';
import type { TauriDeps } from './tauri';

const TIMER: TimerState = {
  phase: 'focus', status: 'running', ends_at_ms: 1000, remaining_ms: 1000, duration_ms: 1000, cycle_index: 0,
  task: '', session_id: 's', started_at_ms: 0,
};
const CHANGED: PkEvent = { type: 'timer_changed', timer: TIMER };

function fakeTauri(outcome: Outcome) {
  let handler: ((event: { payload: unknown }) => void) | null = null;
  const unlisten = vi.fn();
  const deps = {
    invoke: vi.fn(async (_command: string, _args: Record<string, unknown>): Promise<unknown> => outcome),
    listen: vi.fn(async (_event: string, h: (event: { payload: unknown }) => void) => {
      handler = h;
      return unlisten;
    }),
  } satisfies TauriDeps;
  return { deps, unlisten, emit: (payload: unknown) => handler?.({ payload }) };
}

describe('TauriBackend', () => {
  it('invokes pk_call with the envelope and returns the response', async () => {
    const { deps } = fakeTauri({ response: { type: 'timer', timer: TIMER }, events: [] });
    const backend = await createTauriBackend(deps);
    const request: Request = { type: 'timer', command: { type: 'start' } };

    const response = await backend.call(request);

    expect(backend.kind).toBe('tauri');
    expect(COMMAND).toBe('pk_call');
    expect(deps.invoke).toHaveBeenCalledWith('pk_call', {
      envelope: { request, tz_offset_min: -new Date().getTimezoneOffset() },
    });
    expect(response).toEqual({ type: 'timer', timer: TIMER });
  });

  it('delivers host events, and does not deliver the events of its own outcome a second time', async () => {
    const { deps, emit } = fakeTauri({ response: { type: 'timer', timer: TIMER }, events: [CHANGED] });
    const backend = await createTauriBackend(deps);
    const seen: PkEvent[] = [];
    backend.onEvent((event) => seen.push(event));

    await backend.call({ type: 'timer', command: { type: 'start' } });
    expect(seen).toEqual([]); // the host emits them to this window too: that is the only delivery

    emit(CHANGED);
    expect(seen).toEqual([CHANGED]);
    expect(deps.listen).toHaveBeenCalledTimes(1);
    expect(deps.listen.mock.calls[0][0]).toBe(EVENT_NAME);
    expect(EVENT_NAME).toBe('pk://event');
  });

  it('accepts a list of events in one message and ignores junk', async () => {
    const { deps, emit } = fakeTauri({ response: { type: 'ok' }, events: [] });
    const backend = await createTauriBackend(deps);
    const seen: PkEvent[] = [];
    backend.onEvent((event) => seen.push(event));

    emit([CHANGED, { type: 'data_changed' }]);
    emit(null);
    emit('nope');

    expect(seen.map((e) => e.type)).toEqual(['timer_changed', 'data_changed']);
  });

  it('keeps delivering to the other listeners when one throws or unsubscribes', async () => {
    const { deps, emit } = fakeTauri({ response: { type: 'ok' }, events: [] });
    const backend = await createTauriBackend(deps);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    const gone = vi.fn();
    backend.onEvent(() => {
      throw new Error('boom');
    });
    backend.onEvent(good);
    backend.onEvent(gone)();

    emit(CHANGED);

    expect(good).toHaveBeenCalledTimes(1);
    expect(gone).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('rejects on transport failure and stops listening on dispose', async () => {
    const { deps, unlisten, emit } = fakeTauri({ response: { type: 'ok' }, events: [] });
    deps.invoke.mockRejectedValueOnce(new Error('ipc down'));
    const backend = await createTauriBackend(deps);
    const seen = vi.fn();
    backend.onEvent(seen);

    await expect(backend.call({ type: 'get_snapshot' })).rejects.toThrow('ipc down');

    backend.dispose();
    emit(CHANGED);
    expect(unlisten).toHaveBeenCalledTimes(1);
    expect(seen).not.toHaveBeenCalled();
  });
});
