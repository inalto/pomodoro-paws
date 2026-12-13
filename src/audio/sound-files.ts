// Files in and out for the user's sounds, like src/characters/files.ts does for characters: the
// system dialogs in the app, a file input and a download in the browser.
//   - audio files on a phone (Tauri on Android and iOS): the system picker, then the host reads
//     the file it returned (`sound_pick_read`, 10 MB at most); elsewhere the section's own
//     <input type="file"> is used (it works in the desktop webview too);
//   - sound packs (`.pks.json`): saved where the user chooses (`export_sound_pack_to_file`, the
//     same way characters are saved) or downloaded; read back through `sound_pack_read_file`
//     in the app (a file over the pack's size is refused unread, as the browser does from its size).
import { IS_TAURI } from '@/config';
import { isMobileDevice } from '@/platform';
import { MAX_PACK_BYTES, PACK_ACCEPT } from './pack';
import { ACCEPT, FileTooLarge } from './process';

/** What the processing pipeline needs of a file (process.ts, `prepareFile`). */
export interface PickedFile {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

function baseName(path: string): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  })();
  return decoded.split(/[\\/:]/).pop() || decoded;
}

/** True where the section uses the system picker instead of its file input. */
export function usesSystemPicker(): boolean {
  return IS_TAURI && isMobileDevice();
}

/** The system picker (phones): the chosen files, read by the host when they are processed.
 *  Resolves [] if the user cancelled. */
export async function pickAudioFiles(): Promise<PickedFile[]> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({
    multiple: true,
    directory: false,
    filters: [{ name: 'Audio', extensions: ACCEPT.split(',').map((ext) => ext.replace('.', '')) }],
  });
  const paths = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
  const { invoke } = await import('@tauri-apps/api/core');
  return paths.map((path) => ({
    name: baseName(path),
    // Not known before reading: the host refuses a file over 10 MB without reading it.
    size: 0,
    async arrayBuffer() {
      let data: unknown;
      try {
        data = await invoke('sound_pick_read', { path });
      } catch (error) {
        if (String(error).startsWith('sound:large')) throw new FileTooLarge();
        throw error;
      }
      if (data instanceof ArrayBuffer) return data;
      if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
      if (Array.isArray(data)) return Uint8Array.from(data as number[]).buffer;
      throw new Error('unexpected answer');
    },
  }));
}

/** Save a sound pack where the user chooses. Resolves false if they cancelled. */
export async function savePackFile(fileName: string, text: string): Promise<boolean> {
  if (IS_TAURI) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: fileName, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (!path) return false;
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('export_sound_pack_to_file', { path, contents: text });
    return true;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Let the download start before the URL is released.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

/** A pack file the user chose: its name and text, or `text: null` when it is too large to be
 *  one (refused before it is read). Resolves null if they cancelled. */
export async function pickPackFile(): Promise<{ name: string; text: string | null } | null> {
  if (IS_TAURI) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ multiple: false, directory: false, filters: [{ name: 'JSON', extensions: ['json'] }] });
    const path = Array.isArray(picked) ? picked[0] : picked;
    if (typeof path !== 'string' || path === '') return null;
    const { invoke } = await import('@tauri-apps/api/core');
    // The host refuses a file over the pack's size without reading it (`sound:large`).
    let text: string;
    try {
      text = await invoke<string>('sound_pack_read_file', { path });
    } catch (error) {
      if (String(error).startsWith('sound:large')) return { name: baseName(path), text: null };
      throw error;
    }
    return { name: baseName(path), text: text.length > MAX_PACK_BYTES ? null : text };
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = PACK_ACCEPT;
    input.hidden = true;
    const finish = (run: () => void) => {
      input.remove();
      run();
    };
    input.addEventListener('cancel', () => finish(() => resolve(null)));
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return finish(() => resolve(null));
      if (file.size > MAX_PACK_BYTES) return finish(() => resolve({ name: file.name, text: null }));
      file.text().then(
        (text) => finish(() => resolve({ name: file.name, text })),
        (error: unknown) => finish(() => reject(error)),
      );
    });
    document.body.appendChild(input);
    input.click();
  });
}
