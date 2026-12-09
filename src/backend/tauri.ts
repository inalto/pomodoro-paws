// Desktop / mobile backend: the core runs in the Tauri host (Rust) over SQLite.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Backend } from './backend';
import type { Envelope, Outcome, PkEvent, Request, Response } from '@/types';

export const COMMAND = 'pk_call';
export const EVENT_NAME = 'pk://event';

/** The two Tauri functions this backend uses. Tests inject fakes. */
export interface TauriDeps {
  invoke(command: string, args: Record<string, unknown>): Promise<unknown>;
  listen(event: string, handler: (event: { payload: unknown }) => void): Promise<() => void>;
}

export interface TauriBackend extends Backend {
  /** Stop listening to host events. */
  dispose(): void;
}

function isEvent(value: unknown): value is PkEvent {
  return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string';
}

export async function createTauriBackend(deps: TauriDeps = { invoke, listen }): Promise<TauriBackend> {
  const listeners = new Set<(event: PkEvent) => void>();

  // The host emits every event to every window, this one included. That is the only delivery path:
  // the events inside the returned outcome are deliberately not dispatched again.
  const unlisten = await deps.listen(EVENT_NAME, ({ payload }) => {
    const events = Array.isArray(payload) ? payload : [payload];
    for (const event of events) {
      if (!isEvent(event)) continue;
      for (const listener of [...listeners]) {
        try {
          listener(event);
        } catch (error) {
          console.error('[pk] event listener failed', error);
        }
      }
    }
  });

  return {
    kind: 'tauri',

    async call(request: Request): Promise<Response> {
      const envelope: Envelope = { request, tz_offset_min: -new Date().getTimezoneOffset() };
      const outcome = (await deps.invoke(COMMAND, { envelope })) as Outcome;
      return outcome.response;
    },

    onEvent(listener: (event: PkEvent) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose(): void {
      unlisten();
      listeners.clear();
    },
  };
}
