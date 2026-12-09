[English](Privacy) · **Italiano**

# Privacy

In breve: nessun account, nessuna pubblicità, nessun tracciamento, e i tuoi dati restano sul tuo
dispositivo a meno che tu non decida di esportarli.

## Cosa salva l'app

- Le tue **sessioni** (fase, testo del task, durata prevista ed effettiva, orari di inizio e fine,
  lo scarto di fuso orario, se è stata completata), i tuoi **obiettivi** giornalieri, le
  **impostazioni** e le preferenze d'aspetto, lo **stato del timer** (così una sessione in corso
  sopravvive alla chiusura dell'app), i personaggi che hai **aggiunto** da file e un identificativo
  casuale del dispositivo che viene scritto negli export.
- Nient'altro. Non c'è un profilo, né email, né nome, né posizione.

## Dove viene salvato

| Versione | Dove |
| --- | --- |
| App per computer | Un file di database SQLite chiamato `pomodoro-paws.sqlite3` nella cartella dati dell'app del tuo sistema (per l'identificativo `com.inalto.pomodoropaws`). |
| Versione web | Il `localStorage` del browser, con la chiave `pk.state.v1`, più qualche piccolo segno (per esempio che la domanda sull'obiettivo di oggi ha avuto risposta). Appartiene all'indirizzo del sito: un altro browser o un altro indirizzo ha i suoi dati. |
| Android e iOS | La cartella privata dell'app. Disinstallare l'app cancella i dati: esporta prima. |

## Cosa non esce mai

Niente telemetria, niente analisi d'uso, niente rapporti sugli arresti. Le app per telefono non fanno
richieste di rete mentre le usi, e la versione web chiede soltanto altri suoi file al sito da cui
l'hai aperta (sotto). L'app per computer ne fa di un solo tipo,
il **controllo degli aggiornamenti** (sotto). Il carattere (Nunito), i suoni e i disegni sono
inclusi nell'app o generati sul tuo dispositivo, quindi non si carica nulla da una CDN. L'app per
computer ha anche una politica di sicurezza dei contenuti che blocca ogni indirizzo remoto nella
sua finestra (il controllo degli aggiornamenti lo fa la parte nativa dell'app, non la pagina).

Due limiti detti con onestà:

- **Caricare la versione web è una richiesta normale** a chi serve la pagina (per il sito del
  progetto, GitHub Pages), che come ogni server web vede che una pagina è stata chiesta. Dopo il
  caricamento la versione web chiede a quel sito solo altri suoi file (una pagina o il disegno di
  un personaggio, la prima volta che servono), senza dati tuoi, e non parla con nessun altro. L'app per computer usa la rete solo per il controllo
  degli aggiornamenti, e senza rete funziona allo stesso modo.
- I **collegamenti** (repository, personaggi della comunità, guida per disegnarne uno e, se un
  aggiornamento non si può installare dall'app, pagina dell'ultima release) si aprono nel tuo
  browser, solo quando li clicchi.

## Il controllo degli aggiornamenti (app per computer)

- **Cosa:** all'avvio (dopo qualche secondo) e poi una volta al giorno se resta aperta, l'app per
  computer scarica `latest.json` dall'ultima release pubblicata del progetto su GitHub
  (`https://github.com/inalto/pomodoro-paws/releases/latest/download/latest.json`) per sapere se
  esiste una versione più recente. Se poi scegli **Aggiorna ora**, scarica dalla stessa release il
  pacchetto di aggiornamento, ne controlla la firma e lo installa.
- **Cosa viene inviato:** una richiesta normale, senza dati tuoi: nessun identificativo, nessuna
  impostazione, nessuno storico. GitHub, come ogni server web, vede la richiesta (il tuo indirizzo
  IP, l'ora e uno `User-Agent` con il nome e la versione del componente di aggiornamento).
- **Spegnerlo:** *Impostazioni → Aggiornamenti → Controlla aggiornamenti*. Spento, l'app non fa
  nessuna richiesta; le nuove versioni puoi sempre scaricarle tu dalla
  [pagina delle release](https://github.com/inalto/pomodoro-paws/releases/latest). Importare un
  backup con le impostazioni non lo riaccende mai: è una scelta di ogni computer.
- **Non sui telefoni, non nel browser:** le app Android e iOS si aggiornano dai loro store e la
  versione web è sempre l'ultima; nessuna delle due controlla nulla.

## Personaggi da file

Un personaggio che aggiungi è un input non fidato. Deve superare le regole del formato (niente
script, niente gestori di eventi, niente riferimenti esterni, niente funzioni CSS che scaricano
qualcosa) e viene salvato solo il disegno ripulito. I personaggi aggiunti vengono ricontrollati a
ogni caricamento, anche quando arrivano con un import, e non possono fare richieste di rete.

## Il controllo è tuo

- **Esporta storico** scrive un file JSON semplice che resta dove lo salvi.
- **Cancella tutto lo storico** elimina davvero ogni sessione e obiettivo dal dispositivo. Nell'app
  per computer il file del database viene anche compattato, perché le righe cancellate non
  restino al suo interno. Vedi [Backup, import ed export](Backup-importa-esporta).
- **Eliminare una sola sessione** ne cancella il testo del task e lascia solo un segnaposto anonimo
  (identificativo, fase e orari) perché importare un file più vecchio non la faccia ricomparire.
- Nel browser, cancellare i dati del sito dalle impostazioni del browser elimina tutto quello che
  la versione web ha salvato.
- Se i dati salvati nel browser risultano illeggibili, l'app recupera quello che può, lo dice, e
  conserva una copia dell'originale in `pk.state.v1.corrupt` invece di sovrascriverlo.

## Notifiche

Se le attivi, le notifiche le mostra il tuo sistema o il tuo browser, in locale. L'app chiede il
permesso quando le accendi; se non compaiono vedi [Problemi e FAQ](Problemi-e-FAQ).
