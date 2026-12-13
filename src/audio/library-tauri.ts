// The app's sound library: files in <app data>/sounds, kept by the host (src-tauri/src/sounds.rs).
// The WAV travels as raw bytes where the platform allows it: `sound_add` gets it as the request body
// (the name and gain ride in a header) and `sound_read` answers with the bytes. On Android (and after
// a fallback to postMessage) Tauri turns the Uint8Array into a JSON array of numbers; the host takes
// that too, and the answer of `sound_read` may then be an array.
import { invoke } from '@tauri-apps/api/core';
import {
  checkNewSound, checkPatch, SOUND_ID_RE, SoundLibraryError, type AddResult, type CustomSound, type SoundLibrary,
  type SoundLibraryErrorCode,
} from './library';

/** Header carrying `{ name, gain }` of `sound_add`, as percent-encoded JSON (headers are ASCII). */
export const META_HEADER = 'x-pk-sound';

export type Invoke = (command: string, args?: unknown, options?: { headers: Record<string, string> }) => Promise<unknown>;

const CODES: readonly SoundLibraryErrorCode[] = ['limit', 'space', 'invalid', 'unavailable', 'io'];

/** The host answers `sound:<code>` (or `sound:missing` for a file that is gone). */
function hostError(error: unknown): SoundLibraryError {
  const text = typeof error === 'string' ? error : String((error as { message?: unknown } | null)?.message ?? error);
  const code = /^sound:([a-z]+)/.exec(text)?.[1] as SoundLibraryErrorCode | undefined;
  // Anything else (a broken IPC, an unexpected answer) is worth a retry, not "unavailable".
  return new SoundLibraryError(code && CODES.includes(code) ? code : 'io', text);
}

export function createTauriLibrary(call: Invoke = invoke as Invoke): SoundLibrary {
  return {
    async list() {
      try {
        return (await call('sound_list')) as CustomSound[];
      } catch (error) {
        throw hostError(error);
      }
    },

    async read(id) {
      if (!SOUND_ID_RE.test(id)) return null;
      try {
        const data = await call('sound_read', { id });
        if (data instanceof ArrayBuffer) return data;
        if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
        if (Array.isArray(data)) return Uint8Array.from(data as number[]).buffer;
        return null;
      } catch (error) {
        if (String(error).startsWith('sound:missing')) return null;
        throw hostError(error);
      }
    },

    async add(wav, meta): Promise<AddResult> {
      checkNewSound(wav, meta);
      const header = encodeURIComponent(JSON.stringify({ name: meta.name, gain: meta.gain }));
      try {
        return (await call('sound_add', new Uint8Array(wav), { headers: { [META_HEADER]: header } })) as AddResult;
      } catch (error) {
        throw hostError(error);
      }
    },

    async update(id, patch) {
      const clean = checkPatch(patch);
      if (!SOUND_ID_RE.test(id)) throw new SoundLibraryError('invalid', 'bad id');
      try {
        return (await call('sound_update', { id, patch: clean })) as CustomSound;
      } catch (error) {
        throw hostError(error);
      }
    },

    async remove(id) {
      if (!SOUND_ID_RE.test(id)) return;
      try {
        await call('sound_remove', { id });
      } catch (error) {
        throw hostError(error);
      }
    },
  };
}
