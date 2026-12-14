[English](The-Timer) · **Italiano**

# Il timer

Indice: [Fasi e ciclo](#fasi-e-ciclo) · [Preset e durate](#preset-e-durate) ·
[Start, pausa, riprendi](#start-pausa-riprendi) · [Quando una fase finisce](#quando-una-fase-finisce) ·
[Avvio automatico](#avvio-automatico-e-la-regola-dei-due-minuti) · [Salta](#salta) · [Reset](#reset) ·
[Come tiene il tempo](#come-tiene-il-tempo) · [Scorciatoie da tastiera](#scorciatoie-da-tastiera)

## Fasi e ciclo

Le fasi sono tre: **Focus**, **Pausa breve** e **Pausa lunga**. Un ciclo è un certo numero di
focus seguiti da una pausa lunga. Di base sono quattro focus: focus, pausa breve, focus, pausa
breve, focus, pausa breve, focus, pausa lunga. Dopo la pausa lunga comincia un nuovo ciclo.

I puntini sotto il conto alla rovescia mostrano quanti focus del ciclo in corso sono chiusi. A ogni
nuovo giorno il ciclo riparte da zero: se il timer è fermo e l'ultimo uso è di un giorno
precedente, i puntini si azzerano e una pausa rimasta in attesa torna a un focus. Una sessione in
corso o in pausa non viene toccata, ma se la chiudi con azzera o salta il giorno dopo, il ciclo
riparte da zero.

La fase si sceglie con le tre schede in alto, ma solo a timer fermo. Mentre una sessione è in corso
o in pausa le schede sono bloccate e compare il suggerimento **Per cambiare fase, azzera o salta la
sessione in corso**.

## Preset e durate

Le durate stanno in **Impostazioni** alla voce **Timer**. I preset sono tre, scritti come
focus / pausa breve / pausa lunga in minuti:

| Preset | Focus | Pausa breve | Pausa lunga |
| --- | --- | --- | --- |
| **Pomodoro classico** (predefinito) | 25 | 5 | 15 |
| **Deep Work** | 50 | 10 | 30 |
| **Studio leggero** | 15 | 3 | 10 |

![La sezione Timer delle impostazioni, con i tre preset e sotto le durate](images/settings.webp)

Ogni durata si può anche impostare a mano, da 1 a 180 minuti, e così il numero di focus prima
della pausa lunga (**Pomodori prima della pausa lunga**), da 1 a 12. Quando i numeri non
corrispondono a un preset la pagina dice **Personalizzato**.

Le modifiche valgono subito, senza pulsante Salva. Un timer fermo segue le nuove durate
all'istante; una sessione già in corso mantiene la sua lunghezza e le nuove durate valgono dalla
successiva.

## Start, pausa, riprendi

**Start** fa partire il conto alla rovescia della fase corrente. **Pausa** lo ferma tenendo
esattamente quello che mancava; **Riprendi** continua da lì. Il tempo passato in pausa non fa
parte della sessione.

## Quando una fase finisce

Quando il conto arriva a zero la sessione viene registrata come completata e il timer passa alla
fase successiva, ferma. Nella pagina Timer un avviso la propone:

- dopo un focus, **Ottimo lavoro! Pausa di 5 minuti?** (il numero è la durata della pausa che
  segue);
- dopo una pausa, **Pronto per un altro focus?**

![L'avviso dopo un focus, che propone una pausa di 5 minuti](images/break-proposal.webp)

Se sei in un'altra pagina dell'app, un breve messaggio dice che la fase è finita. Con le notifiche
attive arriva anche una notifica di sistema; se non compare vedi [Problemi e FAQ](Problemi-e-FAQ).

## Avvio automatico e la regola dei due minuti

In **Impostazioni → Timer** due interruttori fanno partire da sola la fase successiva:
**Avvia le pause in automatico** e **Avvia il focus in automatico**. Sono entrambi spenti di base.

L'avvio automatico vale solo se ci sei. Il timer fa partire la fase successiva da solo soltanto se
si accorge della fine della precedente entro **due minuti** (120 secondi) da quando era dovuta. Se
il computer era in sospensione o l'app era chiusa e la fine viene notata dopo, la fase successiva
viene solo proposta e aspetta te. La sessione finita resta comunque registrata con l'ora in cui
doveva terminare, non con quella del tuo ritorno.

Il margine è di due minuti e non di pochi secondi perché i browser possono lasciar svegliare una
scheda nascosta anche solo una volta al minuto.

## Salta

**Salta** lascia subito la fase corrente.

- Saltare un **focus** porta alla pausa che l'avrebbe seguito. Quel focus non conta come
  pomodoro e il ciclo non avanza. Se il focus andava avanti da un minuto o più, l'app prima chiede
  **Saltare questo focus?** con l'avviso che il pomodoro in corso non verrà contato; **Continua**
  prosegue, **Salta** conferma. Un focus partito da meno di un minuto si salta senza domande.
- Saltare una **pausa breve** (il pulsante si chiama **Salta la pausa**) porta al focus.
- Saltare una **pausa lunga** porta al focus e fa cominciare un nuovo ciclo.

Una sessione interrotta di almeno 5 secondi viene registrata come interrotta: aggiunge tempo di
focus ma non è un pomodoro (vedi [Storico e statistiche](Storico-e-statistiche)). Sotto i 5 secondi
si considera un avvio per sbaglio e non viene registrata.

## Reset

**Reset** riporta la fase corrente alla durata piena, ferma, sulla stessa fase. Se una sessione è
in corso o in pausa l'app chiede prima **Azzerare la sessione?**: il tempo torna all'inizio e la
sessione non conta tra quelle completate. **Azzera** conferma, **Continua la sessione** prosegue.
A timer fermo Reset non chiede nulla. Vale anche qui la regola dei 5 secondi.

## Come tiene il tempo

Il timer non conta i secondi. Quando una sessione parte salva l'istante in cui finirà, e il tempo
che manca è sempre quell'istante meno l'ora attuale. Per questo non perde tempo quando cambi
scheda, quando la finestra è nascosta o quando il computer va in sospensione. Nell'app per computer
è il processo Rust a chiudere la fase in orario anche con la finestra nascosta. Se l'orologio di
sistema viene portato indietro durante una sessione, il conto alla rovescia non aspetta che
l'orologio lo raggiunga: riparte da quanto mancava all'ultimo avvio o ripresa.

## Scorciatoie da tastiera

| Tasto | Azione |
| --- | --- |
| Spazio | Avvia, metti in pausa o riprendi |
| R | Azzera (chiede prima se c'è una sessione in corso) |
| S | Salta la fase (chiede prima durante un focus ben avviato) |
| M | Apri la [mini-finestra](Mini-finestra), dove è disponibile |
| ? | Mostra l'elenco delle scorciatoie, da qualsiasi pagina |

Spazio, R, S e M valgono nella pagina Timer, quando la tastiera è sulla pagina e non su un campo di
testo o su un pulsante. Con Ctrl, Alt o Cmd premuti vengono ignorate. Si possono spegnere in
**Impostazioni → Aspetto → Scorciatoie da tastiera**.
