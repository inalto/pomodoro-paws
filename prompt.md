Usa Rust per creare questa app, deve andare su linux, windows, macos e anche su android e iphone.
L'app è responsive e si chiama “Pomodoro Kitty”, un timer di produttività a tema gatto ispirato alla tecnica Pomodoro, senza copiare testi, logo o asset originali. Obiettivo: aiutare l’utente a lavorare/studiare in sessioni focalizzate con pause, in un’interfaccia calda, minimal e “kawaii”.

Contesto utente: studenti, freelance e lavoratori da remoto che vogliono ridurre distrazioni e alternare focus/break senza iscriversi.

Core loop:
1. Utente apre la pagina e vede un gatto/illustrazione morbida, timer centrale grande, pulsante Start/Pausa/Reset e indicatore della fase corrente: Focus, Short Break, Long Break.
2. Default: 25 min focus, 5 min pausa breve, dopo 4 focus attiva pausa lunga 15 min.
3. Durante il focus il gatto “lavora” con animazione sottile; durante la pausa si rilassa.
4. Al termine: notifica browser opzionale, suono morbido, cambio automatico fase proposta, possibilità di saltare la pausa.
5. Storico locale: sessioni completate oggi/settimana, streak giornaliera, totale minuti focus; salvataggio in localStorage. Nessun backend obbligatorio; se presente, sincronizzazione opzionale.

Funzioni principali:
- Impostazioni: durata focus/pausa, numero di cicli prima della pausa lunga, suoni, volume, notifiche, tema chiaro/scuro, modalità ridotta animazione.
- Intenzione di sessione: campo opzionale “Cosa farai in questa sessione?” mostrato sotto il timer.
- Preset: Pomodoro classico 25/5/15, Deep Work 50/10/30, Studio leggero 15/3/10.
- Timer affidabile anche cambiando tab: usare timestamp di fine, non solo setInterval; mostrare conto alla rovescia nel titolo del tab.
- Suoni: campana iniziale, gatto “miao” leggero al completamento, tick opzionale, ambiente lofi/caffè/pioggia con mixer volume.
- Accessibilità: navigazione da tastiera, aria-label completi, contrasto AA, rispetto prefers-reduced-motion, focus visibile.
- Privacy: nessun tracking, nessun account richiesto, dato storico cancellabile con un click.
- Deve dare la possibilità all'utente di scegliere il personaggio e personalizzarlo nei colori e nelle forme. Proponi anche un numero di animali e vegetali selezionabili. Definisci uno stardard di file (svg?) che poi possa essere anche animato in automatico come ad esempio far seguire con gli occhi il puntatore.
- La app deve memorizzare in sqlite i vari pomodoro timer e tenere uno storico (con i quadratini tipo github)
- Deve avere una pagina di statistica generale
- deve avere la possibilità di salvare lo storico e importarlo gestendo eventuali collisioni (in futuro magari facciamo un server privato a parte per la sincronizzazione)

Richieste specifiche dell'utente:
voglio:
1. lo storico tipo github
2. ⁠statistiche
3. ⁠che mi chieda qual è il goal tipo quanti pomodori vuoi chiudere
4. ⁠che mi chieda, come fa già l'originale, a che task mi sto dedicando in ogni pomodoro così poi quardando la giornata ho idea di quanto tempo ho impiegato per quel task
5. ⁠ovviamente come per l’originale che mi faccia modificare quando voglio il gatto e lo sfondo ecc
6. ⁠ovviamente come per l’originale che mi facci amodificare le impostazioni per tempo e suoni
7. ⁠deve poter essere ridotto a un piccolo quadratino facilmente spostabile nello schermo che sia minimal solo con il gattino e il tempo un po stile omini delle ia che rimanga sempre sopra tutte le schermate così qualunque cosa faccio vedo sempre quanto mi manca e il micio

Design:
- Palette: crema, rosa pesca, salvia, arancio morbido, grigio caldo; accento verde per focus e blu/lilla per pause.
- Tipografia: sans arrotondata, numeri tabellari per il timer.
- Layout: card centrale su sfondo texture leggera; mobile-first, comandi grandi; micro-interazioni sobrie, niente gamification invadente.
- Empty state amichevole: “Il gatto è pronto. Premi Start quando lo sei anche tu.”

Tecnologia consigliata:
- React/Vite, vuejs Nextjs statico; CSS/Tailwind; Web Audio per suoni; Notification API con permesso; localStorage per persistenza; componenti testati con Playwright/Vitest. Eventualmente consiglia tu quella migliore.

Criteri di accettazione:
- Il timer non perde più di 1 secondo dopo cambio tab/rientro.
- Reset chiede conferma se una sessione è attiva.
- Le impostazioni persistono e si applicano subito.
- Lighthouse performance/accessibility ≥ 90.
- Tutti gli asset gatto sono originali o liberamente licenziati, con crediti in About.

Consegna: codice sorgente, istruzioni di avvio, README con scelte UX, elenco componenti, note su privacy e come estendere con account/analytics opzionali.
Fai sempre commit, l'utente è Alain Martini, puoi mandarlo online su github.com/inalto come MIT license