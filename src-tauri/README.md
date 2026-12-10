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
| `src/files.rs` | `export_to_file`, `import_read_file`, `export_character_to_file`. |
| `src/updates.rs` | Solo desktop: avviso e installazione degli aggiornamenti (`update_check`, `update_download`, `update_cancel`, `update_install`, `update_notify`). L'unica richiesta di rete dell'app. |
| `src/messages.rs` | I testi (italiano) che l'host può mostrare: notifiche ed errori dei comandi. |
| `capabilities/` | Cosa può chiamare ogni finestra. |
| `icons/` | Le icone generate dal logo in [`design/`](../design/README.md). |

## Comandi ed eventi

| Comando | Argomenti | Risposta |
| --- | --- | --- |
| `pk_call` | `envelope` = `{ request, tz_offset_min }` | l'`Outcome` del core. Non fallisce mai: gli errori sono `{ type: "error" }`. |
| `mini_show` / `mini_hide` | — | errore (stringa) su mobile |
| `export_to_file` | `path`, `includeSettings` | — |
| `import_read_file` | `path` | il testo del file (massimo 50 MB, UTF-8) |
| `export_character_to_file` | `path`, `contents` | — (scrive solo un JSON `{ pkc: 1, manifest, svg }` di al massimo 80 KB, nel percorso scelto con la finestra di salvataggio; un percorso normale deve finire in `.json`) |
| `update_check` | — | `null`, oppure `{ version, current_version, notes, date, can_install }`. Solo desktop. |
| `update_download` | `onEvent` (canale) | subito; sul canale `progress { downloaded, total }`, poi `finished` o `failed { error }` |
| `update_cancel` | — | ferma il download o dimentica il pacchetto scaricato |
| `update_install` | — | installa e riavvia; rifiuta (`not_now`) se la finestra principale è nascosta |
| `update_notify` | — | notifica di sistema per la versione trovata, solo se le notifiche sono attive |

Gli errori dei comandi `update_*` sono `{ kind, detail }`: `kind` è uno tra `offline`,
`no_release`, `no_package`, `bad_signature`, `disk_full`, `unsupported`, `not_now`, `other` e
l'interfaccia ha una frase per ciascuno (`src/i18n/it/updates.ts`); `detail` serve solo al log.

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

Il database è `pomodoro-paws.sqlite3` nella cartella dati dell'app
(`%APPDATA%\com.inalto.pomodoropaws`, `~/.local/share/com.inalto.pomodoropaws`,
`~/Library/Application Support/com.inalto.pomodoropaws`). Su desktop la variabile
`POMODORO_PAWS_DATA_DIR` sceglie un'altra cartella (installazioni portatili, prove).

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
  viene registrato quando `POMODORO_PAWS_DATA_DIR` sceglie un'altra cartella: una copia
  portatile o di prova deve poter girare accanto a quella installata.
- Il blocco sulla cartella dati (`src/instance.rs`), sempre: un blocco esclusivo sul file
  `pomodoro-paws.lock`, tenuto finché il processo vive e rilasciato dal sistema quando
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

**Sfondi trasparenti** (*Personalizza → Sfondo → Trasparenza*, `src/translucency.ts`).

