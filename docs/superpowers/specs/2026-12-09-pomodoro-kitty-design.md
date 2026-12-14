# Pomodoro Kitty — design

Data: 2026-12-09 · Fonte dei requisiti: [`prompt.md`](../../../prompt.md) · Stato: approvato dall'utente in chat.

## Intento

Un timer Pomodoro a tema gatto, caldo, minimale e "kawaii", per studenti, freelance e
lavoratori da remoto. Nessun account, nessun tracking, dati solo in locale. Una sola base di
codice per Windows, Linux, macOS, Android e iOS, più una versione web statica.

## Obiettivi

- Core loop Focus → Pausa breve → (ogni N focus) Pausa lunga, con default 25/5/15 e N=4.
- Timer affidabile basato su timestamp di fine (errore ≤ 1 s dopo cambio tab/rientro).
- Goal giornaliero ("quanti pomodori vuoi chiudere oggi?") e task per ogni pomodoro.
- Storico in SQLite con heatmap stile GitHub, dettaglio giornata per task, pagina statistiche.
- Export / import dello storico con gestione delle collisioni (pronto per una futura sync).
- Personaggio selezionabile (animali e piante) e personalizzabile in colori e forme; sfondo
  personalizzabile; tema chiaro/scuro.
- Formato standard dei personaggi (SVG + manifest) animabile in automatico.
- Mini-finestra sempre in primo piano, trascinabile, con solo personaggio e tempo (desktop).
- Suoni sintetizzati (campana, miao, tick, ambienti pioggia/caffè/lofi) con mixer.
- Accessibilità AA, tastiera, `prefers-reduced-motion`, Lighthouse ≥ 90.

## Non obiettivi

