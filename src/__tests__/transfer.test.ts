import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportFile, ImportReport } from '@/types';

const flags = vi.hoisted(() => ({ tauri: false }));
const callMock = vi.hoisted(() => vi.fn());
const dialog = vi.hoisted(() => ({ save: vi.fn(), open: vi.fn() }));
const invokeMock = vi.hoisted(() => vi.fn());

vi.mock('@/config', async (original) => ({
  ...(await original<typeof import('@/config')>()),
  get IS_TAURI() {
    return flags.tauri;
  },
}));
vi.mock('@/stores/app', () => ({ call: callMock }));
vi.mock('@tauri-apps/plugin-dialog', () => dialog);
vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));

import {
  exportFileName, exportHistory, fileHasSettings, MAX_IMPORT_BYTES, pickImportFile, previewImport, runImport,
  withAddedCharacters, withUpdatePrefs,
} from '@/transfer';

const file: ExportFile = {
  format: 'pomodoro-paws', version: 1, exported_at_ms: 1, device_id: 'dev', sessions: [], goals: [],
};

const report: ImportReport = {
  dry_run: true, sessions_total: 2, sessions_added: 1, sessions_updated: 0, sessions_unchanged: 1,
  sessions_duplicate: 0, sessions_deleted: 0, goals_added: 0, goals_updated: 0, goals_unchanged: 0,
  settings_applied: false, errors: [],
};

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

beforeEach(() => {
  flags.tauri = false;
  callMock.mockReset();
  dialog.save.mockReset();
  dialog.open.mockReset();
  invokeMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('exportFileName', () => {
  it('uses the local date', () => {
    expect(exportFileName(new Date(2026, 11, 9, 23, 59))).toBe('pomodoro-paws-2026-12-09.json');
    expect(exportFileName(new Date(2027, 0, 3))).toBe('pomodoro-paws-2027-01-03.json');
  });
});

describe('exportHistory in the browser', () => {
  it('downloads a Blob with pretty JSON and the dated filename', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(new Date(2026, 11, 9, 10, 0));
    callMock.mockResolvedValue({ type: 'export', file });

    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:test';
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    let downloaded = '';
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloaded = this.download;
    });

    await expect(exportHistory(true)).resolves.toBe(true);

    expect(callMock).toHaveBeenCalledWith({ type: 'export', include_settings: true }, 'export');
    expect(click).toHaveBeenCalledTimes(1);
    expect(downloaded).toBe('pomodoro-paws-2026-12-09.json');
    expect(blobs).toHaveLength(1);
    expect(blobs[0].type).toBe('application/json');
    expect(await readBlob(blobs[0])).toBe(JSON.stringify(file, null, 2));
    expect(document.querySelector('a')).toBeNull();

    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
  });
});

describe('exportHistory in Tauri', () => {
  it('asks where to save, then lets the host write the file', async () => {
    flags.tauri = true;
    dialog.save.mockResolvedValue('C:/out/file.json');
    await expect(exportHistory(false)).resolves.toBe(true);
    expect(dialog.save).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: exportFileName(),
        filters: [{ name: 'JSON', extensions: ['json'] }],
      }),
    );
    expect(invokeMock).toHaveBeenCalledWith('export_to_file', { path: 'C:/out/file.json', includeSettings: false });
  });

  it('does nothing when the save dialog is cancelled', async () => {
    flags.tauri = true;
    dialog.save.mockResolvedValue(null);
    await expect(exportHistory(true)).resolves.toBe(false);
    expect(invokeMock).not.toHaveBeenCalled();
  });
});