- *Mini finestra*: è già trasparente su tutti i desktop; il cursore sfuma solo il riquadro
  attorno al personaggio (100 % = com'è sempre stata, 0 % = solo personaggio e tempo). Tempo e
  fase restano su una piastrina opaca almeno al 92 %. Riquadro e piastrina sono livelli dipinti
  col colore della superficie e sfumati con `opacity` (un numero), non con `color-mix()`: la mini
  finestra gira nel WebKit di sistema su macOS e Linux, e dove è più vecchio di `color-mix()`
  (Safari 16.2) uno sfondo scritto così sparirebbe del tutto, piastrina compresa, lasciando il
  tempo direttamente sul desktop.
- *Finestra principale*: solo su **Windows** `open_main` la costruisce trasparente
  (`main_window_config`; la finestra di tao usa `DwmEnableBlurBehindWindow` con una regione vuota)
  e **nascosta**; appena costruita (la webview nasce durante `build()`) dà alla webview uno sfondo
  opaco nel colore della pagina (`--bg` del tema di sistema) e solo allora la mostra. Così al
  100 % il desktop non si vede mai, nemmeno prima che la pagina si disegni (misurato su questo PC,
  build di debug: la finestra compare circa 0,15 s prima del primo disegno, con lo sfondo opaco;
  prima compariva circa 0,5 s prima, con lo sfondo predefinito di WebView2). La pagina rende
  trasparente lo sfondo della webview solo mentre l'opacità è sotto il 100 %, e lo rimette opaco
  al ritorno al 100 % (permesso `core:webview:allow-set-webview-background-color`, solo `main`, solo Windows:
  `capabilities/translucency.json`). Sotto il 100 % sfuma solo lo sfondo della pagina; schede,
  navigazione, pulsanti e le piastrine dei titoli restano opachi almeno al 92 %, che tiene ogni
  testo AA sopra un desktop nero e sopra uno bianco (quindi sopra qualsiasi cosa: ogni pixel sta
  fra i due). Su macOS e Linux la finestra principale resta opaca e il cursore non compare: non è
  stato provato lì (cornice, ombra e trascinamento con una finestra decorata trasparente; su
  Linux serve un compositor), e su macOS renderebbe trasparente con l'API privata anche la
  finestra principale, con lo stesso limite per il Mac App Store.
- Nessun effetto di sistema (acrilico, mica, vibrancy): costano su ogni versione di Windows in
  modo diverso e non servono alla leggibilità, che è garantita dalle superfici al 92 %.

**Limiti di piattaforma.** Su Linux con Wayland il compositor può ignorare "sempre in primo
piano" e la posizione scelta dall'app. Su macOS una finestra normale non compare sopra le
app a schermo intero.

## Aggiornamenti (solo desktop)

Il plugin `updater` è registrato solo su desktop (`cfg(desktop)`) e solo per la sua API Rust:
nessuna finestra riceve i suoi permessi (`updater:*`) né quelli del plugin `process`, che non
serve (il riavvio è `AppHandle::restart`, e su Windows l'installer riavvia l'app da solo).
La finestra principale chiama i cinque comandi `update_*` (permessi in
`capabilities/updates.json`, solo `main`, solo desktop); la mini finestra non ha nulla.

- **Dove.** `plugins.updater.endpoints` in `tauri.conf.json`:
  `https://github.com/inalto/pomodoro-paws/releases/latest/download/latest.json`, il
  manifesto dell'ultima release **pubblicata** (una bozza non è visibile lì). Il manifesto
  punta ai pacchetti sugli asset della release (`api.github.com`, che reindirizza ai server di
  download di GitHub). Le richieste partono da Rust: la CSP della webview non cambia.
- **Cosa parte.** Una `GET` senza dati dell'utente: niente identificativi, niente intestazioni
  aggiunte dall'app; solo lo `User-Agent` del plugin (`tauri-plugin-updater/<versione>`) e
  `Accept`. Con "Controlla aggiornamenti" spento (Impostazioni) non parte nulla.
- **Quali versioni.** Solo una release stabile più recente di quella in uso (`is_offered`):
  le pre-release sono ignorate, un downgrade non viene mai proposto. L'interfaccia fa lo
  stesso controllo (`src/updates/version.ts`).
- **Firma.** Ogni pacchetto è verificato con la chiave pubblica `plugins.updater.pubkey`
  (minisign) dopo il download e di nuovo prima dell'installazione. Con
  `requireSignedVersion: true` la firma deve anche contenere la versione (la CLI di Tauri la
  scrive quando firma durante la build) e questa deve coincidere con quella annunciata da
  `latest.json`: un manifesto falsificato non può spacciare una release vecchia per una nuova.
  Un pacchetto modificato, firmato da un'altra chiave o firmato senza versione (per esempio a
  mano con `tauri signer sign` senza `--app-version`) è rifiutato (`bad_signature`). Per
  firmare a mano un pacchetto accettato: `tauri signer sign --app-version <versione> <file>`.
