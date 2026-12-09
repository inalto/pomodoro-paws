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
    /** Accessible name of a preset swatch: the slot and the name of the colour ("Pelo: arancione"). */
    preset: (slot: string, name: string) => `${slot}: ${name}`,
    /** Two swatches of one slot that would be named alike: "crema", "crema 2". */
    nth: (name: string, n: number) => `${name} ${n}`,
    light: (name: string) => `${name} chiaro`,
    dark: (name: string) => `${name} scuro`,
    names: {
      black: 'nero',
      white: 'bianco',
      grey: 'grigio',
      red: 'rosso',
      pink: 'rosa',
      orange: 'arancione',
      brown: 'marrone',
      beige: 'beige',
      cream: 'crema',
      yellow: 'giallo',
      lime: 'verde lime',
      green: 'verde',
      aqua: 'verde acqua',
      turquoise: 'turchese',
      sky: 'azzurro',
      blue: 'blu',
      violet: 'viola',
      lilac: 'lilla',
      fuchsia: 'fucsia',
    },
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
