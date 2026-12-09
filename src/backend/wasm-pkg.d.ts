// Shape of the wasm-pack output (`npm run build:wasm`, crates/pk-wasm → src/wasm-pkg, target "web").
// Declared here so the UI type-checks before (and without) building the WebAssembly core.
// This file must stay a script (no top-level import/export) so the declaration is ambient.
declare module '@/wasm-pkg/pk_wasm.js' {
  /** pk-core's `Engine<MemoryStore>` behind wasm-bindgen. */
  export class PkEngine {
    /**
     * Throws when `saved_state_json` is there but cannot be read in full (not JSON, cut short, one
     * row this build does not understand): keep a copy of the text, then try `PkEngine.recover`.
     * @param saved_state_json what `save()` returned earlier; `undefined` or '' for a fresh store
     * @param seed_device_id used as the device id only if the saved state has none
     */
    constructor(saved_state_json: string | null | undefined, seed_device_id: string);
    /**
     * Loads what can still be read of a saved state the constructor refused; `skipped_rows()` then
     * says how many entries were left out. Throws only if the text is not a JSON object at all.
     */
    static recover(saved_state_json: string, seed_device_id: string): PkEngine;
    /** Entries `recover` could not read and left out. Always 0 for an engine made by the constructor. */
    skipped_rows(): number;
    /** `envelope_json` = serialized `Envelope`; returns a serialized `Outcome`. Never throws. */
    call(envelope_json: string, now_ms: number, new_id: string): string;
    /** The technical reason behind the last `call` that failed (English, for the console), if any. */
    last_error_detail(): string | undefined;
    /** The whole store as JSON. */
    save(): string;
    /** When the host must send `tick` next (`ends_at_ms` while running). */
    next_wake_ms(): number | undefined;
    free(): void;
  }

  /** Loads and instantiates the `.wasm` file. Must resolve before `PkEngine` is used. */
  export default function init(input?: unknown): Promise<unknown>;
}
