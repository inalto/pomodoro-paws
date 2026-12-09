// Strings for the Storico page (heatmap + day detail).
export const history = {
  title: 'Storico',
  /** "Più intenso", not "più scuro": in the dark theme the fullest days are the lightest squares. */
  intro: 'Un quadratino per ogni giorno: più il verde è intenso, più pomodori hai chiuso.',
  heatmapLabel: 'Pomodori delle ultime 53 settimane',
  heatmapHelp:
    'Usa le frecce per spostarti tra i giorni, Home e Fine per andare al primo e all’ultimo giorno, Invio per aprire il giorno.',
  /** Monday first. */
  weekdaysShort: ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'],
  weekdaysLong: ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'],
  legendLess: 'Meno',
  legendMore: 'Di più',
  legendLabel: 'Legenda: dal colore più tenue (nessun pomodoro) al verde più intenso (8 o più)',
  cellEmpty: 'nessun pomodoro',
  cellFocus: (duration: string) => `${duration} di focus`,
  cellToday: 'oggi',
  dayNav: 'Cambia giorno',
  prevDay: 'Giorno precedente',
  nextDay: 'Giorno successivo',
  backToToday: 'Torna a oggi',
  today: 'Oggi',
  loadError: 'Non riesco a leggere lo storico. Riprova tra poco.',
  retry: 'Riprova',

  goalLabel: 'Obiettivo',
  goalDone: (done: number, goal: number) => `${done} di ${goal}`,
  goalNone: 'Nessun obiettivo',
  goalReached: 'Obiettivo raggiunto!',
  goalProgressLabel: (done: number, goal: number) => `${done} pomodori chiusi su ${goal}`,
  pomodorosLabel: 'Pomodori',
  focusLabel: 'Tempo di focus',
  goalEdit: 'Obiettivo di oggi',
  goalEditHint: 'Quanti pomodori vuoi chiudere oggi? Lascia vuoto per non avere un obiettivo.',
  goalSaved: 'Obiettivo aggiornato.',
  goalError: 'Non sono riuscito a salvare l’obiettivo.',

  byTaskTitle: 'Tempo per task',
  byTaskEmpty: 'Qui vedrai quanto tempo hai dedicato a ogni task.',
  timelineTitle: 'Sessioni del giorno',
  emptyDay: 'Ancora nessun pomodoro in questo giorno.',
  emptyToday: 'Ancora nessun pomodoro oggi. Il gatto ti aspetta al timer.',
  /** The same line with another companion as its subject: "La volpe ti aspetta al timer." */
  emptyTodayFor: (subject: string) => `Ancora nessun pomodoro oggi. ${subject} ti aspetta al timer.`,
  /** And for a character the copy has no article for (see common.companions). */
  emptyTodayOther: 'Ancora nessun pomodoro oggi. Il tuo compagno ti aspetta al timer.',

  completed: 'completata',
  interrupted: 'interrotta',
  timeRange: (start: string, end: string) => `${start}–${end}`,
  timeRangeLabel: (start: string, end: string) => `dalle ${start} alle ${end}`,
  taskFieldLabel: 'Task di questa sessione',
  taskPlaceholder: 'A cosa hai lavorato?',
  editTask: (time: string) => `Modifica il task della sessione delle ${time}`,
  deleteSession: (time: string) => `Elimina la sessione delle ${time}`,
  taskSaved: 'Task aggiornato.',
  taskError: 'Non sono riuscito a salvare il task.',
  deleteTitle: 'Eliminare questa sessione?',
  deleteMessage: (time: string) =>
    `La sessione delle ${time} sparirà dallo storico e dalle statistiche. Non si può annullare.`,
  deleted: 'Sessione eliminata.',
  deleteError: 'Non sono riuscito a eliminare la sessione.',
};
