// Picks the backend for this environment: the Tauri host when running in the app shell, otherwise the
// WebAssembly core. Both are loaded lazily so each build only pays for the one it uses.
import { IS_TAURI } from '@/config';
import type { Backend } from './backend';
import type { BackendWarning } from './wasm';

export type { Backend } from './backend';
export type { BackendWarning } from './wasm';

let cached: Promise<Backend> | null = null;
let injected: Backend | null = null;

const warningListeners = new Set<(warning: BackendWarning) => void>();
/** Warnings raised before anyone listened; handed to the first listener. */
const pendingWarnings: BackendWarning[] = [];

function emitWarning(warning: BackendWarning): void {
  if (warningListeners.size === 0) {
    pendingWarnings.push(warning);
    return;
  }
  for (const listener of [...warningListeners]) listener(warning);
}

/**
 * Subscribe to one-time warnings from the backend (e.g. the browser refuses to store data).
 * Returns an unsubscribe function.
 */
export function onBackendWarning(listener: (warning: BackendWarning) => void): () => void {
  warningListeners.add(listener);
  for (const warning of pendingWarnings.splice(0)) listener(warning);
  return () => {
    warningListeners.delete(listener);
  };
}

async function create(): Promise<Backend> {
  if (IS_TAURI) {
    const { createTauriBackend } = await import('./tauri');
    return createTauriBackend();
  }
  const { createWasmBackend } = await import('./wasm');
  return createWasmBackend({ onWarning: emitWarning });
}

/** The one backend of this window. The promise is cached; a failed start can be retried. */
export function getBackend(): Promise<Backend> {
  if (injected) return Promise.resolve(injected);
  cached ??= create().catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}

/** Tests may inject a fake backend. Pass `null` to clear. */
export function setBackendForTests(backend: Backend | null): void {
  injected = backend;
  cached = null;
  pendingWarnings.length = 0;
}
