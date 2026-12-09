[English](Sounds) · **Italiano**

# Suoni

Tutti i suoni li produce l'app stessa, sul tuo dispositivo, con il Web Audio del browser. Nell'app
non ci sono file audio e non si scarica nulla: così resta leggera e funziona anche senza rete.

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
  miao della pausa finita.
- Il miao suona quando una fase arriva a zero. Non suona quando salti o azzeri.
- I suoni d'ambiente suonano solo mentre un focus è in corso. Si fermano quando metti in pausa e
  durante le pause. Porta un cursore a zero per spegnere quel suono. Si possono mescolare tutti e
  tre.
- Il tick, se acceso, segue il timer in corso in qualsiasi fase.

## Da sapere

- I browser non lasciano che una pagina faccia rumore finché non hai interagito con essa, con un
  clic, un tocco o un tasto. Basta premere **Start**. Fino ad allora l'app resta in silenzio.
- Se l'app è aperta in più schede, solo una suona, così non senti la campana più volte.
- Quando una fase finisce con l'app in background su un telefono, il suono che senti è quello di
  notifica del sistema, non il miao: i suoni dell'app hanno bisogno che la pagina sia sveglia. Vedi
  [Problemi e FAQ](Problemi-e-FAQ).