- **Dove non si aggiorna da sola.** `can_install` è falso quando l'eseguibile non viene da uno
  dei nostri pacchetti (nessun tipo di bundle registrato nel binario, per esempio una build
  fatta con `cargo build`) o quando un AppImage o un `.app` sta in una cartella non scrivibile:
  l'interfaccia mostra l'avviso con il link alla pagina della release.
- **Prove in locale.** Solo nelle build di debug, la variabile
  `POMODORO_PAWS_UPDATE_ENDPOINT` sostituisce l'indirizzo (per esempio un server HTTP locale
  con un `latest.json` scritto a mano; in debug il plugin accetta anche `http`). Il codice che
  la legge è dentro `#[cfg(debug_assertions)]`: nelle build di release non esiste, e il
  nome della variabile non compare nemmeno nell'eseguibile.

## Sicurezza

- **Permessi.** `build.rs` dichiara gli undici comandi dell'app, così ognuno diventa un
  permesso (`allow-pk-call`, …) e le finestre ricevono solo quelli elencati in
  `capabilities/`: `main` ha il core, la mini finestra, i file, le finestre di dialogo
  apri/salva, il permesso delle notifiche, l'apertura di **quattro indirizzi** nel browser
  del sistema e (solo desktop) i comandi degli aggiornamenti; `mini` ha il core, il
  trascinamento e `mini_hide`.
- **Link esterni.** Una webview non ha schede: un link `target="_blank"` da solo non fa
  nulla. Il plugin `opener` inietta nella pagina uno script che passa il clic al browser
  del sistema, ma solo per gli indirizzi consentiti: `opener:allow-open-url` in
  `capabilities/main.json` elenca esattamente il repository (`REPO_URL` in `src/config.ts`),
  la raccolta dei personaggi e la guida per disegnarne uno (`src/characters/transfer.ts`) e la
  pagina dell'ultima release (`RELEASES_URL`, il ripiego quando un aggiornamento non si può
  installare dall'app). Un test li confronta. Qualsiasi altro indirizzo è rifiutato.
- **File.** Il plugin `fs` è registrato solo per la sua API Rust (aprire i percorsi
  restituiti dai selettori, `content://` di Android inclusi): nessuna finestra può chiamarne i comandi.
- **CSP.** Solo origini locali: `default-src 'self'`, nessun host remoto (il controllo degli
  aggiornamenti parte dal processo Rust, non dalla webview: un test verifica che
  `connect-src` resti locale).
  `style-src 'unsafe-inline'` serve agli attributi `style` dei personaggi SVG e dei
  componenti; perché abbia effetto, `dangerousDisableAssetCspModification: ["style-src"]`
  impedisce a Tauri di aggiungere un nonce a quella direttiva (con un nonce i browser
  ignorano `'unsafe-inline'`). `'wasm-unsafe-eval'` qui non serve (il core è nativo); è lasciato perché innocuo.
  `connect-src ipc: http://ipc.localhost` è il canale dei comandi Tauri.

## Icone

Le icone in `icons/` (e quelle Android in `gen/android/app/src/main/res/`) nascono dagli SVG in
[`design/`](../design/README.md): per rigenerarle segui la sezione *Rigenerare* di
`design/README.md` (gli script di `design/tools/`, poi
`npx tauri icon design/app-icon.png -o <cartella temporanea>` da cui copiare solo `icon.icns`).

Non lanciare `npx tauri icon` senza `-o`: ricava tutto da una sola immagine e sovrascrive le
versioni proprie di Windows, iOS e Android. Dopo aver cambiato le icone, `cargo build` non
ricompila da solo: tocca `build.rs` (o `cargo clean -p pomodoro-paws`) perché l'eseguibile
prenda quelle nuove.

## Verifica

```sh
cargo test -p pomodoro-paws
cargo clippy -p pomodoro-paws --all-targets -- -D warnings
cargo build -p pomodoro-paws
```

`SqliteStore` passa la stessa suite di contratto di `MemoryStore`
(`pk_core::store::contract_tests::run`, feature `test-util`).

Build mobile: vedi [`docs/mobile.md`](../docs/mobile.md).
