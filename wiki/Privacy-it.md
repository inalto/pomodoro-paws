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

L'app non fa richieste di rete mentre la usi: niente telemetria, niente analisi d'uso, niente
rapporti sugli arresti, niente controllo degli aggiornamenti. Il carattere (Nunito), i suoni e i
disegni sono inclusi nell'app o generati sul tuo dispositivo, quindi non si carica nulla da una
CDN. L'app per computer ha anche una politica di sicurezza dei contenuti che blocca ogni indirizzo
remoto.

Due limiti detti con onestà:

- **Caricare la versione web è una richiesta normale** a chi serve la pagina (per il sito del
  progetto, GitHub Pages), che come ogni server web vede che una pagina è stata chiesta. Dopo il
  caricamento l'app non parla con la rete. L'app per computer non ha bisogno della rete per niente.
- I **collegamenti** al repository o ai personaggi della comunità si aprono nel tuo browser, solo
  quando li clicchi.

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
