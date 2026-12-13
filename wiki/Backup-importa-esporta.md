[English](Backup-Import-Export) · **Italiano**

# Backup, import ed export

Il tuo storico vive su un solo dispositivo. Esportare e importare servono a tenerne una copia, a
passare a un altro dispositivo o a unire due storici. Tutto sta in **Impostazioni → Dati e
privacy**.

## Esportare

**Esporta storico** salva un file chiamato `pomodoro-paws-AAAA-MM-GG.json`, con la data di oggi.
Nel browser viene scaricato; nell'app per computer scegli dove salvarlo.

La casella **Includi impostazioni** decide se il file porta con sé anche le impostazioni e le
preferenze d'aspetto: durate, suoni, tema, personaggio e sfondo scelti, e i personaggi che hai
aggiunto. Senza, il file contiene solo sessioni e obiettivi.

I tuoi miagolii non sono in questo file (con le impostazioni viaggia solo quali miagolii usi): si
spostano con un pacchetto di suoni a parte, da **Impostazioni → Suoni** (vedi
[Suoni](Suoni#pacchetto-di-suoni)).

Il file è JSON semplice, leggibile con qualsiasi editor di testo:

- `format` è `"pomodoro-paws"` e `version` è `1`: così l'app riconosce i propri file;
- `sessions`: una voce per ogni sessione registrata, con identificativo, fase, task, durata
  prevista ed effettiva, orari di inizio e fine, se è stata completata, lo scarto di fuso orario,
  l'ora dell'ultima modifica e l'identificativo del dispositivo;
- `goals`: una voce per ogni data con il traguardo;
- `settings` e `prefs` solo se hai incluso le impostazioni.

Le sessioni eliminate viaggiano come segnaposto senza il testo del task (vedi sotto).

## Importare

**Importa storico** apre la scelta del file (fino a 50 MB). L'app legge e controlla il file prima,
e **per ora non scrive nulla**: mostra un'anteprima del tipo «12 nuove, 3 aggiornate, 40 già
presenti, 1 duplicate ignorate, 0 eliminate», e lo stesso per gli obiettivi. Poi premi **Importa**
per applicarlo, oppure annulli e non è cambiato niente.

Se il file contiene le impostazioni, la casella **Applica anche le impostazioni contenute nel
file** ti lascia scegliere se usarle.

![La pagina Impostazioni; i comandi di import ed export stanno più in basso, nella sezione dei dati](images/settings.webp)

### Come si risolvono le collisioni

Ogni sessione ha un identificativo stabile e l'ora dell'ultima modifica. Quando un file viene
unito:

| Situazione | Risultato |
| --- | --- |
| Una sessione del file non è su questo dispositivo. | Viene aggiunta. |
| La stessa sessione (stesso identificativo) c'è da entrambe le parti. | Vince la modifica più recente. A parità di ora resta la copia di questo dispositivo. |
| Una cancellazione nel file è più recente della sessione qui. | La sessione viene eliminata. |
| Una sessione ha identificativo diverso ma stessa fase e stesso istante d'inizio di una sessione qui. | È lo stesso pomodoro esportato due volte: viene ignorata come duplicato. |
| Il file ha un segnaposto di cancellazione per una sessione che questo dispositivo non ha mai avuto. | Il segnaposto si conserva perché la cancellazione continui a viaggiare, ma non conta da nessuna parte. |
| Un obiettivo del file è per una data che qui ne ha già uno. | Stessa regola delle sessioni: vince la modifica più recente. |

Importare due volte lo stesso file non cambia nulla la seconda volta. I task del file vengono
sistemati come quelli scritti nell'app (spazi ridotti, al massimo 120 caratteri).

### Quando un file viene rifiutato

Un file viene accettato per intero o rifiutato per intero: se una riga non è valida non si importa
nulla e non si modifica nulla. L'app dice perché e elenca le prime righe sbagliate. Un file viene
rifiutato quando:

- non è un JSON valido;
- non è un'esportazione di questa app (**Il file non è un'esportazione di questa app**);
- viene da una versione più recente del formato;
- è incompleto o danneggiato;
- una riga ha valori impossibili: una data fuori dal calendario, una durata negativa, una fine
  prima dell'inizio, uno scarto di fuso orario che non esiste, o una fase più lunga di 180 minuti.

Se le preferenze di un file per il resto valido sono danneggiate, le sessioni si importano lo
stesso e l'aspetto dell'app resta com'era. I personaggi aggiunti da file che arrivano con un import
vengono ricontrollati come qualsiasi file nuovo e si sommano a quelli già sul dispositivo (al
massimo 24).

## Cancellare lo storico

**Cancella tutto lo storico** chiede conferma con **Cancellare tutto lo storico?** Elimina ogni
sessione e ogni obiettivo da questo dispositivo, davvero, e non si può annullare. Restano le
impostazioni, il personaggio e quelli aggiunti.

Poiché non restano nemmeno i segnaposto, importare in seguito un vecchio file di esportazione
riporta indietro le sessioni cancellate. Se vuoi che spariscano per sempre, elimina anche i file
di esportazione.

## Eliminare una sola sessione

Dal dettaglio del giorno in **Storico** puoi eliminare una sessione. L'app cancella il testo del
task e conserva un segnaposto anonimo con identificativo, fase e orari, perché importare un file
più vecchio non la faccia ricomparire. Il segnaposto non conta in nessuna statistica.

## Passare tra web e computer

La versione web e l'app per computer tengono storici separati. Per passare dall'una all'altra
esporta sulla prima e importa sulla seconda. Non c'è sincronizzazione automatica.
