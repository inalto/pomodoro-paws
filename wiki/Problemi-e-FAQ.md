[English](Troubleshooting-and-FAQ) · **Italiano**

# Problemi e FAQ

Indice: [Installazione](#installazione) · [Notifiche e suoni](#notifiche-e-suoni) ·
[Il timer](#il-timer) · [Dati e spazio](#dati-e-spazio) · [La mini-finestra](#la-mini-finestra) ·
[Domande](#domande)

## Installazione

### Windows dice «Windows ha protetto il PC»

Gli installer non sono ancora firmati, quindi SmartScreen mostra questo avviso. Clicca **Ulteriori
informazioni**, poi **Esegui comunque** (le parole esatte dipendono dalla versione di Windows e dalla lingua). L'`.msi` mostra «Editore sconosciuto». Se Smart App Control
è attivo (Windows 11), un installer non firmato può essere bloccato del tutto; in quel caso usa la
versione web o compila dal sorgente.

### macOS rifiuta di aprire l'app

L'app non è notarizzata. Al primo avvio macOS la rifiuta: apri *Impostazioni di Sistema →
Privacy e sicurezza* e premi **Apri comunque** (oppure clic destro sull'app e *Apri*).

### Linux: l'AppImage non parte

Rendila prima eseguibile: `chmod +x Pomodoro-Paws*.AppImage`. Non c'è nessun altro avviso. I
pacchetti (`.deb`, `.rpm`) si installano nel modo consueto.

### Android chiede di consentire le origini sconosciute

La build non firmata è un `.apk` di debug, con «DEBUG-unsigned-for-testing-only» nel nome del file.
Il telefono chiede di consentire le installazioni da origini sconosciute. È sperimentale: è stata
provata solo in un emulatore, non su un telefono vero.

### Non compare nessun aggiornamento

Solo l'app per computer si aggiorna da sola (su telefono ci pensa lo store, la versione web è
sempre l'ultima). Se non vedi l'avviso:

1. Il controllo può essere spento: **Impostazioni → Aggiornamenti → Controlla aggiornamenti**. Lì
   **Controlla ora** chiede subito a GitHub e dice cosa ha trovato.
2. Finché non esiste una release **pubblicata** non c'è niente da trovare: **Controlla ora** dice
   «Non ho trovato una versione pubblicata».
3. Se hai scelto **Salta questa versione**, quella versione non viene più proposta (una più
   recente sì).
4. Senza rete il controllo in background tace; **Controlla ora** dice che non riesce a raggiungere
   GitHub.

Alcune installazioni non possono aggiornarsi da sole: un AppImage o un'app per macOS in una cartella
non scrivibile, o un eseguibile compilato a mano. Mostrano l'avviso con **Scarica dal sito**, che
apre la pagina dell'ultima release. Le installazioni da `.deb` e `.rpm` chiedono la password di
amministratore, quelle da `.msi` l'autorizzazione di Windows.

## Notifiche e suoni

### Non ricevo nessuna notifica quando finisce una sessione

1. Attivale in **Impostazioni → Notifiche → Avvisami quando finisce una sessione**. Di base sono
   spente.
2. Se l'app dice **Le notifiche sono bloccate per questa app**, consentile nelle impostazioni del
   browser o del sistema, poi torna qui e riprova.
3. Se dice **Le notifiche sono attive, ma qui manca ancora il permesso**, premi **Consenti le
   notifiche**.
4. Nel browser la notifica compare solo quando la pagina è nascosta o non ha il focus: se stai
   guardando il timer non ne hai bisogno.
5. Se la pagina dice **Questo dispositivo non supporta le notifiche**, il dispositivo o il browser
   non hanno notifiche per le app web.

Una scheda del browser chiusa non può avvisarti: la notifica la manda la pagina aperta. Tieni la
scheda aperta (può stare in secondo piano), oppure usa l'app per computer.

### I suoni non partono

I browser tengono una pagina in silenzio finché non hai cliccato, toccato o premuto un tasto su di
essa. Premi **Start** e da lì in poi i suoni funzionano. Controlla anche **Suoni attivi** e il
volume in **Impostazioni → Suoni**, oltre al volume del dispositivo. Con più schede aperte suona
solo una. Vedi [Suoni](Suoni).

### Su telefono il miao è sostituito da un suono di sistema

Quando l'app è in background su un telefono, la notifica di fine fase è programmata con il sistema,
e il suono è quello del sistema. Non è ancora provato su un telefono vero (su Android solo in un
emulatore).

## Il timer

### Ho cambiato scheda o bloccato lo schermo. Ho perso tempo?

No. Il timer salva l'istante in cui la sessione finisce e calcola sempre da quello quanto manca.
Vedi [Il timer](Il-timer).

### Ho chiuso l'app (o il computer era in sospensione) e la fase successiva non è partita

L'avvio automatico funziona solo se la fine della fase viene notata entro due minuti. Dopo un
intervallo più lungo l'app propone la fase successiva e aspetta te. La sessione finita viene
registrata con l'ora in cui doveva terminare. Una scheda web chiusa non gira affatto; alla
riapertura nota la fine e la registra.

### La mia sessione non è stata registrata

Una sessione interrotta prima dei 5 secondi viene considerata un avvio per sbaglio e non viene
registrata. Nemmeno le pause si registrano da sole: la sessione viene salvata quando finisce, o
quando la azzeri o la salti.

### Un focus saltato non è contato come pomodoro

Funziona così: solo un focus arrivato a zero è un pomodoro. Un focus saltato o azzerato, di almeno
5 secondi, viene registrato come interrotto e aggiunge tempo di focus. Vedi
[Storico e statistiche](Storico-e-statistiche).

### Da che giorno comincia la settimana?

Dal lunedì, in tutta l'app: la settimana nelle statistiche e le colonne della griglia.

## Dati e spazio

### La versione web mi avvisa sullo spazio

- **Il browser non permette di salvare i dati**: il timer funziona, ma storico e impostazioni
  andranno persi alla chiusura della pagina. Succede nella navigazione privata o quando il browser
  blocca la memoria dei siti. Usa una finestra normale o consenti la memoria al sito.
- **Una parte dei dati salvati non era leggibile**, oppure **I dati salvati non erano leggibili**:
  l'app ha recuperato quello che poteva, o è ripartita da zero, e ha conservato una copia dei dati
  originali nel browser con il nome `pk.state.v1.corrupt`.

### La versione web ha un limite allo storico che può tenere

Sì. Il browser concede a ogni sito circa 5 MB di `localStorage`. Sono molti pomodori, ma non anni.
Per uno storico lungo usa l'app per computer, o esporta ogni tanto. Se un salvataggio fallisce per
mancanza di spazio, l'app dice **Non riesco a salvare i dati: lo spazio potrebbe essere esaurito**.

### Ho cancellato i dati del browser e ho perso tutto

La versione web tiene tutto nella memoria del browser, quindi cancellare i dati dei siti la
svuota. Esporta con regolarità se lo storico ti importa: [Backup, import ed export](Backup-importa-esporta).

### Come porto lo storico su un altro dispositivo?

Esporta sul primo, importa sul secondo. Non c'è sincronizzazione automatica.

### Un file da importare è stato rifiutato

Il messaggio dice perché. I motivi più comuni sono che il file non è un'esportazione di questa app,
viene da una versione più recente, è danneggiato o contiene un valore impossibile. Quando un file
viene rifiutato non cambia nulla. Vedi [Backup, import ed export](Backup-importa-esporta).

### Avevo una versione precedente con un altro nome

L'app è stata rinominata. Una vecchia installazione nativa del primo prototipo (altro
identificativo, altro file di dati) non viene trovata da quella nuova. Esporta da quella vecchia, se
puoi, e importa nella nuova.

## La mini-finestra

### Su Linux la mini-finestra non resta in primo piano

Su Linux con Wayland il sistema può ignorare «sempre in primo piano». Dipende dal compositor, non
dall'app.

### Il cursore «Trasparenza» non c'è, o la finestra non è trasparente

Il blocco **Personalizza → Sfondo → Trasparenza** esiste solo nell'app per computer, non nel
browser né sul telefono. Il cursore della **mini-finestra** c'è su Windows, macOS e Linux; quello
dello **sfondo dell'app** (finestra principale) c'è **solo su Windows**: su macOS e Linux la finestra
principale resta opaca perché non è stato provato lì, e su macOS la trasparenza usa un'API privata di
Apple che il Mac App Store non accetta. Su Linux una finestra trasparente richiede inoltre un
compositore attivo. Se il cursore c'è ma non vedi il desktop, controlla che non sia al 100 % (il
valore normale, che non fa vedere nulla). Il minimo della finestra principale è 30 %, e le schede con i
testi restano comunque quasi piene (almeno 92 %) per restare leggibili. Dettagli in
[Personaggi e sfondi](Personaggi-e-sfondi).

### Sul telefono, o nel browser, non c'è la mini-finestra

I telefoni non permettono una finestra flottante, quindi non c'è. Nel browser la mini-finestra
richiede Document Picture-in-Picture, che offrono i browser basati su Chromium (Chrome, Edge).
Vedi [Mini-finestra](Mini-finestra).

## Domande

### Posso usarla in inglese?

Non ancora: l'interfaccia è solo in italiano.

### C'è un account, o la sincronizzazione tra dispositivi?

Nessun account e nessuna sincronizzazione. Per spostare i dati si usano esporta e importa.

### Manda qualcosa da qualche parte?

Nessun dato tuo. L'unica richiesta che parte da sola è il controllo degli aggiornamenti dell'app
per computer, verso GitHub, senza dati tuoi; si spegne in **Impostazioni → Aggiornamenti**. Vedi
[Privacy](Privacy-it).

### Come segnalo un errore o chiedo una funzione?

Apri una segnalazione su <https://github.com/inalto/pomodoro-paws/issues>; puoi scrivere in
italiano o in inglese, e per favore non incollare dati personali. Per proporre un personaggio da
disegnare, usa il modulo di segnalazione nell'archivio dei personaggi della comunità. Vedi
[Contribuire](Contribuire).
