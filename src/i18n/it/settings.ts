import type { AmbientId, ImportReport, LofiTrackId, MotionChoice, ThemeChoice } from '@/types';

const sessions = (n: number) => (n === 1 ? '1 sessione' : `${n} sessioni`);
/** Milliseconds as Italian seconds with one decimal: 1200 → "1,2". */
const secondsText = (ms: number) =>
  new Intl.NumberFormat('it', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(ms / 1000);

export const settings = {
  title: 'Impostazioni',
  intro: 'Ogni modifica viene salvata e applicata subito.',
  saveFailed: 'Non sono riuscito a salvare la modifica. Riprova.',
  minutes: 'minuti',
  decrease: (label: string) => `Diminuisci: ${label}`,
  increase: (label: string) => `Aumenta: ${label}`,

  timer: {
    title: 'Timer',
    presets: 'Preset',
    presetDurations: (focus: number, short: number, long: number) => `${focus} / ${short} / ${long}`,
    presetDescription: (focus: number, short: number, long: number) =>
      `${focus} minuti di focus, ${short} di pausa breve, ${long} di pausa lunga`,
    custom: 'Personalizzato',
    customHint: 'Stai usando durate tue: scegli un preset per tornare a valori pronti.',
    focus: 'Focus',
    shortBreak: 'Pausa breve',
    longBreak: 'Pausa lunga',
    cycles: 'Pomodori prima della pausa lunga',
    autoBreaks: 'Avvia le pause in automatico',
    autoFocus: 'Avvia il focus in automatico',
    runningNote: 'C’è una sessione in corso: le nuove durate valgono dalla prossima sessione.',
  },

  goal: {
    title: 'Obiettivo',
    ask: 'Chiedimi l’obiettivo ogni giorno',
    askHint: 'Alla prima apertura della giornata ti chiedo quanti pomodori vuoi chiudere.',
    defaultGoal: 'Obiettivo proposto',
    defaultGoalHint: 'Il numero di pomodori già inserito quando te lo chiedo.',
  },

  sound: {
    title: 'Suoni',
    enabled: 'Suoni attivi',
    master: 'Volume generale',
    bell: 'Suono all’inizio del focus',
    meow: 'Suono a fine sessione',
    tick: 'Tick dei secondi',
    try: 'Prova',
    tryLabel: (name: string) => `Prova: ${name}`,
    ambientTitle: 'Suoni d’ambiente',
    ambientNote: 'L’ambiente suona solo durante il focus. Porta un cursore a zero per spegnerlo.',
    ambient: { rain: 'Pioggia', cafe: 'Caffè', lofi: 'Lofi' } satisfies Record<AmbientId, string>,
    lofiTrack: 'Brano lofi',
    lofiRandom: 'A caso',
    lofiTrackHint: 'Con «A caso» ogni focus ha un brano diverso.',
    lofiTracks: {
      sofa: 'Sul divano',
      purr: 'Fusa notturne',
      window: 'Gatto alla finestra',
      blanket: 'Coperta di lana',
      whiskers: 'Baffi al sole',
      nap: 'Pisolino',
    } satisfies Record<LofiTrackId, string>,
    preview: 'Ascolta',
    previewLabel: (name: string) => `Ascolta un’anteprima: ${name}`,
    volumeValue: (percent: number) => (percent === 0 ? 'Spento' : `${percent}%`),

    /** Which sound plays at the start of a focus and at the end of a break (docs/custom-sounds-plan.md, §12). */
    events: {
      title: 'Quale suono',
      note: 'Alla fine del focus suona sempre un miagolio a caso, scelto fra quelli qui sotto.',
      start: 'Inizio del focus',
      breakEnd: 'Fine della pausa',
      bell: 'Campana',
      meow: 'Un miagolio a caso',
      none: 'Nessun suono',
      asAlways: (name: string) => `${name} (come sempre)`,
      bundledGroup: 'Inclusi nell’app',
      ownGroup: 'I tuoi suoni',
      ownMissing: (name: string) => `${name} (file mancante)`,
      ownGone: 'Suono non trovato',
      ownUnknown: 'Un suono tuo',
      fallbackStart: 'Il suono scelto non c’è più: suona la campana.',
      fallbackBreakEnd: 'Il suono scelto non c’è più: suona un miagolio a caso.',
      off: (label: string) => `Ora non suona: «${label}» è spento.`,
    },

    /** The user's own meows (docs/custom-sounds-plan.md). */
    custom: {
      title: 'I tuoi miagolii',
      listLabel: 'I tuoi miagolii',
      empty: 'Non hai ancora aggiunto suoni. Puoi usare file mp3, wav, ogg o m4a fino a 5 secondi.',
      add: 'Aggiungi suono…',
      adding: 'Aggiungo…',
      /** Name of a sound whose file name leaves nothing usable. */
      fallbackName: 'Suono',
      duration: (ms: number) => `${secondsText(ms)} s`,
      listen: 'Ascolta',
      listenLabel: (name: string) => `Ascolta: ${name}`,
      remove: 'Elimina',
      removeLabel: (name: string) => `Elimina: ${name}`,
      removeTitle: (name: string) => `Eliminare «${name}»?`,
      removeMessage: 'Non si può annullare.',
      missing: 'File mancante',
      tooLarge: (file: string) => `«${file}» pesa più di 10 MB: non è un miagolio.`,
      undecodable: (file: string) => `«${file}» non è un audio che questo dispositivo sa leggere.`,
      tooShort: (file: string) => `«${file}» è troppo corto o silenzioso.`,
      tooLong: (file: string, ms: number) => `«${file}» dura ${secondsText(ms)} s anche senza i silenzi: il massimo è 5 secondi.`,
      /** Over a minute before any trimming: refused without looking for the sound in it. */
      tooLongFile: (file: string) => `«${file}» dura più di un minuto: scegli un file con al massimo 5 secondi di suono.`,
      limit: 'Hai già 20 suoni: eliminane uno per aggiungerne altri.',
      duplicate: (name: string) => `Questo suono c’è già: «${name}».`,
      noSpace: 'Non c’è spazio per salvare il suono.',
      added: (name: string) => `Aggiunto «${name}».`,
      removed: (name: string) => `Eliminato «${name}».`,
      /** Not in the plan's table: the storage refused for another reason. */
      saveFailed: (file: string) => `Non sono riuscito a salvare «${file}». Riprova.`,
      removeFailed: 'Non sono riuscito a eliminare il suono. Riprova.',
      unavailable: 'Qui non posso conservare suoni tuoi: il browser non lo permette.',
      /** The app could not read its list (an I/O error): the add button stays. */
      loadFailed: 'Non riesco a leggere i tuoi suoni.',
      retry: 'Riprova',
      playFailed: (name: string) => `Non riesco a riprodurre «${name}».`,

      // --- Phase 2 ---------------------------------------------------------------------------
      sourceLabel: 'Quali usare',
      sourceAll: 'Inclusi e miei',
      sourceMine: 'Solo i miei',
      /** Under the choice while "Solo i miei" cannot be picked. */
      sourceMineHint: 'Per usare solo i tuoi, accendi almeno un suono tuo.',
      bundledTitle: (n: number) => `Miagolii inclusi (${n})`,
      bundledListLabel: 'Miagolii inclusi',
      bundledName: (n: number) => `Miagolio ${n}`,
      keepOne: 'Tieni acceso almeno un miagolio.',
      switchFailed: 'Non sono riuscito a cambiare il suono. Riprova.',
      rename: 'Rinomina',
      renameLabel: (name: string) => `Rinomina: ${name}`,
      renameField: (name: string) => `Nuovo nome per «${name}»`,
      renameSave: 'Salva',
      renameCancel: 'Annulla',
      renamed: (name: string) => `Rinominato in «${name}».`,
      nameEmpty: 'Scrivi un nome.',
      renameFailed: 'Non sono riuscito a rinominare il suono. Riprova.',
      volume: 'Volume',
      volumeLabel: (name: string) => `Volume: ${name}`,
      volumeValue: (percent: number) => `${percent}%`,
      dropHint: 'Rilascia qui i file audio',
      dropNote: 'Oppure trascina qui i file.',
      trimTitle: (name: string) => `Taglia «${name}»`,
      trimMessage: (ms: number) =>
        `Il suono dura ${secondsText(ms)} s: verranno usati 5 secondi. Sposta la selezione per scegliere quali.`,
      trimSlider: 'Inizio della selezione',
      trimRange: (from: number, to: number) => `da ${secondsText(from)} s a ${secondsText(to)} s`,
      trimKeys: 'Frecce: un decimo di secondo. Pagina su e giù: un secondo. Inizio e Fine: agli estremi.',
      trimShown: (from: number, to: number) => `Selezione: da ${secondsText(from)} s a ${secondsText(to)} s`,
      trimListen: 'Ascolta la selezione',
      trimConfirm: 'Taglia e aggiungi',
      trimCancel: 'Annulla',
      packTitle: 'Pacchetto di suoni',
      packNote: 'Per portare i tuoi suoni su un altro dispositivo: il backup dello storico non li contiene.',
      packAuthor: 'Autore (facoltativo)',
      packAuthorHint: 'Il nome da citare se condividi il pacchetto.',
      packLicense: 'Le registrazioni sono mie: le condivido con licenza CC BY 4.0',
      packLicenseHint: 'Chiunque potrà usarle e modificarle, citando l’autore. Spunta solo se i suoni li hai registrati tu.',
      packAuthorNeeded: 'Per condividere con licenza CC BY 4.0, scrivi il nome dell’autore.',
      /** What an imported pack says about itself; the texts are the file's own and never trusted. */
      packCredits: (author: string | null, license: string | null) => {
        const name = license === 'CC-BY-4.0' ? 'CC BY 4.0' : license;
        if (author && name) return `Suoni di «${author}», licenza ${name}.`;
        if (author) return `Suoni di «${author}».`;
        if (name) return `Licenza: ${name}.`;
        return '';
      },
      packCommunity: 'Pacchetti da importare, e dove proporre il tuo:',
      packCommunityLink: 'Miagolii della comunità',
      opensExternally: '(si apre fuori dall’app)',
      packExport: 'Esporta i miei suoni',
      packImport: 'Importa suoni…',
      packExported: (n: number) => (n === 1 ? 'Esportato 1 suono.' : `Esportati ${n} suoni.`),
      packExportFailed: 'Non sono riuscito a esportare i suoni. Riprova.',
      packImportFailed: 'Non sono riuscito a leggere il pacchetto. Riprova.',
      packTooLarge: (file: string) => `«${file}» pesa più di 6,5 MB: non è un pacchetto di suoni.`,
      packNotPack: (file: string) => `«${file}» non è un pacchetto di suoni.`,
      packNewer: (file: string) => `«${file}» viene da una versione più nuova dell’app: aggiornala per importarlo.`,
      packTooMany: (file: string) => `«${file}» ha più di 20 suoni: non è un pacchetto valido.`,
      packEmpty: (file: string) => `«${file}» non contiene suoni.`,
      /** "N aggiunti, M già presenti, K scartati", then what stayed out and why. */
      packReport: (r: { added: number; present: number; discarded: number; leftOut: number; failed: 'space' | 'io' | null }) => {
        const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
        let text = `Importazione finita: ${n(r.added, 'aggiunto', 'aggiunti')}, ${n(r.present, 'già presente', 'già presenti')}, ${n(r.discarded, 'scartato', 'scartati')}.`;
        if (r.leftOut > 0) {
          const out = n(r.leftOut, 'rimasto fuori', 'rimasti fuori');
          text += r.failed === 'space' ? ` ${out}: non c’è più spazio.`
            : r.failed === 'io' ? ` ${out}: non sono riuscito a ${r.leftOut === 1 ? 'salvarlo' : 'salvarli'}.`
            : ` ${out}: hai già 20 suoni.`;
        }
        return text;
      },
    },
  },

  notifications: {
    title: 'Notifiche',
    enabled: 'Avvisami quando finisce una sessione',
    hint: 'Una notifica di sistema alla fine di ogni focus e di ogni pausa.',
    denied:
      'Le notifiche sono bloccate per questa app. Per attivarle, consenti le notifiche nelle impostazioni del browser o del sistema, poi riprova qui.',
    unsupported: 'Questo dispositivo non supporta le notifiche.',
    needsPermission: 'Le notifiche sono attive, ma qui manca ancora il permesso di mostrarle: senza, non arriveranno.',
    allow: 'Consenti le notifiche',
  },

  appearance: {
    title: 'Aspetto',
    theme: 'Tema',
    themes: { system: 'Sistema', light: 'Chiaro', dark: 'Scuro' } satisfies Record<ThemeChoice, string>,
    motion: 'Animazioni',
    motions: { system: 'Sistema', reduced: 'Ridotte', full: 'Complete' } satisfies Record<MotionChoice, string>,
    shortcuts: 'Scorciatoie da tastiera',
    shortcutsHint: 'Spazio, R, S e M comandano il timer dalla pagina Timer; «?» mostra l’elenco.',
  },

  mini: {
    title: 'Mini finestra',
    onTop: 'Sempre in primo piano',
    onTopHint: 'La mini finestra resta sopra le altre finestre.',
    allDesktops: 'Su tutte le scrivanie',
    /** macOS, where together with `onTop` it also covers apps in full screen. */
    allDesktopsMac: 'Su tutte le scrivanie e, con «Sempre in primo piano», sopra le app a schermo intero',
    allDesktopsMacHint: 'Mentre la mini finestra è aperta, l’icona dell’app non compare nel Dock.',
  },

  data: {
    title: 'Dati e privacy',
    privacy:
      'Nessun account e nessun tracciamento. Lo storico e le impostazioni restano su questo dispositivo, finché non decidi tu di esportarli.',
    /** Added in the desktop app, where the update check exists. */
    privacyUpdates:
      'L’unica richiesta di rete dell’app è il controllo degli aggiornamenti (vedi Aggiornamenti): va solo a GitHub e non invia dati tuoi.',
    export: 'Esporta storico',
    includeSettings: 'Includi impostazioni',
    exported: 'Storico esportato.',
    exportFailed: 'Non sono riuscito a esportare lo storico.',
    import: 'Importa storico',
    readFailed: 'Non sono riuscito a leggere il file.',
    fileTooLarge: 'Il file è troppo grande (più di 50 MB).',
    clear: 'Cancella tutto lo storico',
    clearTitle: 'Cancellare tutto lo storico?',
    clearMessage:
      'Tutte le sessioni e gli obiettivi verranno eliminati da questo dispositivo. L’operazione non si può annullare. Le impostazioni restano.',
    clearConfirm: 'Cancella tutto',
    cleared: 'Storico cancellato.',
    clearFailed: 'Non sono riuscito a cancellare lo storico.',
  },

  importDialog: {
    title: 'Importa storico',
    reading: 'Controllo il file…',
    nothingWritten: 'Non è stato ancora scritto nulla: questa è un’anteprima.',
    sessions: (r: ImportReport) =>
      `${sessions(r.sessions_total)} nel file: ${r.sessions_added} nuove, ${r.sessions_updated} aggiornate, ` +
      `${r.sessions_unchanged} già presenti, ${r.sessions_duplicate} duplicate ignorate, ${r.sessions_deleted} eliminate`,
    goals: (r: ImportReport) =>
      `${r.goals_added} obiettivi nuovi, ${r.goals_updated} aggiornati, ${r.goals_unchanged} già presenti`,
    rule: 'In caso di conflitto vince la modifica più recente.',
    applySettings: 'Applica anche le impostazioni contenute nel file',
    rejectedTitle: 'Questo file non può essere importato',
    rejectedHint: 'Non è stato modificato nulla.',
    confirm: 'Importa',
    importing: 'Importo…',
    done: (r: ImportReport) =>
      `Importazione completata: ${r.sessions_added} sessioni nuove, ${r.sessions_updated} aggiornate, ` +
      `${r.sessions_deleted} eliminate · ${r.goals_added} obiettivi nuovi` +
      (r.settings_applied ? ' · impostazioni applicate' : ''),
  },
};
