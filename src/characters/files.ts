// Character files in and out of the device, like src/transfer.ts does for the history: the system
// dialogs in Tauri, a file input and a download in the browser. What the text means is ./transfer.ts.
import { IS_TAURI } from '@/config';
import { t } from '@/i18n';
import { PKC_BUNDLE_MAX_BYTES, type CharacterFile } from './transfer';

const errors = t.customize.transfer.errors;
const KB = PKC_BUNDLE_MAX_BYTES / 1024;

/** What the file input offers: bundles and manifests (JSON) and drawings (SVG). */
export const CHARACTER_ACCEPT = '.json,.svg,application/json,image/svg+xml';

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function pickInBrowser(): Promise<CharacterFile[] | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = CHARACTER_ACCEPT;
    input.hidden = true;
    const finish = (run: () => void) => {
      input.remove();
      run();
    };
    input.addEventListener('cancel', () => finish(() => resolve(null)));
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) return finish(() => resolve(null));
      // Refused before being read: a character is small, a big file is not one.
      if (files.some((file) => file.size > PKC_BUNDLE_MAX_BYTES)) return finish(() => reject(new Error(errors.tooLarge(KB))));
      Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() }))).then(
        (read) => finish(() => resolve(read)),
        () => finish(() => reject(new Error(errors.readFailed))),
      );
    });
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * Let the user choose a `.pkc.json` file, or a `character.svg` and its `manifest.json` together.
 * Resolves `null` if they cancelled; rejects with an Italian message when a file cannot be read.
 */
export async function pickCharacterFiles(): Promise<CharacterFile[] | null> {
  if (!IS_TAURI) return pickInBrowser();
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({
    multiple: true,
    directory: false,
    filters: [{ name: t.customize.title, extensions: ['json', 'svg'] }],
  });
  const paths = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
  if (paths.length === 0) return null;
  // At most two files make a character: a longer list is refused without reading anything.
  if (paths.length > 2) return paths.map((path) => ({ name: baseName(path), text: '' }));
  const { invoke } = await import('@tauri-apps/api/core');
  const files: CharacterFile[] = [];
  for (const path of paths) {
    const text = await invoke<string>('import_read_file', { path });
    files.push({ name: baseName(path), text });
  }
  return files;
}

/** Save a character file where the user chooses. Resolves `false` if they cancelled. */
export async function saveCharacterFile(fileName: string, text: string): Promise<boolean> {
  if (IS_TAURI) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: fileName, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (!path) return false;
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('export_character_to_file', { path, contents: text });
    return true;
  }
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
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
