// Strings for system notifications and for the storage warning raised by the backend layer.
// Used by `useNotifications` and by the app store; not part of the `t` object in src/i18n/index.ts.
import type { Phase } from '@/types';

export const notifications = {
  /** Title, by the phase that just ended. */
  title: {
    focus: 'Focus completato',
    short_break: 'Pausa breve finita',
    long_break: 'Pausa lunga finita',
  } satisfies Record<Phase, string>,

  /** Body when the next phase waits for the user, by the phase that comes next. */
  next: {
    focus: 'Quando vuoi, si riparte con il focus.',
    short_break: 'Ti sei meritato una pausa breve.',
    long_break: 'Ti sei meritato una pausa lunga.',
  } satisfies Record<Phase, string>,

  /** Body when the next phase has already started on its own. */
  nextStarted: {
    focus: 'Il focus è ripartito.',
    short_break: 'La pausa breve è iniziata.',
    long_break: 'La pausa lunga è iniziata.',
  } satisfies Record<Phase, string>,

  /** Appended to the body of a finished focus session that had a task. */
  task: (task: string) => `Task: ${task}`,

  /** The browser refused to store data (private mode, storage full or blocked). */
  storageUnavailable:
    'Il browser non permette di salvare i dati: il timer funziona, ma storico e impostazioni andranno persi alla chiusura della pagina.',
  /** The saved data could not be read and the app started from scratch. */
  stateCorrupt:
    'I dati salvati non erano leggibili: si riparte da zero. Una copia è stata conservata nel browser.',
  /** The saved data was damaged: what could be read is back, the rest was left out. */
  stateRecovered:
    'Una parte dei dati salvati non era leggibile: ho recuperato tutto il resto. Una copia dei dati originali è stata conservata nel browser.',

  /** The sentence for each warning of the backend layer. */
  warning: (kind: 'storage_unavailable' | 'state_corrupt' | 'state_recovered'): string => {
    if (kind === 'state_corrupt') return notifications.stateCorrupt;
    return kind === 'state_recovered' ? notifications.stateRecovered : notifications.storageUnavailable;
  },
};
