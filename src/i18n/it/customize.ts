import type { CharacterState } from '@/types';

export const customize = {
  title: 'Personalizza',
  intro: 'Scegli il tuo compagno di lavoro e lo sfondo. Ogni modifica viene salvata subito.',

  preview: {
    title: 'Anteprima',
    characterLabel: (name: string) => `Anteprima di ${name}`,
    states: 'Cosa sta facendo',
    state: { idle: 'In attesa', focus: 'Al lavoro', break: 'In pausa', done: 'Festeggia' } satisfies Record<
      CharacterState,
      string
    >,
  },

  character: {
    title: 'Personaggio',
    animals: 'Animali',
    plants: 'Piante',
  },

  colors: {
    title: 'Colori',
    preset: (slot: string, hex: string) => `${slot}: ${hex}`,
    free: 'Colore libero',
    freeLabel: (slot: string) => `${slot}: scegli un colore libero`,
  },

  variants: {
    title: 'Forme',
  },

  noOptions: 'Questo personaggio non ha opzioni da cambiare.',
  reset: 'Ripristina predefiniti',
  resetDone: (name: string) => `${name} è tornato come nuovo.`,
  surprise: 'Sorprendimi',

  background: {
    title: 'Sfondo',
    choose: 'Scegli lo sfondo',
    tint: 'Tinta dello sfondo',
    resetTint: 'Ripristina tinta',
  },
};
