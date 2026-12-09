[English](History-and-Statistics) · **Italiano**

# Storico e statistiche

Due pagine mostrano quello che hai fatto: **Storico**, la vista giorno per giorno, e
**Statistiche**, i totali. Questa pagina spiega esattamente cosa contano, così i numeri si possono
controllare.

## Le regole dietro ogni numero

- **Un pomodoro** è un focus il cui conto alla rovescia è arrivato a zero. Le sessioni saltate o
  azzerate non sono pomodori.
- **Il tempo di focus** è il tempo realmente passato a contare in *ogni* sessione di focus, anche
  in quelle interrotte. Il tempo in pausa non conta.
- **Le pause** non si contano mai, da nessuna parte.
- **Le sessioni eliminate** vengono ignorate.
- **A quale giorno appartiene una sessione:** al giorno locale in cui è *iniziata*, usando lo
  scarto di fuso orario salvato con la sessione. Una sessione a cavallo della mezzanotte resta sul
  giorno in cui è partita, e una registrata in un altro fuso orario resta sul suo giorno originale.
- **La settimana** comincia di lunedì.
- Si registrano solo le sessioni davvero avviate, e una sessione interrotta sotto i 5 secondi non
  viene registrata affatto.

## Storico

![La pagina Storico con la griglia e il dettaglio di un giorno](images/history.webp)

### La griglia

C'è un quadratino per ogni giorno delle ultime 53 settimane. Ogni colonna è una settimana, da
lunedì a domenica, e i quadratini dopo oggi servono solo a completare l'ultima settimana. Il colore
dipende dai pomodori di quel giorno:

| Livello | Pomodori in quel giorno |
| --- | --- |
| 0 | nessuno |
| 1 | 1 o 2 |
| 2 | 3 o 4 |
| 3 | 5, 6 o 7 |
| 4 | 8 o più |

La legenda va da **Meno** a **Di più**. Più il verde è intenso, più pomodori; nel tema scuro i
giorni più pieni sono i quadratini più chiari. Il colore non è mai l'unica informazione: ogni
quadratino ha una descrizione a parole per chi usa uno screen reader, con i pomodori e il tempo di
focus del giorno.

Con la tastiera, le frecce si spostano tra i giorni, Home e Fine vanno al primo e all'ultimo giorno
e Invio apre il giorno.

Nel tema scuro la stessa griglia usa quadratini più chiari per i giorni più pieni:

![La pagina Storico nel tema scuro](images/history-dark.webp)

### Il dettaglio di un giorno

Scegliendo un giorno si vedono:

- **Obiettivo**: l'obiettivo del giorno e quanti pomodori hai fatto, con una barra. Per il giorno
  corrente l'obiettivo si può modificare da qui;
- **Pomodori** e **Tempo di focus**: i totali del giorno secondo le regole sopra;
- **Tempo per task**: il tempo di focus di ogni task, dal più grande. I task sono raggruppati
  senza badare alle maiuscole, e un gruppo porta la grafia della sua sessione più recente;
- **Sessioni del giorno**: una cronologia in ordine d'inizio con tutte le sessioni, pause comprese,
  ciascuna segnata **completata** o **interrotta**. Per le sessioni di focus puoi modificare il
  task o eliminarle.

Ti sposti tra i giorni con i pulsanti del giorno precedente e successivo, e **Torna a oggi**
riporta al presente.

## Statistiche

![La pagina Statistiche](images/stats.webp)

Il riepilogo contiene queste cifre. Qui sotto, un *giorno con pomodori* è un giorno con almeno un
pomodoro.

| Cifra | Come si calcola |
| --- | --- |
| **Oggi**, **Questa settimana**, **In totale** | Pomodori e tempo di focus di oggi, della settimana da lunedì e di tutto lo storico. |
| **Serie attuale** | Giorni con pomodori consecutivi che arrivano a oggi. Se oggi non hai ancora fatto un pomodoro, la serie arrivata a ieri non si spezza: si conta fino a ieri. |
| **Serie migliore** | La sequenza più lunga di giorni con pomodori consecutivi di sempre. |
| **Media giornaliera** | I pomodori totali divisi per il numero di giorni con pomodori, così i giorni vuoti non la abbassano. |
| **Giorno migliore** | Il giorno con più pomodori. A parità, il più vecchio. |
| **Sessioni completate** | I pomodori divisi per tutti i focus avviati, in percentuale: quanti focus sono arrivati fino in fondo. |
| **Giorni attivi** | Il numero di giorni con pomodori. |

Sotto il riepilogo:

- **Ultimi 30 giorni**: i pomodori di ciascuno degli ultimi 30 giorni, fino a oggi;
- **Per ora del giorno**: i pomodori per ora in cui sono iniziati;
- **Per giorno della settimana**: i pomodori per giorno della settimana, da lunedì;
- **Task principali**: fino a dieci task, ordinati per tempo di focus e poi per numero di pomodori,
  con lo stesso raggruppamento senza distinzione di maiuscole. Le sessioni senza task sono
  raggruppate sotto **Senza task**.

Se non ci sono ancora dati la pagina dice **Ancora niente da contare**.

## Correggere ed eliminare

Dal dettaglio del giorno puoi cambiare il task di una sessione di focus o eliminarla. Eliminare
la toglie dallo storico e da ogni statistica e non si può annullare. Dietro le quinte l'app tiene
un segnaposto anonimo (identificativo, fase e orari, nessun testo del task) perché l'import di un
file più vecchio non la faccia ricomparire; vedi [Backup, import ed export](Backup-importa-esporta).
