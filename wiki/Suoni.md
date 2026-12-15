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
| **Suono all'inizio del focus** | Un suono quando parte un focus (la campana, o quello che scegli sotto). | acceso |
| **Suono a fine sessione** | Un suono quando una fase arriva a zero: a fine focus un miagolio a caso, a fine pausa quello che scegli sotto. | acceso |
| **Tick dei secondi** | Un lieve tick ogni secondo mentre il timer va. | spento |
| **Suoni d'ambiente** | **Pioggia**, **Caffè** e **Lofi**, ognuno con il suo cursore di volume. | tutti a 0 (spenti) |

Accanto ai due suoni di inizio e fine sessione e al tick c'è un pulsante **Prova**, e accanto a ogni suono d'ambiente un
pulsante **Ascolta**, per sentirli senza far partire il timer.

Sotto il cursore **Lofi** c'è **Brano lofi**, per scegliere quale brano suona: **A caso** (predefinito)
oppure uno dei sei: **Sul divano**, **Fusa notturne**, **Gatto alla finestra**, **Coperta di lana**,
**Baffi al sole**, **Pisolino**. Sono brani diversi per tempo, tonalità e accordi; **Pisolino**,
per esempio, è in minore e **Coperta di lana** non ha batteria. Non sono registrazioni: li
genera l'app stessa mentre suonano, con il Web Audio, e ogni battuta è suonata di nuovo (le
melodie variano). Il volume è sempre quello del cursore **Lofi**.

- Con **A caso**, ogni volta che il Lofi parte (all'inizio di un focus, o con **Ascolta**) l'app
  sceglie un brano, mai lo stesso dell'ultima volta finché l'app resta aperta. Durante un focus il
  brano non cambia. Premendo di nuovo **Ascolta** con **A caso**, se sta suonando solo l'anteprima,
  se ne sceglie un altro.
- Con un brano scelto suona sempre quello. Se cambi scelta mentre il Lofi suona, il nuovo brano
  entra con una dissolvenza e quello vecchio sfuma. **Ascolta** fa sentire il brano scelto.

Come si comportano:

- Il suono d'inizio (di solito la campana) suona quando un focus parte da fermo. Non suona quando riprendi dopo una pausa. Se un
  focus parte da solo dopo una pausa (vedi [Il timer](Il-timer)), il suono d'inizio arriva subito dopo il
  suono della pausa finita (e il suo piccolo rintocco, se c'è).
- Il suono di fine sessione suona quando una fase arriva a zero. Non suona quando salti o azzeri.
- I suoni d'ambiente suonano solo mentre un focus è in corso. Si fermano quando metti in pausa e
  durante le pause. Porta un cursore a zero per spegnere quel suono. Si possono mescolare tutti e
  tre.
- Il tick, se acceso, segue il timer in corso in qualsiasi fase.

## Quale suono

Sotto gli interruttori, **Quale suono** ti fa scegliere cosa suona in due momenti. A fine focus
suona sempre un miagolio a caso, come sopra.

| Momento | Scelte | Predefinito |
| --- | --- | --- |
| **Inizio del focus** | **Campana**, **Un miagolio a caso**, uno dei 15 miagolii inclusi, uno dei tuoi | Campana |
| **Fine della pausa** (breve o lunga) | le stesse, più **Nessun suono** | Un miagolio a caso |

- Gli interruttori di sopra restano validi: la scelta dice solo **quale** suono; se l'interruttore
  dell'inizio o della fine sessione è spento, quel momento non suona (e accanto alla scelta compare *Ora
  non suona: «…» è spento.*, sotto il nome del momento). Anche l'interruttore generale spegne tutto.
- Ogni miagolio, incluso o tuo, è seguito dal piccolo rintocco, come a fine focus; la campana no.
  Un miagolio scelto suona anche se nell'estrazione a caso lo hai spento.
- **Prova** accanto alla scelta suona esattamente quello che suonerà.
- Se il suono scelto non c'è più (l'hai eliminato, o il suo file manca), suona quello predefinito
  del momento e la scelta dice *Suono non trovato* o *(file mancante)*, con una nota. Se lo importi di
  nuovo da un pacchetto, la scelta torna a valere.
- Se la registrazione scelta non fosse ancora pronta, l'app l'aspetta un attimo (circa un secondo e
  mezzo) e poi suona il predefinito.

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
- **Autore (facoltativo)** mette il tuo nome nel pacchetto (al massimo 40 caratteri). Se spunti
  *Le registrazioni sono mie: le condivido con licenza CC BY 4.0* il pacchetto dichiara la licenza
  CC BY 4.0: chiunque potrà usare e modificare i suoni citandoti. Serve il nome dell'autore, e
  va spuntata solo se i suoni li hai registrati tu. Senza la casella il pacchetto non dichiara
  nessuna licenza. I due campi non si ricordano fra una visita e l'altra.
- Se il pacchetto che importi ha autore o licenza, l'avviso finale li riporta (*Suoni di «Ada»,
  licenza CC BY 4.0.*), come semplice testo. Le versioni precedenti (0.1.3) importano lo stesso i
  pacchetti con questi campi, senza mostrarli.
- **Miagolii della comunità** (sotto i pulsanti) apre nel browser la cartella `sounds/` del
  [repository dei personaggi](https://github.com/inalto/pomodoro-paws-characters/tree/main/sounds):
  lì trovi pacchetti da importare e le istruzioni per proporre il tuo (solo registrazioni tue).
- Con **Includi impostazioni** l'esportazione dello storico porta con sé quali miagolii usi
  (le scelte qui sopra, e i suoni scelti per inizio focus e fine pausa), non i suoni. Un suono tuo che sull'altro dispositivo non c'è fa suonare il predefinito.

Sui telefoni (Android e iOS) i file si scelgono con il selettore di sistema e non si possono
trascinare; il miao, anche il tuo, suona solo con l'app aperta.

## Da sapere

- I browser non lasciano che una pagina faccia rumore finché non hai interagito con essa, con un
  clic, un tocco o un tasto. Basta premere **Start**. Fino ad allora l'app resta in silenzio.
- Se l'app è aperta in più schede, solo una suona, così non senti la campana più volte.
- Quando una fase finisce con l'app in background su un telefono, il suono che senti è quello di
  notifica del sistema, non il miao: i suoni dell'app hanno bisogno che la pagina sia sveglia. Vedi
  [Problemi e FAQ](Problemi-e-FAQ).
