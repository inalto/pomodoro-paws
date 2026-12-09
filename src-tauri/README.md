# src-tauri — l'host Tauri 2

Questa cartella è l'app nativa: dà al core (`crates/pk-core`) ciò che da solo non può
avere — un database, un orologio, le finestre, i file e le notifiche di sistema. Le regole
dell'app non stanno qui.

| File | Cosa fa |
| --- | --- |
| `src/lib.rs` | Avvio: plugin, finestra principale, apertura del database, thread di servizio. `run()` è anche il punto d'ingresso mobile. |
| `src/instance.rs` | Una sola copia dell'app per cartella dati (desktop): il blocco sulla cartella. |
| `src/sqlite_store.rs` | `SqliteStore`: il trait `Store` del core su SQLite (tabelle `sessions`, `goals`, `kv`). |
| `src/host.rs` | `Host`: l'`Engine` condiviso da tutte le finestre, il comando `pk_call`, il risveglio a fine fase, le notifiche (subito su desktop, programmate nel sistema su mobile). |
| `src/windows.rs` | Finestra principale (titolo con il conto alla rovescia, ritorno in primo piano al secondo avvio) e mini finestra (solo desktop): `mini_show`, `mini_hide`, posizione ricordata, chiusura. |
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

Il `message` di un errore di `pk_call` è sempre una frase per l'utente, presa da
`crates/pk-core/src/messages.rs` o da `src/messages.rs`. Il dettaglio tecnico (le parole del
database o del parser: `Engine::last_error_detail()`) non entra mai nella risposta: l'host lo
scrive su standard error, con il prefisso `[pk]` e il tipo della richiesta, mai il suo
contenuto. Una busta che non è una richiesta del core riceve solo "Richiesta non valida".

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

Su Android e iOS l'app in background viene sospesa, thread compreso: lì la notifica non
parte alla chiusura della fase ma viene **programmata nel sistema** per `ends_at_ms` appena
la fase inizia, e ritirata se la fase viene messa in pausa, azzerata o saltata. L'host
calcola questo avviso (`PhaseEndAlert`) dopo ogni chiamata, su tutte le piattaforme, e mette
in coda le variazioni (`AlertChange`) insieme agli eventi; solo le build mobile le passano al
plugin delle notifiche. Dettagli e limiti in [`docs/mobile.md`](../docs/mobile.md).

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
- `all_sessions` (export, import) legge tutte le righe, senza limiti sull'ora d'inizio: una
  sessione con un'ora assurda, arrivata da un file modificato a mano, non resta fuori.
- Oltre alle chiavi del core, `kv` contiene `mini_pos` (posizione della mini finestra).
- **Cancellare lo storico cancella i byte.** La connessione usa `PRAGMA secure_delete = ON`
  (le righe eliminate sono sovrascritte con zeri) e `clear_history`, dopo aver eliminato
  sessioni e obiettivi, esegue `VACUUM` e `PRAGMA wal_checkpoint(TRUNCATE)`: il file viene
  riscritto senza pagine libere e il log WAL azzerato, così i testi dei task non restano
  leggibili né nel file `.sqlite3` né nel `-wal`, nemmeno quelli lasciati da versioni
  precedenti. Se questa pulizia fallisce (un altro programma tiene aperto il file) lo
  storico risulta comunque cancellato e la pulizia viene ritentata alla cancellazione successiva.

### Una sola copia dell'app

Ogni processo tiene il timer in memoria: due processi sullo stesso database farebbero
correre due timer che si sovrascrivono. Su desktop lo impediscono due cose.

- Il plugin `single-instance`, registrato per primo: un secondo avvio si ferma prima di
  creare finestre o aprire il database e la copia già in esecuzione porta in primo piano la
  sua finestra (la mini, se è quella visibile; altrimenti la principale, anche se era
  ridotta a icona). Il plugin riconosce le copie dall'identificatore dell'app, quindi **non**
  viene registrato quando `POMODORO_KITTY_DATA_DIR` sceglie un'altra cartella: una copia
  portatile o di prova deve poter girare accanto a quella installata.
- Il blocco sulla cartella dati (`src/instance.rs`), sempre: un blocco esclusivo sul file
  `pomodoro-kitty.lock`, tenuto finché il processo vive e rilasciato dal sistema quando
  termina, in qualunque modo. Se la cartella è già di un altro processo (due copie portatili
  sulla stessa cartella, un'altra sessione dello stesso utente) l'app lo dice ed esce senza
  aprire il database.

## Finestre

Sono descritte in `tauri.conf.json`, tutte e due con `create: false`: le costruisce
`src/windows.rs`. `main` all'avvio (`open_main`), perché il file di configurazione non può
dire che il suo titolo segue quello della pagina; `mini` alla prima `mini_show`, e poi viene
solo nascosta. Regole:

- `main` non si apre mai più grande dello schermo: `preventOverflow` riduce l'altezza
  iniziale all'area di lavoro del monitor (su un portatile 1080p al 150 % o 1366×768 i 760
  pixel configurati non ci stanno). Il margine di 64 pixel fisici compensa la barra del
  titolo, che Tauri misura come se lo schermo fosse al 100 %;
- il titolo di `main` è quello della pagina (`document.title`): con una sessione in corso
  barra delle applicazioni e Alt+Tab mostrano "24:59 · Focus — <nome>". Un titolo che non
  finisce con il nome del prodotto (pagina in caricamento) viene ignorato;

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
  apri/salva, il permesso delle notifiche e l'apertura di **un solo indirizzo** nel browser
  del sistema; `mini` ha il core, il trascinamento e `mini_hide`.
- **Link esterni.** Una webview non ha schede: un link `target="_blank"` da solo non fa
  nulla. Il plugin `opener` inietta nella pagina uno script che passa il clic al browser
  del sistema, ma solo per gli indirizzi consentiti: `opener:allow-open-url` in
  `capabilities/main.json` elenca esattamente l'indirizzo del repository (lo stesso di
  `REPO_URL` in `src/config.ts`; un test li confronta). Qualsiasi altro indirizzo è rifiutato.
- **File.** Il plugin `fs` è registrato solo per la sua API Rust (aprire i percorsi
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
