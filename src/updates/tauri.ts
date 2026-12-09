// The update adapter of the desktop app: the host commands of src-tauri/src/updates.rs.
// The window never calls the updater plugin itself; the host makes every network request.
import { Channel, invoke } from '@tauri-apps/api/core';
import {
  UPDATE_ERROR_KINDS, UpdateFailure, type DownloadProgress, type UpdateAdapter, type UpdateErrorKind, type UpdateInfo,
} from './types';

/** What `update_check` returns. */
interface HostUpdateInfo {
  version: string;
  current_version: string;
  notes: string | null;
  date: string | null;
  can_install: boolean;
}

/** What `update_download` sends on its channel. */
type HostDownloadEvent =
  | { event: 'progress'; downloaded: number; total: number | null }
  | { event: 'finished' }
  | { event: 'failed'; error: unknown };

/** The Tauri functions this adapter uses. Tests inject fakes. */
export interface TauriUpdateDeps {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
  channel<T>(onMessage: (message: T) => void): unknown;
}

const defaultDeps: TauriUpdateDeps = {
  invoke: (command, args) => invoke(command, args),
  channel: <T>(onMessage: (message: T) => void) => {
    const channel = new Channel<T>();
    channel.onmessage = onMessage;
    return channel;
  },
};

/** The host's error (`{ kind, detail }`) as an UpdateFailure. */
export function toFailure(error: unknown): UpdateFailure {
  if (error instanceof UpdateFailure) return error;
  if (typeof error === 'object' && error !== null && 'kind' in error) {
    const { kind, detail } = error as { kind: unknown; detail?: unknown };
    if (typeof kind === 'string' && (UPDATE_ERROR_KINDS as readonly string[]).includes(kind)) {
      return new UpdateFailure(kind as UpdateErrorKind, typeof detail === 'string' ? detail : '');
    }
  }
  return new UpdateFailure('other', String(error));
}

function toInfo(raw: HostUpdateInfo): UpdateInfo {
  return {
    version: String(raw.version),
    currentVersion: String(raw.current_version),
    notes: typeof raw.notes === 'string' ? raw.notes : null,
    date: typeof raw.date === 'string' ? raw.date : null,
    canInstall: raw.can_install === true,
  };
}

export function createTauriUpdateAdapter(deps: TauriUpdateDeps = defaultDeps): UpdateAdapter {
  /** Rejects the download under way (when it is cancelled). */
  let abortDownload: ((failure: UpdateFailure) => void) | null = null;

  async function call(command: string, args?: Record<string, unknown>): Promise<unknown> {
    try {
      return await deps.invoke(command, args);
    } catch (error) {
      const failure = toFailure(error);
      console.warn(`[pk] ${command} failed: ${failure.kind}`, failure.message);
      throw failure;
    }
  }

  return {
    async check() {
      const raw = (await call('update_check')) as HostUpdateInfo | null;
      return raw ? toInfo(raw) : null;
    },

    download(onProgress: (progress: DownloadProgress) => void) {
      return new Promise<void>((resolve, reject) => {
        let settled = false;
        const settle = (error?: UpdateFailure) => {
          if (settled) return;
          settled = true;
          abortDownload = null;
          if (error) reject(error);
          else resolve();
        };
        abortDownload = settle;
        const channel = deps.channel<HostDownloadEvent>((message) => {
          if (message.event === 'progress') {
            if (!settled) onProgress({ downloaded: message.downloaded, total: message.total ?? null });
          } else if (message.event === 'finished') {
            settle();
          } else if (message.event === 'failed') {
            settle(toFailure(message.error));
          }
        });
        call('update_download', { onEvent: channel }).catch((failure: UpdateFailure) => settle(failure));
      });
    },

    async cancel() {
      abortDownload?.(new UpdateFailure('cancelled'));
      await call('update_cancel');
    },

    async install() {
      await call('update_install');
    },

    async notify() {
      await call('update_notify');
    },
  };
}
