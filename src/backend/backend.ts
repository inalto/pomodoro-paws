// CONTRACT FILE — the only door between the UI and the Rust core.
import type { PkEvent, Request, Response } from '@/types';

export interface Backend {
  /** Which implementation is running. */
  readonly kind: 'tauri' | 'wasm';
  /** Send one request to the core. Rejects only on transport failure; core errors come back as `{type:'error'}`. */
  call(request: Request): Promise<Response>;
  /** Subscribe to core events (from this window or any other). Returns an unsubscribe function. */
  onEvent(listener: (event: PkEvent) => void): () => void;
}
