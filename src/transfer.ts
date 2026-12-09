// Export / import of the history file. The core builds and merges the data; this module only
// moves the text in and out of the device (native dialogs in Tauri, download / file input in the browser).
import { APP_NAME, IS_TAURI } from '@/config';
import { t } from '@/i18n';
import { call } from '@/stores/app';
import type { ImportReport } from '@/types';

/** Files larger than this are refused before being read. */
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

const pad = (n: number) => String(n).padStart(2, '0');

/** "pomodoro-paws-2026-12-09.json" (local date). */
export function exportFileName(date: Date = new Date()): string {
  const slug = APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${slug}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

const JSON_FILTER = [{ name: 'JSON', extensions: ['json'] }];

/** Save the history to a file chosen by the user. Resolves `false` if the user cancelled. */
export async function exportHistory(includeSettings: boolean): Promise<boolean> {
  const name = exportFileName();

  if (IS_TAURI) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: name, filters: JSON_FILTER });
    if (!path) return false;
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('export_to_file', { path, includeSettings });
    return true;
  }

  const { file } = await call({ type: 'export', include_settings: includeSettings }, 'export');
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Let the download start before the URL is released.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

function pickInBrowser(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.hidden = true;
    const finish = (run: () => void) => {
      input.remove();
      run();
    };
    input.addEventListener('cancel', () => finish(() => resolve(null)));
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return finish(() => resolve(null));
      if (file.size > MAX_IMPORT_BYTES) return finish(() => reject(new Error(t.settings.data.fileTooLarge)));
      file.text().then(
        (text) => finish(() => resolve(text)),
        () => finish(() => reject(new Error(t.settings.data.readFailed))),
      );
    });
    document.body.appendChild(input);
    input.click();
  });
}

/** Let the user choose an export file and return its text, or `null` if they cancelled. */
export async function pickImportFile(): Promise<string | null> {
  if (!IS_TAURI) return pickInBrowser();
  const { open } = await import('@tauri-apps/plugin-dialog');
  const path = await open({ multiple: false, directory: false, filters: JSON_FILTER });
  if (typeof path !== 'string') return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('import_read_file', { path });
}

/** True when the text is an export file that carries settings (or prefs). */
export function fileHasSettings(text: string): boolean {
  try {
    const data: unknown = JSON.parse(text);
    return typeof data === 'object' && data !== null && ('settings' in data || 'prefs' in data);
  } catch {
    return false;
  }
}

/** The same file without its settings, for "import the history only". */
function withoutSettings(text: string): string {
  try {
    const data: unknown = JSON.parse(text);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return text;
    const { settings: _settings, prefs: _prefs, ...rest } = data as Record<string, unknown>;
    return JSON.stringify(rest);
  } catch {
    return text;
  }
}

/** Dry run: what an import of this text would do. Nothing is written. */
export async function previewImport(text: string): Promise<ImportReport> {
  return (await call({ type: 'preview_import', data: text }, 'import_report')).report;
}

/** Merge the file into the history. Settings in the file are applied only when `applySettings` is true. */
export async function runImport(
  text: string,
  applySettings = true,
  addedHere?: Readonly<Record<string, unknown>>,
  updatesHere?: unknown,
): Promise<ImportReport> {
  const data = applySettings
    ? withUpdatePrefs(withAddedCharacters(text, addedHere), updatesHere)
    : withoutSettings(text);
  return (await call({ type: 'import', data }, 'import_report')).report;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The file with the characters added on this device kept in its preferences. Applying the
 * settings of a file replaces the preferences as a whole, and the added characters live there:
 * they are the user's own content, not a look, so they stay. The file's characters join them; on
 * the same id the file's version wins. Each one is checked again when the preferences load.
 */
export function withAddedCharacters(text: string, addedHere: Readonly<Record<string, unknown>> | undefined): string {
  if (!addedHere || Object.keys(addedHere).length === 0) return text;
  try {
    const data: unknown = JSON.parse(text);
    if (!isRecord(data) || !isRecord(data.prefs)) return text;
    const incoming = isRecord(data.prefs.importedCharacters) ? data.prefs.importedCharacters : {};
    const merged: Record<string, unknown> = {};
    for (const source of [addedHere, incoming]) {
      for (const id of Object.keys(source)) if (id !== '__proto__') merged[id] = source[id];
    }
    return JSON.stringify({ ...data, prefs: { ...data.prefs, importedCharacters: merged } });
  } catch {
    return text;
  }
}

/**
 * The file with this device's update preferences in place of its own. Whether this computer asks
 * GitHub for updates is this computer's choice: a file made elsewhere never turns the check back
 * on (or off), nor brings a skipped version or a last-check time with it.
 */
export function withUpdatePrefs(text: string, updatesHere: unknown): string {
  if (updatesHere === undefined) return text;
  try {
    const data: unknown = JSON.parse(text);
    if (!isRecord(data) || !isRecord(data.prefs)) return text;
    return JSON.stringify({ ...data, prefs: { ...data.prefs, updates: updatesHere } });
  } catch {
    return text;
  }
}
