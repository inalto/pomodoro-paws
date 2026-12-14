[English](Mini-Window) · **Italiano**

# Mini-finestra

La mini-finestra è un quadratino che resta davanti alle altre finestre e mostra solo il personaggio
e il tempo che manca. Serve a tenere d'occhio il timer mentre lavori in un'altra app.

![La mini-finestra: il gatto, 17:47 e la scritta Focus](images/mini.webp)

## Aprirla

- Nella pagina Timer premi il pulsante **Apri la mini finestra**, l'icona in fondo alla riga con
  **Reset** e **Salta**, oppure premi **M**.
- Il pulsante e la scorciatoia compaiono solo dove una mini-finestra si può aprire (vedi sotto).

## Cosa mostra e cosa fa

- Il personaggio, il conto alla rovescia con una linea di avanzamento lungo il bordo del quadrato e il nome della fase.
- Due piccoli pulsanti compaiono quando passi il mouse sulla finestra o porti la tastiera su di
  essa: uno avvia, mette in pausa o riprende il timer (**Avvia**, **Metti in pausa**,
  **Riprendi**), l'altro, **Torna alla finestra principale**, chiude la mini-finestra.
- Per tornare alla finestra principale: il pulsante qui sopra, un doppio clic sulla finestra o il
  tasto Esc.
- La barra spaziatrice avvia, mette in pausa o riprende il timer.

## Nell'app per computer (Windows, macOS, Linux)

È una seconda finestra nativa di 180 × 180 pixel, senza bordo, con lo sfondo trasparente e, se non
lo spegni (vedi sotto), sempre in primo piano, assente dalla barra delle applicazioni e presente su
ogni desktop virtuale.

- La finestra si trascina dove vuoi tenendo premuto sul personaggio o sul tempo.
- Una sola delle due finestre è sullo schermo alla volta: mostrare la mini-finestra nasconde quella
  principale, e viceversa. Chiudere la mini-finestra riporta quella principale.
- Avviare di nuovo l'app mentre è in esecuzione porta in primo piano la finestra visibile invece di
  aprire una seconda copia.
- L'app ricorda dove hai lasciato la mini-finestra e la rimette lì, purché quel punto sia ancora su
  uno schermo collegato. La prima volta compare nell'angolo in basso a destra.
- Su Linux con Wayland il sistema può ignorare «sempre in primo piano», e la finestra può finire
  dietro le altre. Dipende dal sistema, non dall'app.
- In **Impostazioni → Mini finestra** scegli se tenerla **Sempre in primo piano** e **Su tutte le
  scrivanie** (su macOS **Su tutte le scrivanie e, con «Sempre in primo piano», sopra le app a
  schermo intero**). Le due opzioni valgono dalla prossima volta che apri la mini-finestra.
- Su macOS, con entrambe le opzioni attive, la mini-finestra dovrebbe diventare un pannello che
  non porta in primo piano l'app quando ci clicchi (aprirla sì) e stare sopra anche alla barra dei
  menu, e mentre è aperta l'icona dell'app non compare nel Dock: così dovrebbe restare visibile
  anche sopra un'app a schermo intero. Non è ancora stato provato su uno schermo vero, su nessuna
  versione di macOS. Se spegni una delle due opzioni torna una finestra normale.
- Il riquadro quadrato attorno al personaggio può diventare trasparente: in **Personalizza → Sfondo
  → Trasparenza**, **Opacità del riquadro della mini finestra** (da 100 %, com'è sempre stato, a
  0 %, dove restano solo il personaggio e il tempo). Tempo e fase stanno su una piastrina piena
  almeno al 92 %, e il personaggio non sfuma mai. Vale su Windows, macOS e Linux; nel browser (la
  finestra Picture-in-Picture) e sul telefono non c'è. Dettagli e limiti in
  [Personaggi e sfondi](Personaggi-e-sfondi).

## Nel browser

La versione web usa Document Picture-in-Picture, una funzione del browser che apre una piccola
finestra che resta in primo piano. C'è nei browser basati su Chromium (Chrome, Edge e simili). Dove
il browser non la offre, il pulsante e la scorciatoia **M** non vengono mostrati. La finestra
Picture-in-Picture mostra la stessa vista; quando la chiudi non cambia altro.

## Su telefono

Su Android e iOS la mini-finestra non esiste: il sistema non permette a un'app normale di restare
sopra le altre. Il pulsante non viene mostrato. Su telefono l'app invece programma una notifica di
sistema per la fine della fase (se hai attivato le notifiche). Su Android è stato provato solo in
un emulatore, dove la notifica arriva puntuale; non su un telefono vero, e su iOS non è provato.
