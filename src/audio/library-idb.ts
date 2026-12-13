// The browser's sound library: IndexedDB, database `pk-sounds`, store `sounds`, one record per
// sound with its WAV and its metadata together (they are born and die together). Not
// localStorage: it holds text only and its few megabytes belong to the history.
//
// The logic (checks, deduplication, the limit, errors) works on a small `RecordStore`; the
// IndexedDB one is at the bottom. Tests use the in-memory one.
import {
  checkNewSound, checkPatch, SOUND_ID_RE, SoundLibraryError, type AddResult, type CustomSound, type SoundLibrary,
  type SoundPatch,
} from './library';
import { MAX_SOUNDS, soundId } from './process';

export interface SoundRecord extends CustomSound {
  wav: ArrayBuffer;
}

export type InsertOutcome =
  | { status: 'added' }
  | { status: 'duplicate'; existing: CustomSound }
  | { status: 'limit' };

/** Storage of whole records. `insert` checks the duplicate and the limit in the same transaction. */
export interface RecordStore {
  all(): Promise<CustomSound[]>;
  wav(id: string): Promise<ArrayBuffer | null>;
  insert(record: SoundRecord, max: number): Promise<InsertOutcome>;
  /** Changes the metadata of one record in one transaction; null when there is no such record. */
  patch(id: string, patch: SoundPatch): Promise<CustomSound | null>;
  delete(id: string): Promise<void>;
}

export interface IdbLibraryOptions {
  now?: () => number;
  /** Asked once, after the first sound is added, so the browser is less likely to evict the data. */
  persist?: () => Promise<unknown>;
}

const meta = ({ id, name, durationMs, gain, addedAt, enabled }: CustomSound): CustomSound =>
  ({ id, name, durationMs, gain, addedAt, enabled });

export function createRecordLibrary(store: RecordStore, options: IdbLibraryOptions = {}): SoundLibrary {
  const now = options.now ?? Date.now;
  const persist = options.persist ?? defaultPersist;
  let askedToPersist = false;

  return {
    async list() {
      const all = await store.all();
      return all.map(meta).sort((a, b) => a.addedAt - b.addedAt || a.id.localeCompare(b.id));
    },

    async read(id) {
      if (!SOUND_ID_RE.test(id)) return null;
      return store.wav(id);
    },

    async add(wav, input): Promise<AddResult> {
      const durationMs = checkNewSound(wav, input);
      const id = await soundId(wav);
      const sound: CustomSound = { id, name: input.name, durationMs, gain: input.gain, addedAt: now(), enabled: true };
      const outcome = await store.insert({ ...sound, wav: wav.slice(0) }, MAX_SOUNDS);
      if (outcome.status === 'limit') throw new SoundLibraryError('limit');
      if (outcome.status === 'duplicate') return { sound: meta(outcome.existing), duplicate: true };
      if (!askedToPersist) {
        askedToPersist = true;
        persist().catch(() => { /* only a wish */ });
      }
      return { sound, duplicate: false };
    },

    async update(id, patch) {
      const clean = checkPatch(patch);
      if (!SOUND_ID_RE.test(id)) throw new SoundLibraryError('invalid', 'bad id');
      const updated = await store.patch(id, clean);
      if (!updated) throw new SoundLibraryError('invalid', 'unknown id');
      return meta(updated);
    },

    async remove(id) {
      if (!SOUND_ID_RE.test(id)) return;
      await store.delete(id);
    },
  };
}

/** Only the fields a patch may change. */
const patched = (record: SoundRecord, patch: SoundPatch): SoundRecord => ({
  ...record,
  ...(patch.name !== undefined ? { name: patch.name } : {}),
  ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
  ...(patch.gain !== undefined ? { gain: patch.gain } : {}),
});

function defaultPersist(): Promise<unknown> {
  const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
  return storage?.persist ? storage.persist() : Promise.resolve(false);
}

/** A record store in memory, with the same rules (tests). */
export function memoryRecordStore(): RecordStore & { records: Map<string, SoundRecord>; failNext?: SoundLibraryError } {
  const records = new Map<string, SoundRecord>();
  const store = {
    records,
    failNext: undefined as SoundLibraryError | undefined,
    async all() {
      return [...records.values()].map(meta);
    },
    async wav(id: string) {
      return records.get(id)?.wav.slice(0) ?? null;
    },
    async insert(record: SoundRecord, max: number): Promise<InsertOutcome> {
      if (store.failNext) {
        const error = store.failNext;
        store.failNext = undefined;
        throw error;
      }
      const existing = records.get(record.id);
      if (existing) return { status: 'duplicate', existing: meta(existing) };
      if (records.size >= max) return { status: 'limit' };
      records.set(record.id, record);
      return { status: 'added' };
    },
    async patch(id: string, patch: SoundPatch) {
      if (store.failNext) {
        const error = store.failNext;
        store.failNext = undefined;
        throw error;
      }
      const record = records.get(id);
      if (!record) return null;
      const next = patched(record, patch);
      records.set(id, next);
      return meta(next);
    },
    async delete(id: string) {
      records.delete(id);
    },
  };
  return store;
}