- Server di sincronizzazione (solo predisposizione: id stabili, `updated_at`, tombstone).
- Account, analytics, telemetria.
- Mini-finestra flottante su Android/iOS (il sistema non la consente a un'app normale):
  lì si usa la notifica di fine sessione.
- Gamification invadente (punti, livelli, classifiche).

## Anti-obiettivi

- Copiare testi, logo o asset dell'app a cui ci si ispira. Tutti gli asset sono originali.
- Un timer che "perde" secondi in background o che perde lo storico.

## Vincoli

- "Usa Rust": tutta la logica di dominio è in Rust.
- Ambiente di sviluppo: Windows 11, Rust 1.100, Node 26. Niente Android SDK né Mac: le build
  mobile sono predisposte e documentate ma non verificabili qui.
- Il nome prodotto vive in un solo punto (`productName` / costante `APP_NAME`) perché potrebbe
  dover cambiare prima della pubblicazione.

## Approcci considerati

1. **Tauri 2 + core Rust + UI web (Vue 3)** — scelto. Tauri 2 è l'unico framework Rust maturo
   che copre desktop, Android e iOS con una base sola; la UI web dà Web Audio, SVG animati,
   test con Vitest/Playwright e una versione statica per browser.
2. **Tutto Rust con Leptos/Dioxus** — possibile, ma audio, SVG interattivi e test end-to-end
   diventano più faticosi senza vantaggi per l'utente.
3. **UI nativa Rust (egui/Slint)** — mobile immaturo, estetica "kawaii" e accessibilità più
   difficili, nessuna versione web.

## Architettura

```
crates/pk-core      Rust puro (serde). Timer, storico, statistiche, merge import. Nessun I/O.
crates/pk-wasm      wasm-bindgen: espone pk-core al browser, store in memoria → localStorage.
src-tauri           App Tauri 2: store SQLite (rusqlite bundled), finestre, tray, notifiche.
src                 UI Vue 3 + Vite + TypeScript.
src/characters      Personaggi nel formato PKC (SVG + manifest).
docs                Design, formato personaggi, piano.
e2e                 Test Playwright (modalità browser).
```

### pk-core: un solo punto d'ingresso

`Engine<S: Store>` espone `handle(request, now_ms) -> Outcome { response, events }`.
`Request`/`Response`/`Event` sono enum serde con tag (`{"type": "...", ...}`). Lo stesso
JSON passa da:

- **Tauri**: comando `pk_call(request)`; il backend esegue `handle`, emette gli `events` a
  tutte le finestre (`pk://event`) e programma un risveglio a `ends_at` per chiudere la fase
  anche se la webview è sospesa (notifica di sistema inclusa).
- **Browser**: `pk-wasm.call(request_json, now_ms)`; l'host TypeScript salva lo stato in
  `localStorage` dopo ogni richiesta che modifica dati e usa `setTimeout` + `visibilitychange`.

Così la logica esiste una volta sola ed è coperta da `cargo test`.

`Store` (trait): sessioni (insert/update/list per intervallo/delete), goal giornalieri,
chiave-valore (impostazioni, snapshot del timer, device id). Implementazioni: `SqliteStore`
(src-tauri) e `MemoryStore` (pk-core, serializzabile; usata da wasm e dai test).

### Timer

Stato: `phase` (focus | short_break | long_break), `status` (idle | running | paused),
`ends_at_ms` (se running), `remaining_ms` (se paused/idle), `cycle_index` (focus completati
nel ciclo corrente), `task`, `session_id`, `started_at_ms`. Il ciclo riparte da zero a ogni nuovo
giorno locale: a timer fermo, se l'ultima attività (salvata nel timer persistito) è di un giorno
precedente, `cycle_index` torna a 0 e un'eventuale pausa proposta diventa un focus; una sessione
in corso o in pausa non viene toccata, ma azzerarla o saltarla il giorno dopo applica il cambio di giorno.

Comandi: `Start`, `Pause`, `Resume`, `Reset`, `Skip`, `SetTask`, `SelectPhase`, `Tick`.
Il tempo rimanente è sempre `ends_at_ms - now`; la UI ridisegna a ogni frame/secondo ma non
accumula. `Tick` con `now >= ends_at` chiude la fase: registra la sessione, emette
`PhaseCompleted`, propone la fase successiva (stato `idle` sulla nuova fase, oppure parte da
sola se `auto_start_breaks` / `auto_start_focus`). `Skip` su una pausa torna al focus.
La conferma del Reset a sessione attiva è responsabilità della UI.

### Dati

- `sessions`: `id` (UUID v4), `phase`, `task`, `planned_ms`, `actual_ms`, `started_at_ms`,
  `ended_at_ms`, `completed` (false = interrotta/saltata), `tz_offset_min`, `updated_at_ms`,
  `deleted` (tombstone), `device_id`.
- `goals`: `date` (YYYY-MM-DD locale), `target`, `updated_at_ms`.
- `kv`: `settings` (JSON), `timer` (snapshot), `device_id`, `character` (config).

I giorni sono giorni locali: ogni sessione salva il proprio offset di fuso.

### Export / import

File JSON `{ "format": "pomodoro-kitty", "version": 1, "exported_at_ms", "device_id",
"sessions": [...], "goals": [...], "settings"?: {...} }` (tombstone incluse).

Merge per `id`: nuovo → aggiunto; stesso id → vince `updated_at_ms` più recente (una
tombstone più recente cancella); id diverso ma stessa `phase` + `started_at_ms` → duplicato,
ignorato. I goal si fondono per data con la stessa regola. Il risultato è un `ImportReport`
(aggiunte, aggiornate, invariate, duplicate, cancellate, errori) mostrato all'utente. Prima
dell'import la UI mostra un'anteprima (`ImportPreview`, dry-run) e chiede conferma.
"Cancella storico" elimina fisicamente sessioni e goal (richiesta di privacy esplicita).

### Statistiche

Calcolate in pk-core da un elenco di sessioni: oggi/settimana (pomodori, minuti focus),
streak giornaliera corrente e migliore, totale minuti focus, heatmap (53 settimane, valore =
pomodori completati, 5 livelli), distribuzione per ora e per giorno della settimana, tempo
per task (giorno o intervallo), media giornaliera, giorno migliore, tasso di completamento.

### UI

Vue 3 + vue-router (hash) + store reattivi leggeri. Pagine: Timer, Storico, Statistiche,
Personalizza, Impostazioni, About, e `#/mini` per la mini-finestra. Testi in italiano,
centralizzati in `src/i18n`. Stile: CSS con custom properties (palette crema, pesca, salvia,
arancio morbido, grigio caldo; verde per il focus, blu/lilla per le pause), font arrotondato
di sistema, numeri tabellari, mobile-first.

Il front-end parla solo con l'interfaccia `Backend` (`src/backend`), con due implementazioni:
`TauriBackend` e `WasmBackend`. Titolo del tab con il conto alla rovescia.

### Mini-finestra

Seconda finestra Tauri `mini`: senza decorazioni, trasparente, sempre in primo piano, fuori
dalla taskbar, ~180×180, trascinabile ovunque (`data-tauri-drag-region`), posizione
ricordata. Mostra personaggio, tempo e un anello di avanzamento; clic = pausa/riprendi,
doppio clic o pulsante = torna alla finestra principale. Nel browser, se disponibile, si usa
Document Picture-in-Picture; altrimenti il pulsante non compare.

### Personaggi: formato PKC

Un personaggio = `character.svg` + `manifest.json`. L'SVG usa `viewBox="0 0 200 200"` e
attributi `data-pk-*` (slot colore, occhi/pupille, palpebre, gruppi di varianti di forma,
elementi legati allo stato, ancore di animazione). Un unico `CharacterEngine` applica
palette e varianti e anima qualsiasi file conforme: sguardo che segue il puntatore, battito
di ciglia, respiro, posa "lavora" / "si rilassa" / "festeggia". Specifica completa in
`docs/character-format.md`; un test valida tutti i personaggi inclusi.

Inclusi: gatto, cane, coniglio, volpe, orso, pinguino; cactus, germoglio, girasole, pomodoro.

### Suoni

Web Audio, tutto sintetizzato (nessun file audio, nessun problema di licenza): campana
d'inizio, miao al completamento, tick opzionale, ambienti pioggia / caffè / lofi con volume
per canale e volume generale.

## Verifica

- `cargo test` su pk-core (timer, statistiche, merge) e sullo store SQLite.
- Vitest per engine dei personaggi, validazione PKC, store UI.
- Playwright in modalità browser: core loop, deriva del timer, reset con conferma,
  persistenza impostazioni, import/export.
- Lighthouse sulla build statica.
- Avvio reale dell'app Tauri su Windows, mini-finestra inclusa.

## Lasciato a chi implementa

Dettagli visivi dei personaggi, sintesi dei suoni, micro-interazioni, layout delle
statistiche, struttura interna dei componenti.
