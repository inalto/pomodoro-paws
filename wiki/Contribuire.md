[English](Contributing) · **Italiano**

# Contribuire

Grazie per la voglia di dare una mano. Questa pagina dice dove vanno le cose e cosa viene
controllato. Segnalazioni e pull request si possono scrivere in italiano o in inglese.

## Segnalare un problema o proporre qualcosa

Apri una segnalazione su <https://github.com/inalto/pomodoro-paws/issues>. Ci sono due moduli,
**Bug report** e **Feature request**; le segnalazioni vuote sono disattivate. Per un errore aiuta
dire cosa hai fatto, cosa ti aspettavi e cosa è successo, dove usi l'app (Windows, macOS, Linux,
Android, iOS o il browser) e la versione, che trovi nella pagina **Info**. Per favore non incollare
dati personali: l'app salva tutto sul tuo dispositivo e non c'è niente da condividere.

Una richiesta deve stare nelle regole del progetto: l'app non ha account, non traccia e non usa la
rete mentre gira, salvo il controllo degli aggiornamenti dell'app per computer (una richiesta a
GitHub, senza dati dell'utente, disattivabile), e le proposte devono rispettarlo.

## Cambiare il codice

Il repository è <https://github.com/inalto/pomodoro-paws>. Per compilarlo e provarlo vedi
[Installazione e build](Installazione-e-build).

Come è organizzato:

| Cartella | Cosa contiene |
| --- | --- |
| `crates/pk-core` | Le regole, in Rust puro senza I/O: timer, storico, statistiche, import ed export. |
| `crates/pk-wasm` | Lo stesso core compilato in WebAssembly per il browser. |
| `src-tauri` | L'app nativa: SQLite, finestre, notifiche, file. |
| `src` | L'interfaccia: Vue 3, TypeScript, Vite. |
| `src/characters` | Il motore e il validatore dei personaggi, e i personaggi inclusi. |
| `e2e` | I test Playwright. |

Tutte le regole dell'app stanno una volta sola, in `pk-core`, dietro un unico punto d'ingresso.
L'app nativa lo esegue sopra SQLite e il browser esegue lo stesso codice come WebAssembly sopra
`localStorage`; l'interfaccia parla con entrambi attraverso una sola interfaccia `Backend`. Quindi
un cambio di regola va in `pk-core`, non nell'interfaccia.

### Cosa viene controllato in una pull request

Il modulo chiede di confermare che:

- `cargo test --workspace` e `cargo clippy --workspace --all-targets -- -D warnings` passano;
- `npm run build`, `npx vitest run` e `npx playwright test` passano;
- i testi nuovi o cambiati dell'interfaccia sono in italiano e stanno in `src/i18n`;
- per le modifiche all'interfaccia sono stati controllati tastiera, focus visibile, contrasto e
  movimento ridotto;
- non ci sono nuove richieste di rete a runtime (il controllo degli aggiornamenti dell'app per
  computer è l'unica) né risorse da una CDN.

Il workflow **CI** gira a ogni push su `main` e a ogni pull request: `cargo fmt --all -- --check`,
Clippy e i test Rust in un lavoro, la build web, i test unitari e quelli end-to-end in un altro.
Esegui `cargo fmt --all` prima di fare il push.

I messaggi di commit nella cronologia seguono la forma `tipo(ambito): riassunto`, con tipi come
`feat`, `fix`, `docs`, `style`, `test`, `ci` e `chore`, in inglese.

## Personaggi

I personaggi nuovi non vanno nel repository dell'app: vanno in quello della comunità,
<https://github.com/inalto/pomodoro-paws-characters>. La sua pagina per chi contribuisce (in
inglese e in italiano) spiega tutto. In breve:

- un personaggio per pull request, in una cartella `characters/<id>/` con esattamente due file,
  `character.svg` e `manifest.json`;
- deve essere opera originale tua, non copiare nessuno, adatto al lavoro e alla scuola, e
  pubblicato con licenza **CC BY 4.0** con il tuo nome come `"author"`;
- il controllo dell'archivio passa e i file generati sono inclusi nella pull request;
- è gradevole a 220 px e ancora leggibile a 64 px;
- una persona lo rivede prima della pubblicazione.

Per proporre soltanto un personaggio che disegni qualcun altro, apri una richiesta di personaggio in
quell'archivio. Per imparare a disegnarne uno leggi [Creare personaggi](Creare-personaggi).

## Migliorare questa wiki

La wiki è Markdown, tenuta nella cartella `wiki/` del repository e copiata a mano nella wiki di
GitHub; il suo `README.md` spiega come. Le pagine esistono in italiano e in inglese e le due versioni
devono dire la stessa cosa. Controlla quello che scrivi con l'app o con il codice.

## Licenza

Il codice è MIT. I personaggi dell'archivio della comunità sono CC BY 4.0, con l'autore indicato nel
manifest.
