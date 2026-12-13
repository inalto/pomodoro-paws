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

Sotto gli interruttori dei suoni, **I tuoi miagolii** ti lascia aggiungere miagolii tuoi:
**Aggiungi suono…** apre la scelta dei file; puoi sceglierne più di uno insieme. mp3 e wav vanno
ovunque; ogg e m4a dipendono dal dispositivo.

- Ogni suono si aggiunge subito: i silenzi all'inizio e alla fine vengono tolti, e il volume viene
  allineato a quello dei miagolii inclusi. Se dura ancora più di 5 secondi, viene rifiutato. I file
  oltre 10 MB si rifiutano prima di leggerli, quelli di più di un minuto appena letti. Puoi tenere
  fino a 20 suoni.
- I tuoi suoni entrano nell'estrazione a caso di fine sessione insieme ai 15 inclusi (mai lo stesso
  due volte di fila). **Ascolta** ne suona uno; **Elimina** lo toglie, dopo una domanda.
- Si conserva una copia ripulita (WAV mono, al massimo circa 240 KB), mai il file originale, e resta
  su questo dispositivo: nella cartella dei dati dell'app (desktop e telefoni) o nello spazio del
  browser (versione per browser). Non fa parte dell'esportazione dello storico.

## Da sapere

- I browser non lasciano che una pagina faccia rumore finché non hai interagito con essa, con un
  clic, un tocco o un tasto. Basta premere **Start**. Fino ad allora l'app resta in silenzio.
- Se l'app è aperta in più schede, solo una suona, così non senti la campana più volte.
- Quando una fase finisce con l'app in background su un telefono, il suono che senti è quello di
  notifica del sistema, non il miao: i suoni dell'app hanno bisogno che la pagina sia sveglia. Vedi
  [Problemi e FAQ](Problemi-e-FAQ).