describe('pickImportFile', () => {
  function interceptInput(): Promise<HTMLInputElement> {
    return new Promise((resolve) => {
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
        resolve(this);
      });
    });
  }
  function choose(input: HTMLInputElement, chosen: { size: number; text: () => Promise<string> }) {
    Object.defineProperty(input, 'files', { value: [chosen], configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  it('reads the chosen file as text in the browser', async () => {
    const seen = interceptInput();
    const result = pickImportFile();
    const input = await seen;
    expect(input.type).toBe('file');
    expect(input.accept).toBe('application/json,.json');
    choose(input, { size: 12, text: async () => '{"a":1}' });
    await expect(result).resolves.toBe('{"a":1}');
    expect(document.querySelector('input[type=file]')).toBeNull();
  });

  it('rejects files over 50 MB without reading them', async () => {
    const seen = interceptInput();
    const result = pickImportFile();
    const text = vi.fn(async () => '');
    choose(await seen, { size: MAX_IMPORT_BYTES + 1, text });
    await expect(result).rejects.toThrow(/50 MB/);
    expect(text).not.toHaveBeenCalled();
  });

  it('resolves null when the picker is cancelled', async () => {
    const seen = interceptInput();
    const result = pickImportFile();
    (await seen).dispatchEvent(new Event('cancel'));
    await expect(result).resolves.toBeNull();
  });

  it('uses the native dialog and the host reader in Tauri', async () => {
    flags.tauri = true;
    dialog.open.mockResolvedValue('C:/in/file.json');
    invokeMock.mockResolvedValue('{"format":"pomodoro-paws"}');
    await expect(pickImportFile()).resolves.toBe('{"format":"pomodoro-paws"}');
    expect(invokeMock).toHaveBeenCalledWith('import_read_file', { path: 'C:/in/file.json' });

    dialog.open.mockResolvedValue(null);
    await expect(pickImportFile()).resolves.toBeNull();
  });
});

describe('previewImport / runImport', () => {
  it('wraps the core requests and returns the report', async () => {
    callMock.mockResolvedValue({ type: 'import_report', report });
    await expect(previewImport('TEXT')).resolves.toEqual(report);
    expect(callMock).toHaveBeenLastCalledWith({ type: 'preview_import', data: 'TEXT' }, 'import_report');
    await expect(runImport('TEXT')).resolves.toEqual(report);
    expect(callMock).toHaveBeenLastCalledWith({ type: 'import', data: 'TEXT' }, 'import_report');
  });

  it('strips settings and prefs when they must not be applied', async () => {
    callMock.mockResolvedValue({ type: 'import_report', report });
    const text = JSON.stringify({ ...file, settings: { focus_min: 50 }, prefs: { theme: 'dark' } });
    expect(fileHasSettings(text)).toBe(true);
    expect(fileHasSettings(JSON.stringify(file))).toBe(false);
    expect(fileHasSettings('not json')).toBe(false);

    await runImport(text, false);
    const sent = JSON.parse(callMock.mock.calls[0][0].data);
    expect(sent).toEqual(file);
  });

  it('keeps the characters added on this device when the settings of the file are applied; on the same id the file wins', async () => {
    callMock.mockResolvedValue({ type: 'import_report', report });
    const here = { mine: { svg: 'A', addedAtMs: 1 }, both: { svg: 'old', addedAtMs: 2 } };
    const text = JSON.stringify({ ...file, prefs: { theme: 'dark', importedCharacters: { both: { svg: 'new', addedAtMs: 3 }, theirs: { svg: 'B', addedAtMs: 4 } } } });
    await runImport(text, true, here);
    const sent = JSON.parse(callMock.mock.calls[0][0].data);
    expect(sent.prefs.theme).toBe('dark');
    expect(sent.prefs.importedCharacters).toEqual({ mine: here.mine, both: { svg: 'new', addedAtMs: 3 }, theirs: { svg: 'B', addedAtMs: 4 } });
    expect(sent.sessions).toEqual([]);

    // A file without added characters (an older export) no longer wipes them.
    expect(JSON.parse(withAddedCharacters(JSON.stringify({ ...file, prefs: { theme: 'dark' } }), here)).prefs.importedCharacters).toEqual(here);
  });

  it('leaves the file as it is when there is nothing to keep, no prefs, or no JSON', () => {
    const text = JSON.stringify({ ...file, prefs: { theme: 'dark' } });
    expect(withAddedCharacters(text, {})).toBe(text);
    expect(withAddedCharacters(text, undefined)).toBe(text);
    expect(withAddedCharacters(JSON.stringify(file), { a: {} })).toBe(JSON.stringify(file));
    expect(withAddedCharacters('not json', { a: {} })).toBe('not json');
    // A hostile key never becomes a prototype on the way.
    const hostile = '{"format":"pomodoro-paws","prefs":{"importedCharacters":{"__proto__":{"x":1},"ok":{}}}}';
    const out = JSON.parse(withAddedCharacters(hostile, { mine: {} }));
    expect(Object.keys(out.prefs.importedCharacters)).toEqual(['mine', 'ok']);
  });
});

describe('withUpdatePrefs', () => {
  it('keeps the update choice of this device when the settings of a file are applied', async () => {
    callMock.mockReset();
    callMock.mockResolvedValue({ type: 'import_report', report });
    const mine = { check: false, lastCheckMs: null, skippedVersion: null, notifiedVersion: null };
    const text = JSON.stringify({ ...file, prefs: { theme: 'dark', updates: { check: true, skippedVersion: '9.9.9' } } });
    await runImport(text, true, undefined, mine);
    const sent = JSON.parse(callMock.mock.calls[0][0].data);
    expect(sent.prefs.theme).toBe('dark');
    expect(sent.prefs.updates).toEqual(mine);
    // A file without update preferences gets this device's.
    expect(JSON.parse(withUpdatePrefs(JSON.stringify({ ...file, prefs: {} }), mine)).prefs.updates).toEqual(mine);
  });

  it('leaves the file alone when there is nothing to keep, no prefs or no JSON', () => {
    const text = JSON.stringify({ ...file, prefs: { theme: 'dark' } });
    expect(withUpdatePrefs(text, undefined)).toBe(text);
    expect(withUpdatePrefs(JSON.stringify(file), { check: false })).toBe(JSON.stringify(file));
    expect(withUpdatePrefs('not json', { check: false })).toBe('not json');
  });
});
