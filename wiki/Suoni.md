[English](Sounds) · **Italiano**

# Suoni

I suoni li produce l'app stessa, sul tuo dispositivo, con il Web Audio del browser. Fa eccezione il
miao: è una di 15 brevi registrazioni fornite dall'autore, scelta a caso (mai la stessa due volte di
fila). Sono incluse nell'app (circa 160 KB); nella versione per browser arrivano dallo stesso sito
dell'app, mai da altri. Si caricano mentre una sessione è in corso, o quando premi **Prova** accanto al
miao; prima di allora, o se il dispositivo non le riproduce, senti il miao sintetizzato.

## I suoni

Si trovano in **Impostazioni → Suoni**.

| Impostazione | Cosa fa | Predefinito |
| --- | --- | --- |
| **Suoni attivi** | Interruttore generale di tutto quello che segue. | acceso |
| **Volume generale** | Livello complessivo, da 0 a 100%. | 70% |
| **Campana all'inizio del focus** | Una campana quando parte un focus. | acceso |
| **Miao a fine sessione** | Un miao quando una fase arriva a zero. | acceso |
| **Tick dei secondi** | Un lieve tick ogni secondo mentre il timer va. | spento |
| **Suoni d'ambiente** | **Pioggia**, **Caffè** e **Lofi**, ognuno con il suo cursore di volume. | tutti a 0 (spenti) |

Accanto a campana, miao e tick c'è un pulsante **Prova**, e accanto a ogni suono d'ambiente un
pulsante **Ascolta**, per sentirli senza far partire il timer.

Come si comportano:

- La campana suona quando un focus parte da fermo. Non suona quando riprendi dopo una pausa. Se un
  focus parte da solo dopo una pausa (vedi [Il timer](Il-timer)), la campana arriva subito dopo il
  miao della pausa finita e il suo piccolo rintocco.
- Il miao suona quando una fase arriva a zero. Non suona quando salti o azzeri.
- I suoni d'ambiente suonano solo mentre un focus è in corso. Si fermano quando metti in pausa e
  durante le pause. Porta un cursore a zero per spegnere quel suono. Si possono mescolare tutti e
  tre.
- Il tick, se acceso, segue il timer in corso in qualsiasi fase.

## I tuoi miagolii

Sotto gli interruttori dei suoni, **I tuoi miagolii** ti lascia aggiungere miagolii tuoi e scegliere
quali suonano.

### Aggiungere

**Aggiungi suono…** apre la scelta dei file; puoi sceglierne più di uno insieme. Sul computer (app
desktop e browser) puoi anche trascinare i file sul gruppo: appare un riquadro tratteggiato con
*Rilascia qui i file audio*. mp3 e wav vanno ovunque; ogg e m4a dipendono dal dispositivo. Un file
che non è audio (un testo, un'immagine) viene rifiutato. Quello che lasci cadere fuori dal gruppo
(un file, un link) non fa niente: l'app non cambia pagina.

- Ogni suono si aggiunge subito: i silenzi all'inizio e alla fine vengono tolti, e il volume viene
  allineato a quello dei miagolii inclusi. I file oltre 10 MB si rifiutano prima di leggerli, quelli
  di più di un minuto appena letti. Puoi tenere fino a 20 suoni.
- Se senza i silenzi dura ancora più di 5 secondi, si apre **Taglia**: vedi la forma d'onda con una
  finestra di 5 secondi da spostare, con il mouse o il dito sulla forma d'onda, oppure con la
  tastiera sul cursore **Inizio della selezione** (frecce: un decimo di secondo; Pagina su e giù:
  un secondo; Home e Fine: agli estremi). **Ascolta la selezione** fa sentire cosa resterà;
  **Taglia e aggiungi** lo aggiunge, **Annulla** (o Esc) no. Chiudere il dialogo ferma anche
  l'ascolto.

### Usare, rinominare, regolare

- **Quali usare**: **Inclusi e miei** (predefinito) pesca fra i 15 miagolii inclusi e i tuoi;
  **Solo i miei** solo fra i tuoi. "Solo i miei" si può scegliere quando almeno un suono tuo è
  acceso; se li spegni tutti, si torna a pescare fra tutti.
- Ogni suono tuo ha un interruttore: spento, non entra nell'estrazione (ma **Ascolta** lo fa
  sentire lo stesso). **Rinomina** apre il nome in una casella: Invio salva, Esc annulla. Il cursore
  **Volume** cambia quanto forte suona (100% è il file così com'è; all'aggiunta l'app sceglie il
  valore che lo allinea ai miagolii inclusi). **Elimina** lo toglie, dopo una domanda.
- **Miagolii inclusi (15)**, da aprire, elenca i nostri: ognuno con **Ascolta** e un interruttore.
  L'ultimo acceso non si spegne (*Tieni acceso almeno un miagolio.*).
- Mai lo stesso suono due volte di fila. Un cambiamento vale dal miao successivo.
- Si conserva una copia ripulita (WAV mono, al massimo circa 240 KB), mai il file originale, e resta
  su questo dispositivo: nella cartella dei dati dell'app (desktop e telefoni) o nello spazio del
  browser (versione per browser).

### Pacchetto di suoni

I tuoi suoni non fanno parte dell'esportazione dello storico. Per portarli su un altro dispositivo, o
tenerne una copia, c'è **Pacchetto di suoni**:

- **Esporta i miei suoni** salva un file `pomodoro-paws-suoni-AAAA-MM-GG.pks.json` (nel browser
  viene scaricato; nell'app scegli dove salvarlo, e il nome deve finire con `.json`). Contiene, per ogni suono, nome, volume e il WAV
  (in base64); al massimo circa 6,5 MB.
- **Importa suoni…** legge un pacchetto e aggiunge i suoni che non hai già (lo stesso suono non si
  aggiunge due volte), fino al limite di 20. Alla fine dice per esempio *Importazione finita:
  2 aggiunti, 1 già presente, 0 scartati.* (e quanti sono rimasti fuori, se non c'era posto). Ogni
  suono del file viene ricontrollato come se lo aggiungessi tu; quelli che non vanno sono scartati.
  Un file più grande di 6,5 MB, che non è un pacchetto o con più di 20 suoni viene rifiutato.
- Con **Includi impostazioni** l'esportazione dello storico porta con sé quali miagolii usi
  (le scelte qui sopra), non i suoni.

Sui telefoni (Android e iOS) i file si scelgono con il selettore di sistema e non si possono
trascinare; il miao, anche il tuo, suona solo con l'app aperta.

## Da sapere

- I browser non lasciano che una pagina faccia rumore finché non hai interagito con essa, con un
  clic, un tocco o un tasto. Basta premere **Start**. Fino ad allora l'app resta in silenzio.
- Se l'app è aperta in più schede, solo una suona, così non senti la campana più volte.
- Quando una fase finisce con l'app in background su un telefono, il suono che senti è quello di
  notifica del sistema, non il miao: i suoni dell'app hanno bisogno che la pagina sia sveglia. Vedi
  [Problemi e FAQ](Problemi-e-FAQ).
