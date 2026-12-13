<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/logo-dark.svg">
    <img src="design/logo.svg" width="320" alt="Logo di Pomodoro Paws: un'impronta di zampa il cui cuscinetto è un cronometro rosso">
  </picture>
</p>

# Pomodoro Paws

Un timer Pomodoro a tema gatto, caldo e minimale, per studiare o lavorare in sessioni di
focus alternate a pause. Nessun account, nessun tracking: i dati restano sul tuo dispositivo.

Scritto in **Rust** con **Tauri 2**: una sola base di codice per Windows, Linux, macOS,
Android e iOS, più una versione web statica.

## Cosa fa

- **Focus → pausa breve → pausa lunga**: 25 / 5 / 15 minuti, pausa lunga ogni 4 focus (tutto
  modificabile; preset *Pomodoro classico*, *Deep Work* 50/10/30, *Studio leggero* 15/3/10).
- **Obiettivo del giorno**: alla prima apertura chiede quanti pomodori vuoi chiudere.
- **Task per ogni pomodoro**: "Cosa farai in questa sessione?"; a fine giornata vedi quanto
  tempo hai dedicato a ogni task.
- **Storico stile GitHub**: griglia delle ultime 53 settimane, dettaglio di ogni giorno.
- **Statistiche**: oggi, settimana, totale, streak, media, ore e giorni più produttivi, task
  principali.
- **Personaggi**: 6 animali e 4 piante, tutti originali, personalizzabili in colori e forme;
  gli occhi seguono il puntatore. Sfondi e tema chiaro/scuro.
- **Sfondi trasparenti** (app desktop): lo sfondo della finestra e il riquadro della
  mini-finestra possono lasciar vedere il desktop; testi, tempo e pulsanti restano su superfici
  opache almeno al 92 %, leggibili (AA) sopra qualsiasi cosa. La finestra principale solo su Windows.
- **Personaggi da file**: aggiungi personaggi disegnati da altri (un file `.pkc.json`, oppure
  `character.svg` + `manifest.json`), dopo un'anteprima; esporta qualsiasi personaggio, così
  com'è o con i tuoi colori e le tue forme.
- **Mini-finestra** (desktop): un quadratino con personaggio e tempo, trascinabile ovunque;
  resta in primo piano e, su macOS, ti segue su tutte le scrivanie e sopra le app a schermo
  intero. Entrambe le cose si possono disattivare in Impostazioni.
- **Suoni**: campana, tick, ambienti pioggia / caffè / lofi con mixer, sintetizzati; il miao di
  fine sessione è una di 15 registrazioni, scelta a caso (mai la stessa due volte di fila).
- **I tuoi miagolii**: aggiungi suoni tuoi da file o trascinandoli (fino a 20, max 5 s; quelli più
  lunghi si tagliano con anteprima); silenzi tolti e volume allineato in automatico. Scegli quali
  usare (inclusi e tuoi, o solo i tuoi; un interruttore per ognuno), rinominali, regola il volume, e
  portali su un altro dispositivo con un pacchetto `.pks.json`.
- **Esporta / importa** lo storico in JSON, con gestione delle collisioni.

## Avvio