// --- IndexedDB ---------------------------------------------------------------------------

export const DB_NAME = 'pk-sounds';
export const STORE = 'sounds';

/** A failed request or transaction → the library's error. A full disk is QuotaExceededError. */
export function storageError(error: unknown): SoundLibraryError {
  if (error instanceof SoundLibraryError) return error;
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'QuotaExceededError') return new SoundLibraryError('space');
  return new SoundLibraryError('io', String((error as { message?: unknown } | null)?.message ?? error));
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(storageError(req.error));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(storageError(tx.error));
    tx.onabort = () => reject(storageError(tx.error));
  });
}

export function idbRecordStore(factory: IDBFactory | undefined = globalThis.indexedDB): RecordStore {
  let db: Promise<IDBDatabase> | null = null;

  function open(): Promise<IDBDatabase> {
    if (!factory) return Promise.reject(new SoundLibraryError('unavailable'));
    db ??= new Promise<IDBDatabase>((resolve, reject) => {
      let req: IDBOpenDBRequest;
      try {
        req = factory.open(DB_NAME, 1);
      } catch (error) {
        reject(new SoundLibraryError('unavailable', String(error)));
        return;
      }
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => {
        const opened = req.result;
        // Another tab upgrading later must not be blocked by this one.
        opened.onversionchange = () => {
          opened.close();
          db = null;
        };
        resolve(opened);
      };
      req.onerror = () => reject(new SoundLibraryError('unavailable', String(req.error?.message ?? '')));
      req.onblocked = () => reject(new SoundLibraryError('unavailable', 'blocked'));
    }).catch((error: unknown) => {
      db = null;
      throw error;
    });
    return db;
  }

  return {
    async all() {
      const tx = (await open()).transaction(STORE, 'readonly');
      const records = await request(tx.objectStore(STORE).getAll() as IDBRequest<SoundRecord[]>);
      return records.filter((r) => r && SOUND_ID_RE.test(r.id) && r.wav instanceof ArrayBuffer).map(meta);
    },

    async wav(id) {
      const tx = (await open()).transaction(STORE, 'readonly');
      const record = await request(tx.objectStore(STORE).get(id) as IDBRequest<SoundRecord | undefined>);
      return record?.wav instanceof ArrayBuffer ? record.wav : null;
    },

    async insert(record, max) {
      const tx = (await open()).transaction(STORE, 'readwrite');
      const finished = done(tx);
      const store = tx.objectStore(STORE);
      let outcome: InsertOutcome = { status: 'added' };
      try {
        const existing = await request(store.get(record.id) as IDBRequest<SoundRecord | undefined>);
        if (existing) {
          outcome = { status: 'duplicate', existing: meta(existing) };
        } else if ((await request(store.count())) >= max) {
          outcome = { status: 'limit' };
        } else {
          store.add(record);
        }
      } catch (error) {
        try { tx.abort(); } catch { /* already over */ }
        await finished.catch(() => undefined);
        throw storageError(error);
      }
      await finished;
      return outcome;
    },

    async patch(id, patch) {
      const tx = (await open()).transaction(STORE, 'readwrite');
      const finished = done(tx);
      const store = tx.objectStore(STORE);
      let result: CustomSound | null = null;
      try {
        const record = await request(store.get(id) as IDBRequest<SoundRecord | undefined>);
        if (record && record.wav instanceof ArrayBuffer) {
          const next = patched(record, patch);
          store.put(next);
          result = meta(next);
        }
      } catch (error) {
        try { tx.abort(); } catch { /* already over */ }
        await finished.catch(() => undefined);
        throw storageError(error);
      }
      await finished;
      return result;
    },

    async delete(id) {
      const tx = (await open()).transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      await done(tx);
    },
  };
}

export function createIdbLibrary(options: IdbLibraryOptions = {}): SoundLibrary {
  return createRecordLibrary(idbRecordStore(), options);
}
