# src-tauri — l'host Tauri 2

Questa cartella è l'app nativa: dà al core (`crates/pk-core`) ciò che da solo non può
avere — un database, un orologio, le finestre, i file e le notifiche di sistema. Le regole
dell'app non stanno qui.

| File | Cosa fa |
| --- | --- |
| `src/lib.rs` | Avvio: plugin, apertura del database, thread di servizio. `run()` è anche il punto d'ingresso mobile. |
| `src/sqlite_store.rs` | `SqliteStore`: il trait `Store` del core su SQLite (tabelle `sessions`, `goals`, `kv`). |
| `src/host.rs` | `Host`: l'`Engine` condiviso da tutte le finestre, il comando `pk_call`, il risveglio a fine fase, le notifiche. |
| `src/windows.rs` | Finestra principale e mini finestra (solo desktop): `mini_show`, `mini_hide`, posizione ricordata, chiusura. |
| `src/files.rs` | `export_to_file`, `import_read_file`. |
| `src/messages.rs` | I testi (italiano) che l'host può mostrare: notifiche ed errori dei comandi. |
| `capabilities/` | Cosa può chiamare ogni finestra. |
| `app-icon.svg`, `icons/` | Icona originale e le dimensioni generate. |

## Comandi ed eventi

| Comando | Argomenti | Risposta |
| --- | --- | --- |
| `pk_call` | `envelope` = `{ request, tz_offset_min }` | l'`Outcome` del core. Non fallisce mai: gli errori sono `{ type: "error" }`. |
| `mini_show` / `mini_hide` | — | errore (stringa) su mobile |
| `export_to_file` | `path`, `includeSettings` | — |
| `import_read_file` | `path` | il testo del file (massimo 50 MB, UTF-8) |

Ogni evento del core è emesso a **tutte** le finestre come evento Tauri `pk://event`, uno
per volta, nell'ordine in cui il core li ha prodotti. Vale anche per le chiamate fatte
dall'host stesso (il tick a fine fase) e per quelle di `export_to_file`.

## Fine fase puntuale

Dopo ogni chiamata l'host legge `engine.next_wake_ms()` e un thread (`pk-wake`) dorme fino a
quell'ora; poi manda `Tick` con l'ultimo fuso orario ricevuto da una finestra. Così la fase
si chiude in orario anche con la webview nascosta o rallentata. Il thread rilegge l'orologio
almeno ogni 5 secondi: se il computer era in sospensione se ne accorge subito dopo il
risveglio, e la sessione viene comunque registrata con l'ora in cui doveva finire.
Il primo risveglio viene programmato dalla prima chiamata dell'interfaccia (che porta il
fuso orario), non all'avvio.

Se `settings.notifications` è attivo, a ogni `phase_completed` parte una notifica di sistema
con titolo `productName`. Su Windows, finché l'app non è installata (build di sviluppo), la
notifica compare a nome di PowerShell: è un limite del sistema, non dell'app.

## Dati

Il database è `pomodoro-kitty.sqlite3` nella cartella dati dell'app
(`%APPDATA%\com.inalto.pomodorokitty`, `~/.local/share/com.inalto.pomodorokitty`,
`~/Library/Application Support/com.inalto.pomodorokitty`). Su desktop la variabile
`POMODORO_KITTY_DATA_DIR` sceglie un'altra cartella (installazioni portatili, prove).

- Versione dello schema in `PRAGMA user_version`; le migrazioni sono l'elenco `MIGRATIONS`
  (se ne aggiunge una, non si modifica una già pubblicata).
- Un database scritto da una versione più recente, o illeggibile, **non viene toccato**:
  l'app mostra un messaggio ed esce.
- Modalità WAL; l'import è una sola transazione.
- Oltre alle chiavi del core, `kv` contiene `mini_pos` (posizione della mini finestra).

## Finestre

Sono descritte in `tauri.conf.json`. `mini` ha `create: false`: viene costruita alla prima
`mini_show` e poi solo nascosta. Regole:

- una sola delle due è visibile; `mini_show` nasconde `main`, `mini_hide` la riporta in primo piano;
- la posizione della mini è salvata (in pixel fisici) quando smette di muoversi, e riusata solo
  se il suo centro cade ancora su un monitor collegato; altrimenti va nell'angolo in basso a
  destra dello schermo della finestra principale;
- chiudere `main` chiude l'app; chiudere la mini (Alt+F4) riporta `main`. Non resta mai un
  processo senza finestre.

**Trasparenza su macOS.** `macOSPrivateApi` **non è impostato**: da Tauri 2.12.1 è un'opzione
senza effetto, perché lo sfondo trasparente è sempre disponibile. Resta vero che su macOS la
trasparenza usa un'API privata di WebKit, che Apple non accetta sul Mac App Store: per quella
distribuzione la mini finestra andrebbe resa opaca (`"transparent": false`).

**Limiti di piattaforma.** Su Linux con Wayland il compositor può ignorare "sempre in primo
piano" e la posizione scelta dall'app. Su macOS una finestra normale non compare sopra le
app a schermo intero.

## Sicurezza

- **Permessi.** `build.rs` dichiara i cinque comandi dell'app, così ognuno diventa un
  permesso (`allow-pk-call`, …) e le finestre ricevono solo quelli elencati in
  `capabilities/`: `main` ha il core, la mini finestra, i file, le finestre di dialogo
  apri/salva e il permesso delle notifiche; `mini` ha il core, il trascinamento e
  `mini_hide`. Il plugin `fs` è registrato solo per la sua API Rust (aprire i percorsi
  restituiti dai selettori, `content://` di Android inclusi): nessuna finestra può chiamarne i comandi.
- **CSP.** Solo origini locali: `default-src 'self'`, nessun host remoto.
  `style-src 'unsafe-inline'` serve agli attributi `style` dei personaggi SVG e dei
  componenti; perché abbia effetto, `dangerousDisableAssetCspModification: ["style-src"]`
  impedisce a Tauri di aggiungere un nonce a quella direttiva (con un nonce i browser
  ignorano `'unsafe-inline'`). `'wasm-unsafe-eval'` qui non serve (il core è nativo); è lasciato perché innocuo.
  `connect-src ipc: http://ipc.localhost` è il canale dei comandi Tauri.

## Icone

L'icona è `app-icon.svg` (originale). Per rigenerare tutte le dimensioni:

```sh
npx tauri icon src-tauri/app-icon.svg --ios-color "#fbf3e6"
```

## Verifica

```sh
cargo test -p pomodoro-kitty
cargo clippy -p pomodoro-kitty --all-targets -- -D warnings
cargo build -p pomodoro-kitty
```

`SqliteStore` passa la stessa suite di contratto di `MemoryStore`
(`pk_core::store::contract_tests::run`, feature `test-util`).

Build mobile: vedi [`docs/mobile.md`](../docs/mobile.md).