Requisiti: [Rust](https://rustup.rs) stabile, Node.js 20+, e i
[prerequisiti di Tauri](https://v2.tauri.app/start/prerequisites/) per il tuo sistema.

```bash
rustup target add wasm32-unknown-unknown
npm install
```

| Cosa | Comando |
| --- | --- |
| App desktop in sviluppo | `npm run tauri dev` |
| App desktop, pacchetto installabile | `npm run tauri build` |
| Versione web in sviluppo (http://localhost:1420) | `npm run dev` |
| Versione web statica in `dist/` | `npm run build` |
| Android / iOS | vedi [docs/mobile.md](docs/mobile.md) |

### Test

```bash
npm run build          # compila anche il core in WebAssembly (serve ai test)
npm test               # unit test (Vitest)
npx playwright install chromium && npm run test:e2e   # end-to-end e accessibilità
# altra porta / altra cartella di build: PK_E2E_PORT=4312 PK_E2E_DIST=<cartella> npx playwright test
cargo test --workspace # core, binding wasm, store SQLite
```

### Lighthouse

Misurato con Lighthouse 13.7.0 sulla build in `dist/` servita da `vite preview`, con il
Chromium headless di Playwright. Valori: prestazioni / accessibilità. Obiettivo: almeno 90 / 90.

| Pagina | Mobile (rete e CPU rallentate) | Desktop |
| --- | --- | --- |
| Timer | **95** / 100 (cinque misure: 91, 96, 95, 96, 94) | 100 / 100 (tre misure) ¹ |
| Storico | 94 / 100 ¹ | 100 / 100 ¹ |
| Statistiche | 95 / 100 ¹ | 100 / 100 ¹ |
| Personalizza | **91–93** / 100 (mediana 91 e 93 in due serie da cinque: 90, 92, 89, 91, 93 e 90, 93, 91, 93, 93) | 100 / 100 ¹ |
| Impostazioni | 91–92 / 100 (tre misure: 92, 92, 91) ² | 100 / 100 ¹ |
| Info | 95 / 100 ¹ | 100 / 100 ¹ |

Timer e Personalizza: mediana di cinque misure della build attuale, con il profilo *mobile*
predefinito di Lighthouse, su un computer poco carico. ¹ Misura di una build precedente, non
ripetuta. ² Build di poco precedente, senza differenze per quella pagina.

**Personalizza è vicina a 90 e dipende dal carico del computer.** Stesso computer, stesse condizioni, build precedente (codice principale 365 kB): Timer 94, 94, 95, 95, 95; Personalizza 92, 84, 87, 91, 90 (mediana 90). Build attuale: Personalizza due serie da cinque (90, 92, 89, 91, 93 e 90, 93, 91, 93, 93; mediane 91 e 93, sull'insieme delle dieci misure 91,5, con tre misure a 89–90) e Timer 91, 96, 95, 96, 94 (mediana 95). L'obiettivo «mediana ≥ 92 e nessuna misura sotto 90» è raggiunto solo a metà. Cosa è cambiato: il codice principale è passato da 365 a 251 kB (dentro c'è il disegno del gatto; gli altri nove sono pezzi da 2–3 kB compressi, scaricati alla prima visualizzazione) e le miniature si disegnano solo quando sono vicine allo schermo, una o due per fotogramma. Il tempo di caricamento (LCP, 3,1 s contro 2,7 s del Timer) è fermo: l'elemento più grande è il paragrafo d'apertura, che compare solo quando il core WebAssembly è pronto. Per scendere ancora bisognerebbe mostrare l'intestazione della pagina prima che il core sia pronto, cosa che spetta a `App.vue`.

```bash
npm run build && npx vite preview --port 4173 --strictPort &
npx lighthouse http://localhost:4173/ --only-categories=performance,accessibility   # --preset=desktop per il desktop
```

Senza Chrome installato si può usare quello di Playwright: `CHROME_PATH` = il percorso di
`chrome-headless-shell` (in `ms-playwright/chromium_headless_shell-*`) e
`--chrome-flags="--headless --no-sandbox"`. Le altre pagine: `http://localhost:4173/#/customize`,
`#/settings`, `#/history`…

## Architettura

```
crates/pk-core   Rust puro: timer, storico, statistiche, import/export. Nessun I/O.
crates/pk-wasm   Lo stesso core compilato in WebAssembly per il browser.
src-tauri        App nativa: SQLite, finestre, notifiche, file.
src              Interfaccia: Vue 3 + TypeScript + Vite.
src/characters   Personaggi nel formato PKC (SVG + manifest).
e2e              Test Playwright.
```

Tutte le regole dell'app stanno **una volta sola** in `pk-core`, dietro un unico punto
d'ingresso (`Engine::handle`, richieste e risposte JSON). L'app nativa lo esegue sopra SQLite;
il browser esegue lo stesso codice compilato in WebAssembly sopra `localStorage`.
L'interfaccia parla solo con `Backend` (`src/backend`), che ha queste due implementazioni.

Il timer non conta i secondi: salva l'istante di fine e calcola sempre `fine − adesso`. Per
questo non perde tempo quando cambi scheda, quando la finestra è nascosta o quando il
computer va in sospensione; nell'app nativa è il processo Rust a chiudere la fase in orario.
Se l'orologio di sistema viene portato indietro mentre una sessione è in corso, il conto alla
rovescia non resta fermo ad aspettarlo: riparte da quanto mancava all'ultimo avvio o ripresa.

Documenti: [design originale](docs/superpowers/specs/) (scritto quando l'app si chiamava
ancora con il suo primo nome) · [formato dei personaggi](docs/character-format.md) ·
[host Tauri](src-tauri/README.md) · [mobile](docs/mobile.md) · [release](docs/releasing.md).

## Scelte UX

- **Il timer è il protagonista.** Una colonna, numeri grandi tabellari, un solo pulsante
  principale. Tutto il resto è a un tocco di distanza, mai in mezzo.
- **Il colore dice la fase**: rosso (quello del logo) per il focus, blu ardesia e verde acqua per le pause. Mai solo il colore:
  ogni stato ha anche un'etichetta.
- **Propone, non impone.** A fine sessione suggerisce la fase successiva; puoi saltare la
  pausa o avviare tutto in automatico dalle impostazioni. L'avvio automatico vale solo se
  ci sei: se la fine viene notata con più di due minuti di ritardo (computer in sospensione,
  app chiusa) la fase successiva resta proposta e aspetta te.
- **Le impostazioni si applicano subito**, senza pulsante Salva. Una sessione in corso
  mantiene la sua durata.
- **Niente gamification invadente**: nessun punto, livello o classifica. Solo l'obiettivo che
  ti sei dato e una streak discreta.
- **Reset chiede conferma** solo se c'è una sessione attiva; **Salta** la chiede solo per un
  focus in corso da almeno un minuto (saltare una pausa resta un clic).
- **Accessibilità**: tutto da tastiera (nella pagina Timer `Spazio` avvia/pausa, `R` reset,
  `S` salta, `M` mini-finestra; `?` mostra l'elenco ovunque; le scorciatoie si disattivano da
  Impostazioni → Aspetto), focus visibile, contrasto AA, temi a contrasto elevato di Windows,
  etichette per screen reader, rispetto di *riduci animazioni*.

## Componenti

| Area | Componenti |
| --- | --- |
| Struttura | `App`, `AppNav`, `BackgroundLayer`, `ToastHost`, `ConfirmDialog` |
| Timer | `TimerPage`, `PhaseTabs`, `TimerDial`, `TimerControls`, `CycleDots`, `TaskInput`, `GoalPrompt`, `GoalProgress`, `SessionDoneBanner` |
| Storico | `HistoryPage`, `Heatmap`, `DayDetail`, `TaskBreakdown`, `SessionRow` |
| Statistiche | `StatsPage`, `StatTile`, `BarChart` |
| Personalizza | `CustomizePage`, `CharacterView`, `CharacterPicker`, `ColorSwatches`, `VariantPicker`, `BackgroundPicker`, `PacedSlot`, `CharacterImportDialog`, `CharacterExportDialog` |
| Impostazioni | `SettingsPage`, `SettingRow`, `PresetPicker`, `NumberStepper`, `VolumeSlider`, `ImportDialog` |
| Altro | `MiniPage`, `AboutPage` |

Moduli: `src/stores/app.ts` (stato condiviso), `src/backend` (Tauri / WebAssembly),
`src/audio` (Web Audio: sintesi e miagolii registrati), `src/characters` (motore e
validatore PKC, personaggi inclusi in `bundled.ts`, aggiunta ed esportazione in `transfer.ts` e `files.ts`),
`src/composables` (titolo della scheda, tema, notifiche, conto alla rovescia), `src/lib`
(nomi dei colori, disegno a turni delle miniature).

## Personaggi: il formato PKC

Un personaggio è un file SVG più un `manifest.json`. L'SVG dichiara con attributi `data-pk-*`
quali parti si colorano, dove sono occhi e pupille, quali forme sono alternative e cosa
compare in ogni stato (focus, pausa, fine). Il motore applica colori e varianti e anima
qualsiasi file conforme, senza codice specifico. Per aggiungerne uno: copia
`src/characters/_template`, disegna, e lancia `npm test` (un test valida tutti i personaggi).
Specifica completa in [docs/character-format.md](docs/character-format.md).

Senza toccare il codice, un personaggio si aggiunge dall'app: *Personalizza* → **Aggiungi
personaggio**, con un file `.pkc.json` (anche dalla
[raccolta della comunità](https://github.com/inalto/pomodoro-paws-characters)) oppure con
`character.svg` e `manifest.json` scelti insieme. Il file è trattato come non fidato: deve
superare tutte le regole del formato (niente script, gestori di eventi, riferimenti esterni,
funzioni CSS che scaricano qualcosa, al massimo 2000 elementi disegnati contando le copie dei
`<use>`, testi senza caratteri di controllo), poi viene ripulito e solo il disegno ripulito
viene salvato; i personaggi aggiunti vengono ricontrollati a ogni caricamento, anche quando
arrivano con l'import di uno storico. **Esporta personaggio** salva qualsiasi personaggio come
`<id>.pkc.json`, originale o con i tuoi colori e forme. Dettagli in
[Aggiungere ed esportare nell'app](docs/character-format.md#aggiungere-ed-esportare-nellapp).

## Privacy

- Nessun account, nessuna telemetria. Le app per telefono non fanno richieste di rete durante
  l'uso; la versione web chiede solo altri suoi file (pagine, disegni dei personaggi) al sito
  da cui è stata aperta. L'app per computer ne fa una sola: il **controllo degli
  aggiornamenti**, all'avvio e poi una volta al giorno, verso GitHub
  (`releases/latest/download/latest.json` del repository), senza dati dell'utente; si spegne in
  *Impostazioni → Aggiornamenti* e, spento, l'app non chiede nulla. Un aggiornamento si scarica
  e si installa solo quando lo chiedi tu, mai durante una sessione, e solo se la firma è
  valida. Dettagli in [src-tauri/README.md](src-tauri/README.md#aggiornamenti-solo-desktop).
- I dati stanno in un file SQLite nella cartella dati dell'app (versione nativa) o nel
  `localStorage` del browser (versione web).
- **Cancella tutto lo storico** in Impostazioni elimina fisicamente sessioni e obiettivi.
- Eliminare una singola sessione ne cancella il testo (il task); resta un segnaposto anonimo
  (identificativo, fase, orari) perché un import successivo non la faccia ricomparire.
- L'export è un file JSON leggibile che resta dove lo salvi tu.
- Se i dati salvati nel browser risultano illeggibili, l'app recupera ciò che può, lo dice, e
  ne conserva una copia in `localStorage` (`pk.state.v1.corrupt`) invece di sovrascriverli.
- Il carattere (Nunito), i suoni e le illustrazioni sono inclusi nell'app o generati sul
  dispositivo: niente CDN. I personaggi aggiunti da file restano nelle preferenze del
  dispositivo e non possono fare richieste di rete (vedi sopra).

## Export, import e collisioni

Ogni sessione ha un identificativo stabile e una data di ultima modifica. All'import:

- sessione nuova → aggiunta;
- stessa sessione su entrambi i lati → vince la modifica più recente (anche una cancellazione);
- sessione diversa ma con stessa fase e stesso istante d'inizio → duplicato, ignorata.

Prima di scrivere qualsiasi cosa l'app mostra un'anteprima con i numeri. Un file non valido
viene rifiutato per intero: non è JSON, non è un export di Pomodoro Paws, viene da una
versione più recente, oppure contiene date fuori dal calendario o durate oltre i 180 minuti.
Le preferenze d'aspetto contenute nel file vengono applicate solo se sono leggibili; se sono
danneggiate, le sessioni arrivano lo stesso e l'aspetto dell'app resta com'era. Un export con le
impostazioni porta con sé anche i personaggi aggiunti; all'import si sommano a quelli già sul
dispositivo, e ognuno viene ricontrollato come un file nuovo.

## Estendere: sincronizzazione, account, analytics

Il progetto è predisposto ma non include nulla di tutto questo.

- **Sincronizzazione.** Il formato di export è già un protocollo di scambio: id stabili,
  `updated_at_ms`, cancellazioni conservate come tombstone, `device_id`. Un server privato
  deve solo conservare l'ultimo export di ogni dispositivo e restituire quello degli altri;
  il client fa `export` → invio, ricezione → `import`. Il punto in cui agganciarsi è un nuovo
  modulo accanto a `src/transfer.ts`, più una voce in Impostazioni.
- **Account.** Servirebbero solo per autenticare la sincronizzazione; l'app deve continuare a
  funzionare senza. Tenere il login dentro il modulo di sync, mai come requisito d'avvio.
- **Analytics.** Se mai servissero: solo su consenso esplicito, disattivate di default,
  aggregate. Gli eventi del core (`phase_completed`, `data_changed`…) passano tutti da
  `onEvent` in `src/stores/app.ts`: è l'unico punto da osservare. La Content Security Policy
  dell'app nativa blocca ogni origine remota e andrebbe aperta in modo esplicito.

## Limiti noti

- Android: un APK di debug è stato costruito su Windows e provato in un emulatore Android 16
  (avvio, pagine, notifica di fine fase con l'app in background, a schermo spento e in Doze,
  dati dopo un arresto forzato). Non provati: telefoni veri, build di release firmata, Play
  Store.
- iOS: una build di debug per il simulatore è stata costruita su un Mac Apple Silicon
  (macOS 27.2.1, Xcode 27.2) e provata nel simulatore iOS 27.2 (iPhone 18 Pro): pagine, conto
  alla rovescia, aree sicure, notifica di fine fase con l'app in background, dati dopo la
  chiusura. Non provati: iPhone veri, firma, IPA, TestFlight, App Store.
- macOS: l'app (`.app` di debug arm64, non firmata) è stata solo **costruita** sullo stesso Mac,
  non avviata (accesso solo via SSH, senza sessione grafica). Non provati: finestre, mini
  finestra, notifiche, aggiornamenti, firma e notarizzazione, i pacchetti costruiti da GitHub
  Actions. Dettagli in [docs/mobile.md](docs/mobile.md).
- Sfondi trasparenti: la finestra principale diventa trasparente solo su Windows (su macOS e
  Linux non è stato provato, e lì il cursore non compare). Su Windows sono provati con test e
  misure (stili e cornice della finestra uguali a prima, ingrandisci/ripristina, permessi,
  contrasto calcolato e misurato in Chromium sopra nero e bianco); il risultato a schermo sopra il
  desktop vero, l'aggancio ai bordi e l'avvio non sono ancora stati guardati su uno schermo
  sbloccato.
- Su mobile non esiste la mini-finestra flottante: il sistema non la consente. Al suo posto
  l'app programma una notifica per la fine della fase (vista arrivare puntuale nell'emulatore
  Android e nel simulatore iOS).
- La versione web conserva lo storico in `localStorage` (circa 5 MB): per anni di storico
  conviene l'app nativa, o un export periodico.
- I suoni sono sintetizzati (il timbro si regola dalle costanti in `src/audio`), tranne i miagolii:
  `npm run sounds:meows` li ritaglia da `audio/miaows.wav` in `src/assets/sounds/meows/` (MP3 mono,
  caricati dalla scheda che suona mentre una sessione è in corso, o al primo «Prova»; finché non sono
  pronti, o se non si caricano, suona il miao sintetizzato).
- Aggiungere ed esportare personaggi è provato nella versione web (test end-to-end); nell'app
  desktop i dialoghi di sistema e il comando `export_character_to_file` sono coperti solo da
  test unitari, non da una prova sull'app costruita.
- I personaggi aggiunti viaggiano nelle preferenze, salvate a ogni modifica: al massimo 24,
  fino a circa 80 KB l'uno.
- Il nome è cambiato da quello del primo prototipo: una vecchia installazione nativa di quel
  prototipo (altro identificativo, altro file di dati) non viene ritrovata dalla nuova.
- Aggiornamenti dall'app (desktop): finché non esiste una release **pubblicata** su GitHub il
  controllo riceve un 404 e non mostra nulla (con *Controlla ora* dice che non c'è una versione
  pubblicata). Provato su Windows con un server HTTP locale al posto di GitHub e due build di
  debug firmate (0.1.0 → 0.1.1): avviso dopo il ritardo iniziale, note mostrate come testo,
  domanda e rinvio durante una sessione (in corso o in pausa), download con avanzamento e
  annullamento, firma verificata; rifiutati un pacchetto alterato, uno firmato con un'altra
  chiave e uno firmato senza versione; nessun avviso per la stessa versione, una più vecchia o
  una pre-release; 404 e server irraggiungibile muti in background e spiegati con "Controlla
  ora"; con il controllo spento nessuna richiesta. **L'installazione e il riavvio non sono stati
  eseguiti**: l'installer NSIS installa nella cartella già registrata sul computer (quella
  dell'app vera), quindi la prova si è fermata prima. Non provati: la notifica di sistema, macOS
  e Linux. Le installazioni da `.deb`/`.rpm` si aggiornano chiedendo la password
  di amministratore, quelle da `.msi` (per tutto il computer) l'autorizzazione di Windows (UAC); un AppImage o un `.app` in una cartella non scrivibile, o un eseguibile
  costruito a mano, mostrano solo l'avviso con il link alla pagina della release.

## Crediti e licenza

Codice, personaggi inclusi, illustrazioni e suoni sono originali, creati per questo progetto da
Alain Martini. Licenza [MIT](LICENSE). Il nome «Pomodoro Paws» e il logo sono riservati come
marchio e non rientrano nella licenza MIT: vedi [TRADEMARKS.md](TRADEMARKS.md). I personaggi aggiunti da file hanno l'autore e la
licenza scritti nel loro file, e la pagina *Info* li elenca a parte.

Costruito con [Tauri](https://tauri.app), [Vue](https://vuejs.org), [Vite](https://vite.dev),
[rusqlite](https://github.com/rusqlite/rusqlite) / SQLite e
[wasm-bindgen](https://github.com/rustwasm/wasm-bindgen). Il carattere è
[Nunito](https://fonts.google.com/specimen/Nunito) (SIL Open Font License 1.1), incluso nell'app.

## Release

Le release si costruiscono su GitHub Actions: `npm run release:version -- X.Y.Z`, commit, tag
`vX.Y.Z` e push; il workflow crea una **bozza** di release con gli installer per Windows, macOS
e Linux (e, in modo sperimentale, Android) e i pacchetti di aggiornamento firmati con
`latest.json`; le app già installate li vedono solo quando la bozza viene pubblicata.
Procedura, segreti di firma e passi manuali per iOS
in [docs/releasing.md](docs/releasing.md) ([English](docs/releasing.en.md)). I workflow non sono
ancora mai stati eseguiti su GitHub.
