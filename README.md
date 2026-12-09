# Pomodoro Kitty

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
- **Mini-finestra** (desktop): un quadratino sempre in primo piano con personaggio e tempo,
  trascinabile ovunque.
- **Suoni sintetizzati**: campana, miao, tick, ambienti pioggia / caffè / lofi con mixer.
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

Misurato il 9 dicembre 2026 con Lighthouse 13.7.0 sulla build in `dist/` servita da
`vite preview`, con il Chromium headless di Playwright. Valori: prestazioni / accessibilità.

| Pagina | Mobile (rete e CPU rallentate) | Desktop |
| --- | --- | --- |
| Timer | 93–95 / 100 (tre misure) | 100 / 100 (tre misure) |
| Storico | 94 / 100 | 100 / 100 |
| Statistiche | 95 / 100 | 100 / 100 |
| Personalizza | 87–93 / 100 (tre misure: 87, 93, 92) | 100 / 100 |
| Impostazioni | 94 / 96 | 100 / 100 |
| Info | 95 / 100 | 100 / 100 |

Personalizza è la pagina più pesante (disegna tutti i personaggi) e su mobile non resta sopra
90 a ogni misura. Il 96 di Impostazioni viene da un interruttore che, nel punto in cui
Lighthouse misura, è in parte sotto la barra di navigazione.

```bash
npm run build && npx vite preview --port 4173 --strictPort &
npx lighthouse http://localhost:4173/ --only-categories=performance,accessibility   # --preset=desktop per il desktop
```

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

Documenti: [design](docs/superpowers/specs/2026-12-09-pomodoro-kitty-design.md) ·
[formato dei personaggi](docs/character-format.md) · [host Tauri](src-tauri/README.md) ·
[mobile](docs/mobile.md).

## Scelte UX

- **Il timer è il protagonista.** Una colonna, numeri grandi tabellari, un solo pulsante
  principale. Tutto il resto è a un tocco di distanza, mai in mezzo.
- **Il colore dice la fase**: verde per il focus, blu/lilla per le pause. Mai solo il colore:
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
| Personalizza | `CustomizePage`, `CharacterView`, `CharacterPicker`, `ColorSwatches`, `VariantPicker`, `BackgroundPicker`, `PacedSlot` |
| Impostazioni | `SettingsPage`, `SettingRow`, `PresetPicker`, `NumberStepper`, `VolumeSlider`, `ImportDialog` |
| Altro | `MiniPage`, `AboutPage` |

Moduli: `src/stores/app.ts` (stato condiviso), `src/backend` (Tauri / WebAssembly),
`src/audio` (sintesi Web Audio), `src/characters` (motore e validatore PKC),
`src/composables` (titolo della scheda, tema, notifiche, conto alla rovescia), `src/lib`
(nomi dei colori, disegno a turni delle miniature).

## Personaggi: il formato PKC

Un personaggio è un file SVG più un `manifest.json`. L'SVG dichiara con attributi `data-pk-*`
quali parti si colorano, dove sono occhi e pupille, quali forme sono alternative e cosa
compare in ogni stato (focus, pausa, fine). Il motore applica colori e varianti e anima
qualsiasi file conforme, senza codice specifico. Per aggiungerne uno: copia
`src/characters/_template`, disegna, e lancia `npm test` (un test valida tutti i personaggi).
Specifica completa in [docs/character-format.md](docs/character-format.md).

## Privacy

- Nessun account, nessuna telemetria, nessuna richiesta di rete durante l'uso.
- I dati stanno in un file SQLite nella cartella dati dell'app (versione nativa) o nel
  `localStorage` del browser (versione web).
- **Cancella tutto lo storico** in Impostazioni elimina fisicamente sessioni e obiettivi.
- Eliminare una singola sessione ne cancella il testo (il task); resta un segnaposto anonimo
  (identificativo, fase, orari) perché un import successivo non la faccia ricomparire.
- L'export è un file JSON leggibile che resta dove lo salvi tu.
- Se i dati salvati nel browser risultano illeggibili, l'app recupera ciò che può, lo dice, e
  ne conserva una copia in `localStorage` (`pk.state.v1.corrupt`) invece di sovrascriverli.
- I caratteri sono quelli di sistema; suoni e illustrazioni sono inclusi o generati sul
  dispositivo: niente CDN.

## Export, import e collisioni

Ogni sessione ha un identificativo stabile e una data di ultima modifica. All'import:

- sessione nuova → aggiunta;
- stessa sessione su entrambi i lati → vince la modifica più recente (anche una cancellazione);
- sessione diversa ma con stessa fase e stesso istante d'inizio → duplicato, ignorata.

Prima di scrivere qualsiasi cosa l'app mostra un'anteprima con i numeri. Un file non valido
viene rifiutato per intero: non è JSON, non è un export di Pomodoro Kitty, viene da una
versione più recente, oppure contiene date fuori dal calendario o durate oltre i 180 minuti.
Le preferenze d'aspetto contenute nel file vengono applicate solo se sono leggibili; se sono
danneggiate, le sessioni arrivano lo stesso e l'aspetto dell'app resta com'era.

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

- Le build Android e iOS sono predisposte e documentate, ma non sono state verificate
  (servono Android SDK e, per iOS, un Mac).
- Su mobile non esiste la mini-finestra flottante: il sistema non la consente. Al suo posto
  l'app programma una notifica per la fine della fase; il codice c'è, ma la consegna su un
  telefono vero non è stata provata (dettagli in [docs/mobile.md](docs/mobile.md)).
- Il carattere arrotondato esiste solo sui dispositivi Apple (`ui-rounded`). Su Windows,
  Linux e Android l'interfaccia usa il carattere di sistema (Segoe UI, Roboto…): per averlo
  ovunque va incluso un font libero come Nunito, che oggi non è nel progetto.
- Su schermi molto bassi (320×568) Start, tempo e personaggio sono in vista, ma per Reset e
  Salta serve un piccolo scorrimento.
- La versione web conserva lo storico in `localStorage` (circa 5 MB): per anni di storico
  conviene l'app nativa, o un export periodico.
- I suoni sono sintetizzati: il timbro si regola dalle costanti in `src/audio`.

## Crediti e licenza

Codice, personaggi, illustrazioni e suoni sono originali, creati per questo progetto da
Alain Martini. Licenza [MIT](LICENSE).

Costruito con [Tauri](https://tauri.app), [Vue](https://vuejs.org), [Vite](https://vite.dev),
[rusqlite](https://github.com/rusqlite/rusqlite) / SQLite e
[wasm-bindgen](https://github.com/rustwasm/wasm-bindgen).
