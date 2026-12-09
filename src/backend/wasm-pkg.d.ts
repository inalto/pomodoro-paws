// Shape of the wasm-pack output (`npm run build:wasm`, crates/pk-wasm → src/wasm-pkg, target "web").
// Declared here so the UI type-checks before (and without) building the WebAssembly core.
// This file must stay a script (no top-level import/export) so the declaration is ambient.
declare module '@/wasm-pkg/pk_wasm.js' {
  /** pk-core's `Engine<MemoryStore>` behind wasm-bindgen. */
  export class PkEngine {
    /**
     * @param saved_state_json what `save()` returned earlier, or `undefined` for a fresh store
     * @param seed_device_id used as the device id only if the saved state has none
     */
    constructor(saved_state_json: string | undefined, seed_device_id: string);
    /** `envelope_json` = serialized `Envelope`; returns a serialized `Outcome`. */
    call(envelope_json: string, now_ms: number, new_id: string): string;
    /** The whole store as JSON. */
    save(): string;
    /** When the host must send `tick` next (`ends_at_ms` while running). */
    next_wake_ms(): number | undefined;
    free(): void;
  }

  /** Loads and instantiates the `.wasm` file. Must resolve before `PkEngine` is used. */
  export default function init(input?: unknown): Promise<unknown>;
}
