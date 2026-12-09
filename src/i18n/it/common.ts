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

  /**
   * The grammar of each companion, by character id: the article that goes in front of its name
   * (written with what separates it from the noun: a space, or nothing after an apostrophe) and
   * its gender. The name itself comes from the character's manifest: "Il " + "gatto",
   * "La " + "volpe", "L’" + "orso". A character that is not listed is not named in the copy.
   */
  companions: {
    cat: { article: 'Il ', feminine: false },
    dog: { article: 'Il ', feminine: false },
    bunny: { article: 'Il ', feminine: false },
    fox: { article: 'La ', feminine: true },
    bear: { article: 'L’', feminine: false },
    penguin: { article: 'Il ', feminine: false },
    cactus: { article: 'Il ', feminine: false },
    sprout: { article: 'Il ', feminine: false },
    sunflower: { article: 'Il ', feminine: false },
    tomato: { article: 'Il ', feminine: false },
  } as Record<string, { article: string; feminine: boolean } | undefined>,
};
