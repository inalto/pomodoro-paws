// The update notice (desktop app): the banner on the Timer page and Impostazioni → Aggiornamenti.
import type { UpdateErrorKind } from '@/updates/types';

export const updates = {
  // --- Banner (Timer page) ---
  region: 'Aggiornamento disponibile',
  available: (app: string, version: string) => `È disponibile ${app} ${version}`,
  notes: 'Novità',
  notesTitle: (version: string) => `Novità della versione ${version}`,
  noNotes: 'Questa versione non ha note di rilascio.',
  updateNow: 'Aggiorna ora',
  later: 'Più tardi',
  skip: 'Salta questa versione',
  cancel: 'Annulla',
  retry: 'Riprova',
  downloadPage: 'Scarica dal sito',
  opensExternally: '(si apre nel browser)',

  // --- Progress ---
  downloading: 'Scarico l’aggiornamento…',
  downloadingPercent: (percent: number) => `Scarico l’aggiornamento: ${percent}%`,
  downloadingSize: (mb: string) => `Scarico l’aggiornamento: ${mb} MB`,
  progressLabel: 'Avanzamento del download',
  ready: 'Aggiornamento scaricato e verificato. Lo installo…',
  deferred: 'Aggiornamento scaricato e verificato: lo installo alla fine della sessione, quando il timer è fermo.',
  deferredHidden: 'Aggiornamento pronto: lo installo quando riapri la finestra principale.',
  installing: 'Installo l’aggiornamento. L’app si riavvierà da sola.',
  unsupported: 'Questa installazione non può aggiornarsi da sola: scarica la nuova versione dal sito.',

  // --- "Aggiorna ora" during a session ---
  deferTitle: 'Aggiornare alla fine della sessione?',
  deferMessage:
    'C’è una sessione in corso e non verrà interrotta. Scarico l’aggiornamento adesso e lo installo quando il timer è fermo; l’app si riavvierà.',
  deferConfirm: 'Sì, alla fine della sessione',
  deferCancel: 'Non ora',

  // --- Errors (only for what the user asked; the background check fails in silence) ---
  errors: {
    offline: 'Non riesco a raggiungere GitHub. Controlla la connessione e riprova.',
    no_release: 'Non ho trovato una versione pubblicata. Riprova più tardi.',
    no_package: 'Il pacchetto di aggiornamento per questo sistema non è disponibile.',
    bad_signature:
      'Il pacchetto scaricato non ha una firma valida: non l’ho installato. Scarica la nuova versione dal sito.',
    disk_full: 'Non c’è abbastanza spazio sul disco per l’aggiornamento.',
    unsupported: 'Questa installazione non può aggiornarsi da sola.',
    not_now: 'L’aggiornamento aspetta che la finestra principale sia aperta.',
    cancelled: 'Aggiornamento annullato.',
    other: 'L’aggiornamento non è riuscito.',
  } satisfies Record<UpdateErrorKind, string>,

  // --- Impostazioni → Aggiornamenti ---
  title: 'Aggiornamenti',
  check: 'Controlla aggiornamenti',
  checkHint:
    'All’avvio e poi una volta al giorno l’app chiede a GitHub se esiste una versione più recente. È l’unica richiesta di rete dell’app e non invia dati tuoi.',
  checkOff: 'Il controllo è spento: l’app non fa nessuna richiesta di rete.',
  installed: (version: string) => `Versione installata: ${version}`,
  lastCheck: (when: string) => `Ultimo controllo: ${when}`,
  neverChecked: 'Nessun controllo ancora.',
  checkNow: 'Controlla ora',
  checking: 'Controllo…',
  upToDate: 'Hai già la versione più recente.',
  skipped: (version: string) => `Hai scelto di saltare la versione ${version}.`,
  availableShort: (version: string) => `È disponibile la versione ${version}.`,
};
