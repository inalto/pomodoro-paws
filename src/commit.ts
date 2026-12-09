// Settings and preferences are saved as they change, with no Save button and nobody waiting for the
// answer. These wrappers are for those fire-and-forget saves: the store already puts the old value
// back when the core refuses, and here the failure is said out loud, once per burst (a slider
// dragged while storage is full would otherwise produce a toast per step).
import { t } from '@/i18n';
import { savePrefs, saveSettings } from '@/stores/app';
import { toast } from '@/toast';
import type { Prefs, Settings } from '@/types';

/** Failures closer together than this are one burst: one message. */
export const SAVE_FAILED_BURST_MS = 4000;

let lastToldAt: number | null = null;

function failed(what: string, error: unknown): false {
  console.error(`[pk] ${what} not saved`, error);
  const now = Date.now();
  if (lastToldAt === null || Math.abs(now - lastToldAt) >= SAVE_FAILED_BURST_MS) {
    lastToldAt = now;
    toast(t.settings.saveFailed, 'error');
  }
  return false;
}

/** Save settings without waiting. Never rejects: resolves to false (after telling the user) on failure. */
export function commitSettings(patch: Partial<Settings>): Promise<boolean> {
  return saveSettings(patch).then(() => true, (error: unknown) => failed('settings', error));
}

/** Save preferences without waiting. Never rejects: resolves to false (after telling the user) on failure. */
export function commitPrefs(patch: Partial<Prefs>): Promise<boolean> {
  return savePrefs(patch).then(() => true, (error: unknown) => failed('prefs', error));
}

/** Tests only. */
export function __resetCommitForTests(): void {
  lastToldAt = null;
}
