[English](Creating-Characters) · **Italiano**

# Creare personaggi

Un personaggio è un disegno più una piccola descrizione. Puoi aggiungere personaggi fatti da altri,
esportare quelli che hai e disegnare i tuoi. Questa pagina è la versione breve; i documenti
completi sono collegati in fondo.

## Cos'è un personaggio

Un personaggio è fatto di due file:

- `character.svg`: un normale disegno SVG, 200 × 200 unità, in cui alcuni elementi hanno attributi
  `data-pk-*` che dicono cosa sono (un colore modificabile, un occhio, una pupilla, una forma che
  si accende e si spegne, un accessorio che compare in un certo stato);
- `manifest.json`: il nome, il tipo (animale o pianta), l'autore, la licenza, e i colori e le forme
  che l'utente può cambiare.

In un personaggio non c'è codice. L'app legge gli attributi e fa il resto: applica colori e forme,
fa seguire il puntatore agli occhi e li fa sbattere, cambia posa con il timer. Qualsiasi SVG che
rispetta il formato viene colorato, personalizzato e animato in automatico. Il formato si chiama
PKC.

## Aggiungere un personaggio

1. Apri **Personalizza** e, nella scheda **Personaggio**, premi **Aggiungi personaggio**.
2. Scegli un solo file `.pkc.json`, oppure `character.svg` e `manifest.json` insieme.
3. L'app controlla i file e mostra un'anteprima con nome, tipo (**Tipo**), autore (**Autore**),
   licenza (**Licenza**) e identificativo (**Identificativo**).
4. Premi **Aggiungi**, oppure **Sostituisci** se avevi già aggiunto un personaggio con lo stesso
   identificativo.

![La finestra che chiede conferma prima di aggiungere un riccio](images/character-import.webp)

Il nuovo personaggio compare in un gruppo chiamato **Aggiunti**, si personalizza come gli altri ed
è elencato con autore e licenza nella pagina **Info**. Per toglierlo usa la **×** sulla sua
scheda.

Il file è trattato come non fidato. Deve superare tutte le regole del formato: solo elementi di
disegno, niente script, niente riferimenti esterni, al massimo 2000 elementi disegnati. Quello che
viene salvato è il disegno ripulito, mai il file com'è arrivato. Se qualcosa non va l'app dice
**Questo personaggio non può essere aggiunto** con i motivi (in inglese) e non salva nulla.

Limiti:

- l'SVG pesa al massimo 60 KB e un `.pkc.json` al massimo 80 KB;
- si possono aggiungere al massimo 24 personaggi; per aggiungerne un altro bisogna toglierne uno;
- l'identificativo non può essere quello di un personaggio incluso nell'app: per aggiungere una
  variante di uno di quelli, dagli un nuovo identificativo nel manifest.

## Esportare un personaggio

In **Personalizza**, **Esporta personaggio** salva il personaggio scelto, incluso o aggiunto, come
`<id>.pkc.json`. Scegli tra **Originale** (com'è stato disegnato) e **Con le mie personalizzazioni**,
dove i colori e le forme che hai scelto diventano quelli predefiniti. Autore e licenza restano
sempre quelli dell'originale. Una copia di un personaggio incluso riceve un nuovo identificativo
(per esempio `cat-mio`), così si può aggiungere accanto all'originale.

## Dove trovare personaggi, e dove mettere i tuoi

Il progetto tiene un archivio di personaggi della comunità, liberi da usare e controllati uno per
uno: <https://github.com/inalto/pomodoro-paws-characters>. Per contribuirne uno vedi
[Contribuire](Contribuire). L'archivio chiede che un personaggio sia opera originale tua,
pubblicata con licenza **CC BY 4.0** e con il tuo nome come autore.

## Per approfondire

- La guida, dalla tela bianca al personaggio finito (Inkscape e Figma compresi):
  [Creare un personaggio](https://github.com/inalto/pomodoro-paws/blob/main/docs/guide/creare-personaggi.it.md)
  (in inglese: [Creating characters](https://github.com/inalto/pomodoro-paws/blob/main/docs/guide/creating-characters.en.md)).
- La specifica completa, con le regole di validazione:
  [PKC v1](https://github.com/inalto/pomodoro-paws/blob/main/docs/character-format.md)
  (in inglese: [PKC v1](https://github.com/inalto/pomodoro-paws/blob/main/docs/character-format.en.md)).
