// TODO(Task 4): pick TauriBackend when IS_TAURI, otherwise WasmBackend (lazy import), and cache it.
import type { Backend } from './backend';

export type { Backend } from './backend';

export async function getBackend(): Promise<Backend> {
  throw new Error('not implemented');
}

/** Tests may inject a fake backend. Pass `null` to clear. */
export function setBackendForTests(_backend: Backend | null): void {
  throw new Error('not implemented');
}
