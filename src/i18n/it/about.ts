export const about = {
  title: 'Info',
  version: (v: string) => `Versione ${v}`,
  what: [
    'Un timer per lavorare e studiare a sessioni di concentrazione alternate a pause, in compagnia di un personaggio che lavora quando lavori tu e si rilassa quando ti fermi.',
    'Tiene lo storico delle tue giornate, il tempo dedicato a ogni attività e l’obiettivo del giorno, senza chiederti di iscriverti a nulla.',
  ],

  principlesTitle: 'Come è pensata',
  principles: [
    'Una cosa alla volta: il timer al centro, tutto il resto a un tocco di distanza.',
    'Calma, non pressione: niente punti, livelli o classifiche.',
    'Comandi grandi, leggibili e usabili anche solo con la tastiera.',
    'Animazioni discrete, che si riducono se il tuo sistema lo chiede.',
  ],

  privacyTitle: 'Privacy',
  privacy: [
    'Nessun account, nessuna pubblicità, nessun tracciamento.',
    // Web and phones. The web version loads more of its own files from its site (pages, drawings),
    // so the promise is about data: nothing of the user ever leaves the device.
    'I dati restano su questo dispositivo: l’app non li invia a nessun server.',
    'Puoi esportare lo storico o cancellarlo del tutto dalle Impostazioni.',
  ],
  /** The app for computers: the same, except for the update check, which it discloses. */
  privacyDesktop: [
    'Nessun account, nessuna pubblicità, nessun tracciamento.',
    'I dati restano su questo dispositivo. L’unica richiesta di rete è il controllo degli aggiornamenti: all’avvio e poi una volta al giorno l’app chiede a GitHub se esiste una versione più recente, senza inviare dati tuoi. Puoi spegnerlo in Impostazioni → Aggiornamenti.',
    'Puoi esportare lo storico o cancellarlo del tutto dalle Impostazioni.',
  ],

  shortcutsTitle: 'Scorciatoie da tastiera',
  shortcutKey: 'Tasto',
  shortcutAction: 'Azione',
  shortcuts: [
    { key: 'Spazio', action: 'Avvia, metti in pausa o riprendi il timer' },
    { key: 'R', action: 'Azzera la sessione (chiede conferma se è in corso o in pausa)' },
    { key: 'S', action: 'Salta alla fase successiva' },
    /** Listed only where a mini window can be opened. */
    { key: 'M', action: 'Apri la mini finestra', mini: true },
    { key: '?', action: 'Mostra le scorciatoie' },
  ],

  creditsTitle: 'Crediti',
  credits:
    'Tutti i personaggi inclusi, le illustrazioni e i suoni sono originali, creati per questo progetto: i miagolii sono registrazioni fornite dall’autore, gli altri suoni sono sintetizzati. Licenza MIT. Il nome e il logo dell’app sono riservati come marchio dell’autore.',
  author: (name: string) => `Ideato e realizzato da ${name}.`,
  charactersTitle: 'Personaggi',
  importedCharactersTitle: 'Personaggi aggiunti da te',
  importedCharactersIntro: 'Vengono dai file che hai scelto: autore e licenza sono quelli scritti nel file.',
  characterCredit: (name: string, author: string, license: string) => `${name} — ${author}, licenza ${license}`,

  licensesTitle: 'Software open source',
  licensesIntro: 'Questa app è costruita con librerie open source. Grazie a chi le mantiene.',
  libraries: [
    { name: 'Tauri', license: 'MIT / Apache-2.0' },
    { name: 'Vue', license: 'MIT' },
    { name: 'Vite', license: 'MIT' },
    { name: 'rusqlite', license: 'MIT' },
    { name: 'SQLite', license: 'dominio pubblico' },
    { name: 'wasm-bindgen', license: 'MIT / Apache-2.0' },
    { name: 'Nunito (carattere tipografico, incluso nell’app)', license: 'SIL Open Font License 1.1' },
  ],

  sourceTitle: 'Codice sorgente',
  sourceIntro: 'Il codice è pubblico, con licenza MIT.',
  sourceLink: 'Apri il repository del progetto',
  opensExternally: '(si apre nel browser)',
};
