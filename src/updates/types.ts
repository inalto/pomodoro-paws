// The update notice: what the controller (machine.ts) talks about, and what it needs from the
// outside world (the adapter: the host commands in the desktop app, a fake in the tests).
import type { UpdatePrefs } from '@/types';

/** Why a check, a download or an install did not work. One sentence each in i18n/it/updates.ts. */
export type UpdateErrorKind =
  | 'offline'
  | 'no_release'
  | 'no_package'
  | 'bad_signature'
  | 'disk_full'
  | 'unsupported'
  | 'not_now'
  | 'cancelled'
  | 'other';

export const UPDATE_ERROR_KINDS: readonly UpdateErrorKind[] = [
  'offline', 'no_release', 'no_package', 'bad_signature', 'disk_full', 'unsupported', 'not_now', 'cancelled', 'other',
];

export class UpdateFailure extends Error {
  readonly kind: UpdateErrorKind;

  constructor(kind: UpdateErrorKind, detail = '') {
    super(detail || kind);
    this.name = 'UpdateFailure';
    this.kind = kind;
  }
}

/** The kind of any error: an UpdateFailure says it, anything else is `other`. */
export function failureKind(error: unknown): UpdateErrorKind {
  return error instanceof UpdateFailure ? error.kind : 'other';
}

/** A newer version, as the host found it. */
export interface UpdateInfo {
  version: string;
  currentVersion: string;
  /** Release notes: plain text, shown as text (never as markup). */
  notes: string | null;
  /** RFC 3339, or null. */
  date: string | null;
  /** False where this install cannot replace itself: the notice links to the download page. */
  canInstall: boolean;
}

export interface DownloadProgress {
  downloaded: number;
  /** Null when the server did not say how big the package is. */
  total: number | null;
}

/** What the controller asks of the host. Every method rejects with an UpdateFailure. */
export interface UpdateAdapter {
  /** The newer version, or null when this is the newest one. */
  check(): Promise<UpdateInfo | null>;
  /** Downloads and verifies the package of the last check. */
  download(onProgress: (progress: DownloadProgress) => void): Promise<void>;
  /** Stops the download, or forgets the downloaded package. */
  cancel(): Promise<void>;
  /** Installs the downloaded package and restarts the app: in practice it never resolves. */
  install(): Promise<void>;
  /** A system notification about the update of the last check. */
  notify(): Promise<void>;
}

/**
 * - `idle`: nothing to show (never checked, up to date, check turned off).
 * - `checking`: asking GitHub.
 * - `available`: a newer version can be installed from the app.
 * - `unsupported`: a newer version exists, but this install cannot replace itself.
 * - `downloading`: the package is coming (cancellable).
 * - `ready`: downloaded and verified; the install starts at once when nothing is running.
 * - `deferred`: downloaded and verified; waits for the timer to be idle and the main window
 *   to be on screen (cancellable).
 * - `installing`: the installer runs; the app restarts.
 * - `error`: something the user asked for did not work (background checks fail silently).
 */
export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'unsupported'
  | 'downloading'
  | 'ready'
  | 'deferred'
  | 'installing'
  | 'error';

export interface UpdateState {
  phase: UpdatePhase;
  /** The newer version found by the last check that found one. */
  info: UpdateInfo | null;
  progress: DownloadProgress | null;
  /** Set in `error`. */
  error: UpdateErrorKind | null;
  /** The last check was the user's ("Controlla ora") and found nothing newer. */
  upToDate: boolean;
  /** "Più tardi": the banner stays away until a check finds another version. */
  dismissed: boolean;
  /** The user chose to update at the end of the session. */
  deferRequested: boolean;
}

/** What the controller needs from the rest of the app. */
export interface UpdateEnv {
  adapter: UpdateAdapter;
  /** The version that runs. */
  currentVersion: string;
  /** The stored preferences, or null while they are not loaded yet (then nothing happens). */
  prefs(): UpdatePrefs | null;
  savePrefs(patch: Partial<UpdatePrefs>): Promise<void>;
  /** A focus or a break is running or paused. */
  sessionActive(): boolean;
  /** The main window is on screen (not only the mini window). */
  mainVisible(): boolean;
  /** The user turned system notifications on. */
  notificationsEnabled(): boolean;
  now?: () => number;
}
