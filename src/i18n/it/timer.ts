// Strings for the app shell and the Timer page (also the labels of the page backgrounds).

const minutes = (n: number) => (n === 1 ? '1 minuto' : `${n} minuti`);

export const timer = {
  title: 'Timer',

  /** Shown while idle and nothing has been completed today. Keep the sentence exactly as it is. */
  emptyState: 'Il gatto è pronto. Premi Start quando lo sei anche tu.',
  /** The same greeting with another companion as its subject: "La volpe è pronta. Premi Start…". */
  emptyStateFor: (subject: string, feminine: boolean) =>
    `${subject} è ${feminine ? 'pronta' : 'pronto'}. Premi Start quando lo sei anche tu.`,
  /** And for a character the copy has no article for (see common.companions). */
  emptyStateOther: 'Tutto pronto. Premi Start quando lo sei anche tu.',
  pausedHint: 'In pausa. Riprendi quando vuoi.',

  shell: {
    skipLink: 'Vai al contenuto',
    fatalHint: 'Non riesco ad avviare il timer. I tuoi dati restano su questo dispositivo.',
    retry: 'Riprova',
    dismissWarning: 'Chiudi l’avviso',
    actionFailed: 'Non sono riuscito a completare l’azione. Riprova.',
    miniFailed: 'Non riesco ad aprire la mini finestra.',
  },

  phases: {
    legend: 'Fase del timer',
    locked: 'Per cambiare fase, azzera o salta la sessione in corso.',
  },

  dial: {
    /** Accessible name of the countdown, e.g. "Tempo rimasto, Focus". */
    label: (phase: string) => `Tempo rimasto, ${phase}`,
    paused: 'In pausa',
    /** Announced near the end of a running phase (5 minutes left, then 1). */
    minutesLeft: (n: number) => (n === 1 ? 'Manca 1 minuto' : `Mancano ${n} minuti`),
    /** Announced when the phase changes. */
    phaseChanged: (phase: string, n: number) => `${phase}: ${minutes(n)}`,
  },

  cycle: {
    label: (done: number, total: number) =>
      `Ciclo: ${done === 1 ? '1 focus completato' : `${done} focus completati`} su ${total} prima della pausa lunga`,
  },

  task: {
    label: 'Cosa farai in questa sessione?',
    /** The same field during a break, where the task is for the focus that comes next. */
    labelNext: 'Cosa farai nel prossimo focus?',
    placeholder: 'Es. ripassare il capitolo 3',
    optional: 'facoltativo',
    current: 'Task di questa sessione',
    none: 'Nessun task per questa sessione',
    edit: 'Modifica il task',
    add: 'Aggiungi un task',
  },

  controls: {
    group: 'Comandi del timer',
    start: 'Start',
    pause: 'Pausa',
    resume: 'Riprendi',
    reset: 'Reset',
    skip: 'Salta',
    skipBreak: 'Salta la pausa',
    mini: 'Apri la mini finestra',
  },

  skipFocus: {
    title: 'Saltare questo focus?',
    message: 'Il pomodoro in corso non verrà contato.',
    confirm: 'Salta',
    cancel: 'Continua',
  },

  reset: {
    title: 'Azzerare la sessione?',
    message: 'Il tempo torna all’inizio e questa sessione non conta tra quelle completate.',
    confirm: 'Azzera',
    cancel: 'Continua la sessione',
  },

  goal: {
    promptTitle: 'Quanti pomodori vuoi chiudere oggi?',
    promptHint: 'Scegli un numero che ti sembra alla portata: puoi cambiarlo quando vuoi.',
    editTitle: 'Obiettivo di oggi',
    stepper: 'Pomodori di oggi',
    decrease: 'Un pomodoro in meno',
    increase: 'Un pomodoro in più',
    set: 'Imposta',
    notToday: 'Non oggi',
    cancel: 'Annulla',
    dontAsk: 'Non chiedermelo più',
    remove: 'Togli l’obiettivo',
    progress: (done: number, goal: number) => `${done} di ${goal} pomodori oggi`,
    noGoal: (done: number) => (done === 1 ? '1 pomodoro oggi' : `${done} pomodori oggi`),
    reached: 'Obiettivo raggiunto',
    setGoal: 'Imposta un obiettivo',
    change: 'Cambia obiettivo',
    reachedToast: 'Obiettivo di oggi raggiunto. Ben fatto!',
  },

  done: {
    region: 'Sessione completata',
    afterFocus: (n: number) => `Ottimo lavoro! Pausa di ${minutes(n)}?`,
    afterBreak: 'Pronto per un altro focus?',
    dismiss: 'Chiudi il messaggio',
    /** Toasts: the next phase started on its own, or the user is on another page. */
    focusAutoStarted: 'Focus completato: la pausa è iniziata.',
    breakAutoStarted: 'Pausa finita: il focus è ripartito.',
    focusElsewhere: 'Focus completato. È il momento di una pausa.',
    breakElsewhere: 'Pausa finita. Si riparte quando vuoi.',
  },

  shortcuts: {
    open: 'Scorciatoie da tastiera',
    title: 'Scorciatoie da tastiera',
    space: 'Spazio',
    toggle: 'Avvia, metti in pausa o riprendi',
    reset: 'Azzera la sessione',
    skip: 'Salta la fase in corso (chiede conferma durante un focus)',
    mini: 'Apri la mini finestra',
    help: 'Mostra questa lista',
    note: 'Spazio, R, S e M valgono nella pagina Timer, quando la tastiera non è su un campo o su un pulsante. Puoi disattivarle in Impostazioni.',
    off: 'Le scorciatoie sono disattivate. Puoi riattivarle in Impostazioni, alla voce Aspetto.',
  },

  toast: {
    region: 'Avvisi',
    dismiss: 'Chiudi l’avviso',
  },

  backgrounds: {
    paper: 'Carta',
    dots: 'Pois',
    picnic: 'Tovaglia a quadretti',
    dawn: 'Alba',
    rain: 'Finestra con pioggia',
    shelf: 'Mensola con piante',
    night: 'Cielo stellato',
    plain: 'Tinta unita',
  },
};
