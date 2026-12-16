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
    added: 'Aggiunti',
    /** Accessible name of the small button on an added character's card. */
    remove: (name: string) => `Rimuovi ${name}`,
  },

  /** Adding characters from a file, exporting them, removing the added ones. */
  transfer: {
    add: 'Aggiungi personaggio',
    export: 'Esporta personaggio',
    exportHint: (name: string) => `Salva ${name} in un file da condividere o da tenere, così com’è o con i tuoi colori e le tue forme.`,
    help: 'Puoi aggiungere personaggi disegnati da altri, o crearne uno tuo: è un file .pkc.json, oppure un disegno SVG con il suo manifest.json.',
    communityLink: 'Personaggi della comunità',
    guideLink: 'Guida per creare un personaggio',
    opensExternally: '(si apre fuori dall’app)',
    count: (n: number, max: number) => `Aggiunti: ${n} di ${max}.`,
    reading: 'Lettura del file…',

    importDialog: {
      title: 'Aggiungi personaggio',
      previewLabel: (name: string) => `Anteprima di ${name}`,
      name: 'Nome',
      kind: 'Tipo',
      kinds: { animal: 'Animale', plant: 'Pianta' } satisfies Record<'animal' | 'plant', string>,
      author: 'Autore',
      license: 'Licenza',
      id: 'Identificativo',
      confirm: 'Aggiungi',
      replace: 'Sostituisci',
      replaceQuestion: (name: string, id: string) =>
        `Sostituire? Hai già aggiunto «${name}» con lo stesso identificativo (${id}): verrà sostituito da questo. Le tue personalizzazioni restano, se valgono ancora.`,
      rejectedTitle: 'Questo personaggio non può essere aggiunto',
      rejectedHint: 'Non è stato salvato nulla. La guida spiega come deve essere fatto il file.',
      added: (name: string) => `${name} è fra i personaggi aggiunti.`,
      replaced: (name: string) => `${name} è stato aggiornato.`,
    },

    exportDialog: {
      title: (name: string) => `Esporta ${name}`,
      which: 'Che cosa esportare',
      original: 'Originale',
      originalHint: 'Il personaggio come l’ha disegnato chi l’ha creato.',
      custom: 'Con le mie personalizzazioni',
      customHint: 'I colori e le forme che hai scelto diventano quelli predefiniti.',
      name: 'Nome',
      id: 'Identificativo',
      idHint: 'Minuscole, cifre e trattini. Deve essere diverso da quello dei personaggi inclusi nell’app, così il file si può aggiungere accanto all’originale.',
      credits: (author: string, license: string) => `Autore: ${author} · Licenza: ${license}. Restano quelli originali.`,
      fileName: (name: string) => `File: ${name}`,
      confirm: 'Esporta',
      exporting: 'Esportazione…',
      done: (file: string) => `Personaggio esportato: ${file}`,
      /** Suggested name of a customised copy: neutral, so it fits "gatto" and "volpe" alike. */
      customName: (name: string) => `${name} su misura`,
      /** Suggested id of a customised copy of a bundled character. */
      customId: (id: string) => `${id}-mio`,
    },

    removeDialog: {
      title: (name: string) => `Rimuovere ${name}?`,
      message: 'Il personaggio sparisce dall’elenco e dai crediti. Puoi aggiungerlo di nuovo dal suo file.',
      confirm: 'Rimuovi',
      done: (name: string) => `${name} è stato rimosso.`,
    },

    errors: {
      readFailed: 'Non riesco a leggere il file.',
      tooLarge: (kb: number) => `Il file è troppo grande: un personaggio pesa al massimo ${kb} KB.`,
      selection: 'Scegli un file .pkc.json, oppure i due file character.svg e manifest.json insieme.',
      missingSvg: 'Manca il disegno: scegli anche il file character.svg.',
      missingManifest: 'Manca il manifest: scegli anche il file manifest.json.',
      notJson: (file: string) => `${file} non è un file JSON valido.`,
      notCharacter: (file: string) => `${file} non è un personaggio nel formato PKC (manca "pkc", "manifest" o "svg").`,
      newerVersion: (version: string) => `Il file usa una versione più recente del formato (pkc ${version}): aggiorna l’app per aggiungerlo.`,
      doctype: 'Il disegno contiene una dichiarazione DOCTYPE o ENTITY, che non è ammessa.',
      invalid: 'Il personaggio non rispetta il formato PKC:',
      reserved: (name: string) => `«${name}» è un nome riservato: usane un altro.`,
      tooLong: (field: string, max: number) => `${field} è troppo lungo (al massimo ${max} caratteri).`,
      controlChars: (field: string) => `${field} contiene caratteri di controllo o che cambiano la direzione del testo, che non sono ammessi.`,
      bundled: (id: string) => `Un personaggio incluso nell’app usa già l’identificativo «${id}»: cambia "id" nel manifest per aggiungerlo accanto.`,
      full: (max: number) => `Hai già aggiunto ${max} personaggi, il massimo. Rimuovine uno per fare posto.`,
      idRequired: 'Scrivi un identificativo.',
      idFormat: 'Usa solo minuscole, cifre e trattini, cominciando con una lettera.',
      idBundled: 'Questo identificativo è di un personaggio incluso nell’app: scegline un altro.',
      idTooLong: (max: number) => `Al massimo ${max} caratteri.`,
      nameRequired: 'Scrivi un nome.',
      exportTooLarge: (kb: number) => `Il personaggio supera i ${kb} KB del formato e non può essere esportato.`,
      exportFailed: 'Non riesco a esportare il personaggio.',
    },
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

  accent: {
    title: 'Colori d’accento',
    hint: 'Il colore di pulsanti, quadrante e segni, uno per il focus e uno per ciascuna pausa. Il colore scelto viene scurito o schiarito quanto serve perché i testi restino leggibili.',
    slots: { accent: 'Focus', accentShort: 'Pausa breve', accentLong: 'Pausa lunga' },
    reset: 'Ripristina i colori',
  },

  /** See-through backgrounds (desktop app only). */
  translucency: {
    title: 'Trasparenza',
    hint: 'Lascia intravedere il desktop dietro lo sfondo. Personaggio, tempo, testi e pulsanti restano pieni, su un fondo che li tiene leggibili. 100% è l’aspetto normale.',
    app: 'Opacità dello sfondo dell’app',
    appHint: 'Le schede con i testi restano quasi piene.',
    mini: 'Opacità del riquadro della mini finestra',
    miniHint: 'Il riquadro ha lo stesso sfondo dell’app. A 0% restano solo il personaggio e il tempo.',
    /** Readout and spoken value of a slider. */
    value: (percent: number) => (percent >= 100 ? `${percent}%, opaco` : `${percent}%`),
  },
};
