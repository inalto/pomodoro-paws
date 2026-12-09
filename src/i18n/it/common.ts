import type { Phase } from '@/types';

export const common = {
  phase: { focus: 'Focus', short_break: 'Pausa breve', long_break: 'Pausa lunga' } satisfies Record<Phase, string>,
  nav: {
    label: 'Navigazione principale',
    timer: 'Timer',
    history: 'Storico',
    stats: 'Statistiche',
    customize: 'Personalizza',
    settings: 'Impostazioni',
    about: 'Info',
  },
  confirm: 'Conferma',
  cancel: 'Annulla',
  close: 'Chiudi',
  save: 'Salva',
  delete: 'Elimina',
  loading: 'Caricamento…',
  noTask: 'Senza task',
  pomodoro: (n: number) => (n === 1 ? '1 pomodoro' : `${n} pomodori`),
  errorTitle: 'Qualcosa è andato storto',
};
