# Creare un personaggio per Pomodoro Paws

*English version: [creating-characters.en.md](creating-characters.en.md)*

Questa guida ti porta da una tela bianca a un personaggio che sbatte le palpebre, segue il
puntatore con lo sguardo e cambia posa insieme al timer. È pensata per chi sa usare Inkscape o
Figma e non programma: non c'è codice da scrivere, solo un disegno da etichettare.

Questa guida vuole bastare da sola: qui c'è tutto ciò che serve per disegnare, provare e
pubblicare un personaggio. La specifica completa e asciutta del formato è
[character-format.md](../character-format.md) (in inglese:
[character-format.en.md](../character-format.en.md)): i rimandi che puntano lì servono per il
dettaglio.

**Indice**

1. [Che cosa farai](#1-che-cosa-farai)
2. [La versione da cinque minuti](#2-la-versione-da-cinque-minuti)
3. [Passo per passo: una chiocciola](#3-passo-per-passo-una-chiocciola)
   — [tela](#31-la-tela) · [disegno](#32-disegnare-forme-piene-tratti-robusti) ·
   [colori](#33-colori-gli-slot) · [occhi](#34-occhi-pupille-e-corsa) ·
   [palpebre](#35-battito-di-ciglia) · [stati](#36-stati-e-oggetti-di-scena) ·
   [varianti](#37-varianti-di-forma-e-accessori) · [movimento](#38-movimento-agganci-e-perni) ·
   [manifest](#39-il-manifest-campo-per-campo)
4. [Note sugli strumenti: Inkscape e Figma](#4-note-sugli-strumenti-inkscape-e-figma)
5. [Provare il personaggio](#5-provare-il-personaggio)
6. [Prima di condividere](#6-prima-di-condividere)
7. [Riferimento rapido](#7-riferimento-rapido)

---

## 1. Che cosa farai

![La chiocciola di esempio nei quattro stati del timer e, sotto, con colori e forme scelti dall'utente](img/hero.png)

Un personaggio è fatto di due file:

- **`character.svg`** — il disegno. Un normale SVG, con qualche attributo `data-pk-…` sulle
  parti che devono cambiare colore, muoversi o comparire solo in certi momenti.
- **`manifest.json`** — la scheda: nome, autore, licenza, i colori e le forme che l'utente
  potrà cambiare.

Tu disegni e metti le etichette. Tutto il resto lo fa l'app, da sola e allo stesso modo per
ogni personaggio:

- applica i colori scelti dall'utente e ne ricava da sé le tonalità per contorni, riflessi e
  tratti del viso;
- accende una sola forma per ogni gruppo di varianti (un guscio a spirale *oppure* a pois);
- fa seguire il puntatore (o l'ultimo tocco) alle pupille e fa sbattere le palpebre a
  intervalli casuali, fra 2,5 e 6 secondi;
- fa respirare, ondeggiare, fluttuare le parti che hai indicato;
- mostra la posa giusta quando l'utente lavora, è in pausa o ha appena finito, cambia il ritmo
  dei movimenti e, a sessione conclusa, fa fare un saltello a tutto il personaggio;
- se l'utente ha chiesto meno animazioni, lascia colori, forme e pose ma ferma tutto.

L'esempio di questa guida è una chiocciola disegnata apposta. I suoi file sono qui, pronti da
aprire e smontare:

- [img/snail/character.svg](img/snail/character.svg)
- [img/snail/manifest.json](img/snail/manifest.json)
- [img/snail.pkc.json](img/snail.pkc.json) — gli stessi due file in uno solo, nel formato che
  si dà all'app (vedi [Provare il personaggio](#5-provare-il-personaggio))

Come tutti i personaggi della comunità, la chiocciola è rilasciata con licenza CC BY 4.0.

**Che cosa ti serve:** un programma di disegno vettoriale (Inkscape, Figma o un altro che
esporti SVG) e un editor di testo per i ritocchi. Per le prove, gli strumenti del repository
dei personaggi, che richiedono Node.js, e l'app stessa per l'ultimo controllo.

---

## 2. La versione da cinque minuti

Se vuoi solo vedere come funziona, parti dal modello: una pallina con due occhi che ha già
tutto il necessario.

![Il modello così com'è, con una sagoma nuova, con un colore nuovo](img/quickstart.png)

1. **Prendi il modello.** Sta nel repository dei personaggi,
   [pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters). Con
   Node.js, `npm run new -- il-tuo-id` crea la cartella `characters/il-tuo-id/` con una sua
   copia (i comandi completi sono nella [sezione 5](#5-provare-il-personaggio)). Senza
   Node.js, copia a mano la cartella `characters/_template/` e dai alla copia il nome del tuo
   personaggio: solo minuscole, cifre e trattini.
2. **Cambia la sagoma.** Apri `character.svg`. Il corpo è un solo tracciato, quello con
   `data-pk-fill="body"`: sposta i suoi nodi nel programma di disegno, oppure sostituisci il
   valore di `d` con un altro. Per la forma al centro della figura:

   ```
   d="M100 40 C116 40 128 52 140 78 C156 112 172 132 172 152 C172 174 150 182 100 182 C50 182 28 174 28 152 C28 132 44 112 60 78 C72 52 84 40 100 40 Z"
   ```

   Lascia stare gli occhi: sono già pronti.
3. **Cambia la scheda.** In `manifest.json` assicurati che l'`id` (uguale al nome della
   cartella), il `name` e l'`author` siano i tuoi: `npm run new` li compila, in una copia
   fatta a mano li scrivi tu. In `colors` scrivi un altro `default`, per esempio `#f4d77a`.
4. **Guardalo.** Trascinando `character.svg` in una scheda del browser vedi il disegno fermo.
   Per vederlo vivo lancia `npm run play -- il-tuo-id` e apri la pagina che scrive, oppure
   aggiungi il personaggio all'app: *Personalizza → Aggiungi personaggio*. Entrambe le strade
   sono spiegate nella [sezione 5](#5-provare-il-personaggio). Respira, sbatte le palpebre,
   ti segue con lo sguardo e in pausa chiude gli occhi, senza che tu abbia fatto altro.

Il modello è piccolo, ma risponde già a ogni stato del timer: uno slot colore (`body`), due
occhi con pupilla e battito di ciglia, un respiro, gli occhi chiusi per la pausa, le
sopracciglia concentrate per il lavoro e una stellina che fluttua a sessione finita. Il resto
di questa guida mostra come si costruisce ognuno di questi pezzi, e quelli che al modello
mancano.

> **I modelli sono due, e non sono uguali.** Il repository dell'app ne ha uno suo, in
> `src/characters/_template/`: è la base per i personaggi inclusi nell'app, quindi ha licenza
> MIT e non ha né sopracciglia né stellina. Un personaggio nato da quello non supera i
> controlli del repository dei personaggi (licenza sbagliata, `focus` e `done` uguali a
> `idle`). Per un personaggio della comunità parti sempre da `npm run new`, o da
> `characters/_template/` nel repository dei personaggi.

---

## 3. Passo per passo: una chiocciola

Costruiamo la chiocciola dell'immagine in alto, dall'inizio. A ogni passo trovi le righe vere
del suo `character.svg`.

### 3.1 La tela

![La tela di 200 × 200 unità, il margine fra 8 e 192 e la linea di terra](img/canvas.png)

Tutti i personaggi condividono la stessa tela: un quadrato di **200 × 200 unità**. Lo dice la
prima riga del file, che deve essere così:

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" data-pk="1" fill="none" stroke-linecap="round" stroke-linejoin="round">
```

- `viewBox="0 0 200 200"` è obbligatorio, esattamente con questi numeri. Tutte le misure di
  questa guida sono in queste unità.
- `data-pk="1"` dichiara che il file segue il formato dei personaggi, versione 1.
- `fill="none"`, `stroke-linecap="round"` e `stroke-linejoin="round"` non sono obbligatori, ma
  conviene metterli qui una volta per tutte: i tratti nascono con le punte arrotondate e senza
  riempimenti indesiderati.
- `width` e `height` sulla radice, se il tuo programma li scrive, non danno fastidio: l'app li
  ignora.

Dove disegnare:

- tieni tutto **fra 8 e 192**, in orizzontale e in verticale. I movimenti ciclici escono un
  po' dal disegno (il respiro lo allarga del 2,8% in altezza, un'antenna che oscilla spazza
  di lato), e il margine li tiene lontani dal bordo dell'immagine. Il saltello di fine
  sessione è un'altra cosa: solleva l'intera immagine del 5% (10 unità), più del margine, e
  va bene così. L'app non taglia il personaggio al bordo della tela, quindi il saltello sale
  semplicemente oltre per un momento;
- appoggia il personaggio **a terra intorno a y = 188**, con sotto un'ombra ovale. La nostra:

  ```xml
  <ellipse cx="106" cy="187" rx="76" ry="7" fill="#4a3a33" opacity="0.12"/>
  ```

Il file può pesare al massimo **60 KB** (61 440 byte). È un limite largo: un personaggio pesa
di solito fra 8 e 20 KB. La chiocciola completa pesa 7,5 KB scritta a mano, e circa 11 KB
dopo un salvataggio da Inkscape, che aggiunge un `id` a ogni elemento.

I commenti (`<!-- … -->`) sono benvenuti ovunque nel file: la chiocciola e il modello ne sono
pieni. L'app li butta via quando carica il personaggio (come le istruzioni di elaborazione e le
sezioni CDATA, che qui sono un errore).

### 3.2 Disegnare: forme piene, tratti robusti

Il personaggio comparirà grande (fino a 200 px nella pagina del timer, 220 px nell'anteprima) ma
anche piccolissimo: 64 px nell'elenco dei personaggi, 48 px nelle miniature delle forme.
A 64 px un'unità della tela vale un terzo di pixel: un tratto largo 3 unità diventa un pixel
scarso.

![La chiocciola a 220, 96, 64 e 48 pixel, su fondo chiaro e scuro](img/sizes.png)

Da qui le regole di disegno:

- **Forme grandi e piene.** Testa grande, occhi grandi con un riflesso bianco: è ciò che
  resta leggibile in miniatura. I dettagli fini spariscono.
- **Tratti di almeno 3 unità, meglio 4.** Nella chiocciola i contorni principali sono a 4, la
  spirale del guscio a 5, i tratti del viso fra 3 e 4,5.
- **Contorni colorati, non neri.** Un contorno nella versione scura del riempimento è più
  morbido. Vedrai fra poco che l'app sa calcolarla da sola.
- **Il viso resta libero.** Libri, tazze e altri oggetti stanno in basso o di lato.
- **Funziona su chiaro e su scuro.** L'app ha un tema chiaro e uno scuro, e l'utente può
  scegliere lo sfondo.
- **Tutto originale.** Niente ricalchi né copie di personaggi, mascotte o disegni altrui.

**Che cosa può contenere il file.** Solo forme vettoriali: `g`, `path`, `circle`, `ellipse`,
`rect`, `line`, `polyline`, `polygon`, e per le finezze `defs`, `linearGradient`,
`radialGradient`, `stop`, `clipPath`, `mask`, `use`, `symbol`, `title`, `desc`. Tutto il resto
viene rifiutato: testi (`<text>`: convertili in tracciati), immagini (`<image>`), filtri come
sfocature e ombre (`<filter>`), fogli di stile (`<style>`), script, animazioni scritte nel file,
motivi (`<pattern>`), punte di freccia (`<marker>`). Niente collegamenti verso l'esterno: un
`href` può puntare solo dentro il file (`#nome`). Niente `<!DOCTYPE>` né sezioni CDATA; la
riga `<?xml …?>` iniziale invece va bene.

C'è anche un tetto a ciò che il browser deve disegnare: **al massimo 2000 elementi**, contando
ogni copia fatta da un `<use>` (anche le copie di copie) e un `clipPath` o una `mask` di nuovo
per ogni elemento che li usa. Pochi KB di `<use>` annidati chiederebbero altrimenti milioni di
forme e bloccherebbero la pagina; per questo un riferimento che riporta a se stesso, o più di
256 livelli di elementi uno dentro l'altro, sono rifiutati. Un personaggio normale ne disegna
molto meno di 200, quindi non ci si arriva per caso.

**L'ordine conta.** In un SVG ciò che è scritto prima sta dietro. La chiocciola si costruisce
dal fondo verso il davanti: il guscio, poi le antenne, poi il corpo che copre la base di
entrambi, infine il viso.

![Tre tappe del disegno: il guscio, poi antenne e corpo, poi il viso](img/shapes.png)

A questo punto il disegno è un normale SVG, con i colori scritti come sempre. Il guscio, per
esempio:

```
<circle cx="130" cy="110" r="50" stroke-width="4" fill="#e8876a" stroke="#bd502f"/>
```

Nei prossimi passi aggiungiamo le etichette.

### 3.3 Colori: gli slot

Uno **slot** è un colore che l'utente può cambiare. Li elenchi nel manifest, ognuno con un
nome, un'etichetta e il colore predefinito. La chiocciola ne ha tre: `body` (il corpo), `shell`
(il guscio) e `accent` (gli accessori).

Nel disegno dici quali parti seguono quale slot, con due attributi:

- `data-pk-fill="slot"` per il riempimento;
- `data-pk-stroke="slot"` per il contorno.

Il guscio diventa:

```xml
<circle cx="130" cy="110" r="50" stroke-width="4" fill="#e8876a" data-pk-fill="shell" stroke="#bd502f" data-pk-stroke="shell-dark"/>
```

Nota due cose.

**Il colore normale resta.** `fill="#e8876a"` è ancora lì, accanto a `data-pk-fill`. È il
colore che si vede aprendo il file da solo, ed è obbligatorio: un elemento con `data-pk-fill`
deve avere anche un `fill` vero (non `none`), uno con `data-pk-stroke` uno `stroke` vero. Usa
il colore predefinito dello slot. Va bene sia l'attributo (`fill="#e8876a"`) sia lo stile come
lo scrive Inkscape (`style="fill:#e8876a"`).

**`shell-dark` non è nel manifest.** Da ogni slot l'app ricava tre tonalità, che puoi usare al
posto dello slot aggiungendo un suffisso al nome:

| Scrivi | Ottieni | Usalo per |
| --- | --- | --- |
| `shell` | il colore scelto dall'utente | le superfici |
| `shell-dark` | lo stesso colore, più scuro di 20 punti di luminosità e un po' meno saturo | contorni, righe, ombre |
| `shell-light` | il colore a metà strada verso il bianco | riflessi, punte, pois |
| `shell-ink` | un tono scurissimo della stessa tinta, oppure chiarissimo se contrasta di più | i tratti disegnati *sopra* quel colore: bocca, sopracciglia, contorno degli occhi |

![Quale parte della chiocciola prende quale colore, e le tonalità ricavate da ogni slot](img/slots.png)

Le tonalità si adattano da sole ai colori difficili. Guarda che cosa succede al corpo:

![La chiocciola con quattro colori del corpo: con quelli scuri i tratti del viso diventano chiari, e con quello scurissimo il contorno si schiarisce](img/recolour.png)

- con un corpo scuro (`#5a4a52`) l'inchiostro `body-ink` diventa chiaro: bocca e contorno degli
  occhi restano leggibili;
- con un corpo molto scuro (luminosità sotto il 30%, come `#2c2630`) anche `body-dark` cambia
  verso: invece di scurirsi si schiarisce di 22 punti, così il contorno non scompare.

Per questo conviene scegliere con cura il suffisso:

- contorni e dettagli della **stessa** superficie → `-dark` (o `-light`);
- tutto ciò che è disegnato **sopra** una superficie e deve leggersi sempre → `-ink` di quella
  superficie. La bocca della chiocciola sta sul corpo, quindi usa `body-ink`:

  ```xml
  <path data-pk-state="idle focus break" d="M59 143 Q66 150 73 143" stroke-width="3.5" stroke="#3c3320" data-pk-stroke="body-ink"/>
  ```

  (di `data-pk-state` parliamo fra poco). Non far passare sotto questi tratti una macchia di un
  altro slot: l'inchiostro è calcolato per un colore solo.

**Che colore scrivo nel file per le tonalità?** Per la validazione basta un colore qualsiasi.
Perché il file aperto da solo somigli a quello che si vedrà nell'app, scegli a occhio una
versione più scura o più chiara del predefinito: l'app la sostituirà comunque con quella
calcolata. I valori esatti per la chiocciola sono nella figura qui sopra.

**Colori fissi.** Ciò che *non* ha `data-pk-fill` né `data-pk-stroke` tiene il colore del file
e non cambia mai. Nella chiocciola sono fissi il bianco degli occhi, le pupille, le guance, il
riflesso sul guscio, l'ombra a terra, il vapore e le stelline. Scegli colori che stiano bene
con qualunque combinazione.

Regole da ricordare:

- i nomi degli slot sono parole minuscole (lettere e cifre) separate da trattini singoli, e
  cominciano con una lettera: `body`, `ear-inner`. Non possono finire in `-dark`, `-light` o
  `-ink`;
- ogni slot usato nel disegno deve essere nel manifest, e ogni slot del manifest deve essere
  usato almeno una volta nel disegno (anche solo con una tonalità);
- su un gruppo `<g>` il colore si eredita, come sempre in SVG; ma il colore normale va scritto
  sullo stesso elemento che porta `data-pk-fill`;
- per le sfumature, `data-pk-fill` va sui singoli `<stop>`, ognuno con il suo `stop-color`
  (dettagli nella [specifica](../character-format.md#colori)).

### 3.4 Occhi, pupille e corsa

Gli occhi sono l'unica cosa obbligatoria: **ogni personaggio deve avere almeno un occhio con
una pupilla**, anche una pianta. Un occhio è fatto così:

```xml
<g data-pk-eye="1" data-pk-eye-range="3 4.5">
  <g data-pk-blink="1">
    <ellipse cx="49" cy="124" rx="13" ry="14.5" fill="#fffdf8" stroke-width="3" stroke="#3c3320" data-pk-stroke="body-ink"/>
    <g data-pk-pupil="1">
      <circle cx="49" cy="124" r="8.5" fill="#33261f"/>
      <circle cx="46" cy="120.5" r="3" fill="#ffffff"/>
    </g>
  </g>
</g>
```

- `data-pk-eye` marca l'occhio: un elemento per ciascun occhio, mai uno dentro l'altro.
- `data-pk-pupil`, dentro l'occhio, marca la parte che si muove. Qui è un gruppo con la
  pupilla e il suo riflesso bianco: si spostano insieme.
- `data-pk-blink` riguarda le palpebre: è il prossimo passo.
- Il valore `"1"` è una convenzione. Questi tre attributi sono interruttori: conta che ci
  siano, non che cosa contengono.

**Come si muove la pupilla.** L'app sposta la pupilla dalla posizione in cui l'hai disegnata
verso il puntatore, con un movimento morbido. Più il puntatore è lontano, più la pupilla si
allontana dal centro: arriva al massimo quando il puntatore è a 90 unità di distanza o oltre.
Dopo 4 secondi senza movimenti, o quando il puntatore esce dalla finestra, lo sguardo torna al
centro; sugli schermi a tocco gli occhi guardano l'ultimo tocco per 2,5 secondi. Ogni occhio
guarda per conto suo, quindi con il puntatore in mezzo agli occhi il personaggio li incrocia.

**La corsa.** `data-pk-eye-range` dice di quanto può spostarsi la pupilla dal suo posto, al
massimo: un numero solo vale in tutte le direzioni (`"4"`), due numeri sono orizzontale e
verticale (`"3 4.5"`). Se non lo scrivi vale 4. Il massimo ammesso è 20, e almeno uno dei
numeri deve essere maggiore di zero. Usa il punto per i decimali: `4,5` verrebbe letto come due
numeri, 4 e 5.

Per scegliere la corsa in modo che la pupilla non esca mai dall'occhio:

> **corsa = raggio dell'occhio − metà dello spessore del contorno − raggio della pupilla**

![La geometria di un occhio e la corsa della pupilla; a destra la chiocciola che guarda in tre direzioni con la corsa giusta, e con una corsa troppo grande](img/eye.png)

Per la chiocciola: in orizzontale 13 − 1,5 − 8,5 = **3**, in verticale 14,5 − 1,5 − 8,5 =
**4,5**. Con una corsa troppo generosa (`"9"`, nell'ultimo riquadro) le pupille scavalcano il
contorno. In un occhio ovale la formula lascia sfiorare il contorno sulle diagonali, di una
quantità che non si vede; se vuoi stare largo, togli mezza unità.

Altrove potresti incontrare una regola più corta, *raggio dell'occhio − raggio della pupilla*.
Dimentica il contorno, che per metà sta dentro l'occhio: a fine corsa la pupilla finisce sotto
il contorno proprio di quella metà. Con un contorno sottile non si nota; la formula qui sopra
è quella esatta.

Altri consigli:

- una pupilla grande è più tenera, ma lascia meno corsa. Fra 3 e 5 unità lo sguardo si nota
  senza diventare inquietante;
- la corsa si misura dalla posizione disegnata. Se disegni la pupilla fuori centro, riduci la
  corsa di conseguenza;
- l'elemento con `data-pk-pupil` non deve avere un attributo `transform` (lo usa l'app), e
  conviene che gli occhi non stiano dentro gruppi ruotati o scalati.

### 3.5 Battito di ciglia

`data-pk-blink` marca ciò che si schiaccia quando il personaggio sbatte le palpebre: l'occhio
intero (bianco, pupilla e riflesso) o un gruppo che lo contiene. Nella chiocciola è il gruppo
subito dentro l'occhio, come hai visto sopra.

![Un battito di ciglia: l'occhio aperto, a metà, chiuso](img/blink.png)

A intervalli casuali, fra 2,5 e 6 secondi, l'app schiaccia in verticale per 200 millisecondi
tutti gli elementi `data-pk-blink`, ognuno attorno al proprio centro. L'occhio si chiude
appiattendosi, come nella figura.

- **Non disegnare una palpebra a parte.** Si schiaccerebbe lei, lasciando l'occhio aperto.
- **Un gruppo per ogni occhio.** Così ognuno si chiude attorno al proprio centro.
- Lo stesso elemento non può avere insieme `data-pk-blink` e `data-pk-pupil` (o
  `data-pk-anim`), e non deve avere un attributo `transform`.

### 3.6 Stati e oggetti di scena

Il personaggio è sempre in uno di quattro stati:

| Stato | Quando | Idee |
| --- | --- | --- |
| `idle` | il timer è fermo (anche in pausa a metà sessione) | la posa neutra |
| `focus` | una sessione di lavoro sta scorrendo | libro, computer, sopracciglia concentrate |
| `break` | una pausa sta scorrendo | tazza di tè, occhi chiusi e contenti |
| `done` | una fase è appena finita: dura qualche secondo | stelline, bocca aperta |

`data-pk-state` elenca, separati da spazi, gli stati in cui un elemento è visibile. Ciò che
non ha questo attributo si vede sempre.

![I quattro stati della chiocciola: in evidenza le sole parti che portano data-pk-state](img/states.png)

Nella chiocciola:

```xml
<g data-pk-state="idle focus done">
```

racchiude gli occhi aperti (tutti gli stati tranne la pausa), mentre

```xml
<path data-pk-state="break" display="none" d="M37 127 Q49 114 61 127 M71 127 Q83 114 95 127" stroke-width="4.5" stroke="#3c3320" data-pk-stroke="body-ink"/>
```

sono gli occhi chiusi e contenti della pausa. Allo stesso modo: le sopracciglia (`focus`), il
sorriso (`idle focus break`) e la bocca aperta (`done`), il libro (`focus`), la tazza
(`break`), le stelline (`done`).

**La regola del `display="none"`.** Il file aperto da solo deve mostrare il personaggio
nell'aspetto predefinito, in `idle`. Quindi:

- un elemento il cui elenco **non** comprende `idle` deve avere `display="none"` (va bene
  anche `style="display:none"`, come lo scrive Inkscape quando nascondi un oggetto);
- un elemento il cui elenco comprende `idle` non deve essere nascosto.

Quando carica il personaggio, l'app toglie questi `display` e da lì gestisce lei che cosa si
vede.

**Oggetti di scena.** Stanno bene fuori dal gruppo che respira, appoggiati a terra, senza
coprire il viso. Il libro della chiocciola:

```xml
<g data-pk-state="focus" display="none">
  <path d="M42 154 L66 159 L90 154 V162 H42 Z" fill="#fffdf8" stroke="#8c8279" stroke-width="3"/>
  <path d="M66 162 L42 157 V183 L66 188 Z M66 162 L90 157 V183 L66 188 Z" stroke-width="3.5" fill="#5fb3a8" data-pk-fill="accent" stroke="#3d6f69" data-pk-stroke="accent-dark"/>
</g>
```

Le pagine hanno un colore fisso, la copertina segue lo slot `accent`.

Lo stato cambia anche il ritmo di tutti i movimenti, senza che tu debba fare nulla: un po' più
svelti al lavoro, più lenti in pausa, vivaci a sessione finita, con un saltello di tutto il
personaggio (i numeri sono nel [passo 3.8](#38-movimento-agganci-e-perni)).

Il formato non obbliga a reagire a tutti gli stati, ma il repository dei personaggi sì:
`focus`, `break` e `done` devono distinguersi ciascuno da `idle` almeno per un elemento.

### 3.7 Varianti di forma e accessori

Una **variante** è una scelta fra forme: il guscio a spirale, a righe o a pois; nessun
accessorio, un cappellino o un fiocco. Ogni scelta porta due attributi, sempre in coppia:

- `data-pk-variant-group` — il nome del gruppo di scelte (`shell`, `accessory`);
- `data-pk-variant` — il nome dell'opzione (`spiral`, `stripes`, `dots`).

```xml
<g data-pk-variant-group="shell" data-pk-variant="spiral">
  <path d="M142 112 A8 8 0 0 0 126 112 A15 15 0 0 0 156 112 A22 22 0 0 0 112 112 A29 29 0 0 0 170 112" stroke-width="5" stroke="#bd502f" data-pk-stroke="shell-dark"/>
</g>
<g data-pk-variant-group="shell" data-pk-variant="stripes" display="none" clip-path="url(#shell-shape)">
  <path d="M73 140 L151 49 M91 156 L169 64 M109 171 L187 80" stroke-width="9" stroke="#bd502f" data-pk-stroke="shell-dark"/>
</g>
```

Per ogni gruppo l'app mostra **una sola** opzione: quella scelta dall'utente, oppure quella
indicata come `default` nel manifest.

![Le nove combinazioni: tre gusci per tre accessori](img/variants.png)

Le regole:

- nel file, l'opzione predefinita è visibile e tutte le altre hanno `display="none"`: è la
  stessa regola degli stati;
- ogni opzione elencata nel manifest deve esistere nel disegno, e viceversa. L'opzione
  "niente" è un gruppo vuoto:

  ```xml
  <g data-pk-variant-group="accessory" data-pk-variant="none"/>
  ```

- la stessa opzione può stare su più elementi, in punti diversi del file (il retro e il
  davanti di un orecchio, per esempio): si accendono insieme;
- varianti e stati si possono mettere uno dentro l'altro.

Consigli:

- **Due cose nello stesso punto vanno nello stesso gruppo.** Cappellino e fiocco stanno
  entrambi in cima alla testa: sono due opzioni di `accessory`, così l'utente ne sceglie una.
  Due gruppi diversi non devono mai coprirsi a vicenda.
- **Prova tutte le combinazioni**, come nella figura.
- **Metti l'accessorio dentro la parte che si muove.** Cappellino e fiocco sono dentro il
  gruppo che respira, quindi si muovono con la testa.
- **Per ritagliare una forma su un'altra usa un `clipPath`.** Le righe del guscio sono linee
  dritte tagliate sul cerchio del guscio. La forma che ritaglia si definisce una volta sola,
  dentro `<defs>` (che contiene ciò che non viene disegnato da solo), e il gruppo delle righe
  la richiama con `clip-path="url(#shell-shape)"`, come hai visto sopra:

  ```xml
  <defs>
    <clipPath id="shell-shape">
      <circle cx="130" cy="110" r="48"/>
    </clipPath>
  </defs>
  ```

  `<defs>` può stare in qualunque punto del file; per convenzione si mette in cima, subito
  dopo il tag `<svg>` di apertura, ed è lì che lo tiene la chiocciola. Gli `id` puoi usarli
  liberamente: l'app li rinomina per ogni copia del personaggio in
  pagina, quindi non entrano in conflitto.

### 3.8 Movimento: agganci e perni

`data-pk-anim` aggancia un elemento, di solito un gruppo, a uno dei sei movimenti ciclici
dell'app. Sono leggeri e uguali per tutti i personaggi, così l'insieme resta coerente.

| Valore | Che cosa fa (a timer fermo) | Durata di un ciclo | Usalo per |
| --- | --- | --- | --- |
| `breathe` | **si allarga** appena (1,2% in larghezza, 2,8% in altezza) e torna | 4 s | il corpo intero |
| `sway` | **ruota** di 2,5° a destra e a sinistra | 5 s | steli, piante |
| `bob` | **scorre** in su di 2,5 unità e ridiscende | 3,6 s | la testa |
| `wag` | **ruota** di 7° a destra e a sinistra | 2,2 s | code, ali, antenne, foglie |
| `float` | **scorre** in su di 5 unità e intanto sbiadisce un po' | 3 s | vapore, stelline, "zzz" |
| `wiggle` | sta fermo per metà ciclo, poi **ruota** in una scrollatina: 6° da una parte, 5° dall'altra, 3° indietro | 2,4 s | orecchie, zampe |

La parola in grassetto conta per il punto che segue: ciò che ruota o si allarga lo fa attorno
a un perno, a ciò che scorre il perno non serve.

Tre attributi facoltativi, validi solo sullo stesso elemento che ha `data-pk-anim`:

- `data-pk-origin="x y"` — il **perno** attorno a cui l'elemento ruota o si allarga, in unità
  della tela. Conta per `breathe`, `sway`, `wag` e `wiggle`; `bob` e `float` scorrono
  soltanto, quindi per loro non cambia nulla;
- `data-pk-speed="n"` — la velocità, da 0,25 a 4: con 2 il ciclo dura la metà, con 0,5 il
  doppio;
- `data-pk-phase="n"` — da 0 a 1: sposta l'inizio del ciclo. Serve a non far muovere
  all'unisono due elementi uguali.

Nella chiocciola respira tutto l'animale, le antenne oscillano, il vapore e le stelline
fluttuano:

```xml
<g data-pk-anim="wag" data-pk-origin="52 94" data-pk-speed="0.6">
  <path d="M52 94 C50 82 46 72 44 64" stroke-width="5" stroke="#d9af58" data-pk-stroke="body-dark"/>
  <circle cx="43" cy="60" r="7" stroke-width="3.5" fill="#f3d9a4" data-pk-fill="body" stroke="#d9af58" data-pk-stroke="body-dark"/>
</g>
<g data-pk-anim="wag" data-pk-origin="80 94" data-pk-speed="0.6" data-pk-phase="0.5">
```

![Tre movimenti: le antenne che ruotano attorno al loro perno, il perno predefinito del respiro, il vapore con due fasi diverse](img/motion.png)

**Il perno.** Se non scrivi `data-pk-origin`, il perno è il centro del lato inferiore del
riquadro che contiene l'elemento (al centro della figura, quello del respiro). Va bene per
ciò che sta in piedi da solo, appoggiato a terra: un corpo che respira, una pianta che
ondeggia dal suo vaso. Per ciò che è *attaccato* a qualcosa, indica tu il punto di attacco:
le antenne della chiocciola ruotano attorno al punto in cui escono dalla testa, `52 94` e
`80 94`. Senza `data-pk-origin` la sinistra ruoterebbe attorno a `44 94`, otto unità più in
là, e la base scivolerebbe sulla testa; per una coda attaccata di lato l'errore sarebbe ben
più vistoso.

**I tre movimenti che ruotano (`sway`, `wag` e `wiggle`) funzionano tutti così.** Un orecchio
agganciato a `wiggle` senza perno si scrolla attorno al centro del proprio lato inferiore,
non attorno al punto in cui si attacca alla testa; una foglia agganciata a `sway` fa lo
stesso. Quindi: **quando una parte che ruota è attaccata a qualcosa, scrivi sempre il suo
`data-pk-origin`**, qualunque dei tre usi.

**Velocità e fase.** Le antenne vanno a 0,6 (un'oscillazione pigra) e la seconda ha fase 0,5:
quando una va a destra l'altra va a sinistra. I due fili di vapore sono sfasati allo stesso
modo, come si vede a destra nella figura: uno è in basso e pieno, l'altro è già salito e
sbiadito.

**Che cosa cambia con lo stato:**

| Stato | Effetto sui movimenti |
| --- | --- |
| `idle` | le durate della tabella |
| `focus` | tutto un po' più svelto (durate × 0,85). `bob` diventa un piccolo cenno verso il basso, ogni 1,2 s; `wiggle` un battere veloce su e giù, ogni 0,46 s, come zampe su una tastiera |
| `break` | tutto più lento (durate × 1,6) |
| `done` | tutto più vivace (durate × 0,6) e un saltello dell'intero personaggio, una volta sola |

Regole:

- un elemento con `data-pk-anim`, `data-pk-blink` o `data-pk-pupil` **non deve avere un
  attributo `transform`**: lo sovrascriverebbe l'app. Disegnalo già al suo posto;
- un elemento può avere **uno solo** di questi tre ruoli. Si possono però mettere uno dentro
  l'altro: le antenne (`wag`) stanno dentro il corpo che respira (`breathe`);
- un elemento con `data-pk-origin` non può stare dentro un gruppo che ha un attributo
  `transform`: il perno finirebbe in un punto diverso da quello disegnato;
- la radice `<svg>` non può avere `data-pk-anim`.

**Animazioni ridotte.** Se l'utente o il sistema chiedono meno movimento, non parte nessun
ciclo, le palpebre non battono e le pupille restano al centro. Colori, varianti e pose
funzionano come sempre. Lo stesso vale per le miniature, che sono sempre ferme.

### 3.9 Il manifest, campo per campo

Ecco il `manifest.json` della chiocciola:

```json
{
  "pkc": 1,
  "id": "snail",
  "name": "Chiocciola",
  "kind": "animal",
  "author": "Alain Martini",
  "license": "CC-BY-4.0",
  "colors": [
    { "slot": "body", "label": "Corpo", "default": "#f3d9a4", "presets": ["#f3d9a4", "#cfe6b0", "#f6c9c0", "#cfc6e3", "#5a4a52"] },
    { "slot": "shell", "label": "Guscio", "default": "#e8876a", "presets": ["#e8876a", "#6fb7b0", "#b79ddb", "#f2c14e", "#f29cb0"] },
    { "slot": "accent", "label": "Accessori", "default": "#5fb3a8", "presets": ["#5fb3a8", "#e8826f", "#f2b84b", "#7f9be0", "#b48ad6"] }
  ],
  "variants": [
    {
      "group": "shell",
      "label": "Guscio",
      "default": "spiral",
      "options": [
        { "id": "spiral", "label": "A spirale" },
        { "id": "stripes", "label": "A righe" },
        { "id": "dots", "label": "A pois" }
      ]
    },
    {
      "group": "accessory",
      "label": "Accessorio",
      "default": "none",
      "options": [
        { "id": "none", "label": "Nessuno" },
        { "id": "hat", "label": "Cappellino" },
        { "id": "bow", "label": "Fiocco" }
      ]
    }
  ]
}
```

| Campo | Che cosa metterci |
| --- | --- |
| `pkc` | Sempre il numero `1` (senza virgolette): la versione del formato. |
| `id` | Il nome tecnico: minuscole, cifre e trattini, con una lettera all'inizio. Nel repository dei personaggi deve essere uguale al nome della cartella, lungo da 2 a 32 caratteri e diverso dai dieci personaggi inclusi nell'app (`cat`, `dog`, `bunny`, `fox`, `bear`, `penguin`, `cactus`, `sprout`, `sunflower`, `tomato`). |
| `name` | Il nome che l'utente legge. |
| `kind` | `"animal"` oppure `"plant"`, nient'altro. Le piante e i funghi sono `"plant"`, tutto il resto è `"animal"` (vedi sotto). |
| `author` | Il nome con cui vuoi essere citato; va bene anche uno pseudonimo. Compare nei crediti dell'app. |
| `license` | La licenza del disegno. Per i personaggi della comunità è `"CC-BY-4.0"`, scritto così. |
| `colors` | L'elenco degli slot. Può essere vuoto (`[]`) per il formato; il repository dei personaggi ne chiede almeno uno. |
| `colors[].slot` | Il nome dello slot, quello che usi in `data-pk-fill` e `data-pk-stroke`. |
| `colors[].label` | L'etichetta che l'utente legge accanto ai campioni di colore. |
| `colors[].default` | Il colore predefinito, nella forma `#rrggbb` con sei cifre (`#fd9` non è ammesso). |
| `colors[].presets` | Facoltativo: i colori proposti come campioni, tutti `#rrggbb`. Il predefinito viene sempre proposto per primo, e l'utente può comunque scegliere un colore libero. Fra i campioni metti almeno un colore molto chiaro e uno molto scuro: sono quelli che mettono alla prova il disegno. |
| `variants` | L'elenco dei gruppi di forme. Può essere vuoto. |
| `variants[].group` | Il nome del gruppo, quello di `data-pk-variant-group`. Stesse regole dei nomi degli slot. |
| `variants[].label` | L'etichetta del gruppo. |
| `variants[].default` | L'opzione mostrata se l'utente non sceglie: deve essere uno degli `id` qui sotto. |
| `variants[].options` | Almeno due opzioni, ognuna con un `id` (quello di `data-pk-variant`) e una `label`. |

**Animale o pianta?** `kind` ha solo questi due valori, e ogni personaggio deve averne uno. Le
piante e i funghi sono `"plant"`: un cactus, un pomodoro, un fungo (quello del repository dei
personaggi è una `"plant"`). Tutto il resto è `"animal"`: gli animali, le creature
immaginarie, e anche gli oggetti con una faccia, come una nuvola, una teiera o un fantasmino.
Nel disegno non cambia nulla: le regole sono le stesse, occhi compresi. L'app mostra il tipo
quando qualcuno aggiunge il personaggio, e lo usa per dividere i suoi dieci personaggi
inclusi in *Animali* e *Piante*; quelli aggiunti dalle persone hanno un gruppo a parte,
*Aggiunti*, qualunque sia il loro tipo.

**In che lingua scrivo nomi ed etichette?** Il formato prevede **un solo testo** per `name` e
per ogni `label`: non ci sono campi per le traduzioni, e il repository dei personaggi rifiuta i
campi che non conosce. L'app mostra questi testi esattamente come li hai scritti, in qualunque
lingua sia l'interfaccia. Bisogna quindi sceglierne una. **Italiano e inglese sono entrambi
benvenuti: scrivi nella lingua che conosci meglio**, e usa la stessa per tutti i testi del
personaggio. I dieci personaggi inclusi sono in italiano, e così la chiocciola qui sopra. Il
modello arriva con una sola etichetta, in italiano, `"Corpo"`: `npm run new` scrive invece
`"Body"` se aggiungi `--lang en`. Tieni
i testi brevi (una o due parole; il repository ne accetta al massimo 60 caratteri).

**I nomi tecnici restano.** Le scelte dell'utente sono salvate con i nomi di slot, gruppi e
opzioni. Se dopo la pubblicazione rinomini `shell` in `guscio`, chi aveva personalizzato la
chiocciola ritrova i colori predefiniti. Etichette e colori predefiniti puoi cambiarli quando
vuoi; gli `id`, meglio di no.

---

## 4. Note sugli strumenti: Inkscape e Figma

Ogni indicazione qui sotto è marcata:

- **[verificato]** — l'abbiamo provato noi, con Inkscape 1.3 su Windows e con il validatore
  dell'app. Le prove su Inkscape sono fatte dalla riga di comando, che usa lo stesso
  salvataggio e le stesse operazioni dell'interfaccia; i nomi di menu e le scorciatoie sono
  letti dai file dell'installazione in italiano.
- **[non verificato]** — è l'indicazione che ci aspettiamo sia giusta, ma non l'abbiamo
  provata di persona: prendila come una traccia e controlla il risultato con il validatore.

### Inkscape

**Partire**

- **[verificato]** Il modo più semplice è aprire in Inkscape il `character.svg` del modello (o
  quello della chiocciola) e disegnarci sopra: la tela è già giusta. Aprendo e risalvando il
  file come *SVG puro*, `viewBox`, `data-pk="1"` e tutti gli attributi `data-pk-…` restano al
  loro posto.
- **[non verificato]** Se parti da un documento nuovo, in *File → Proprietà del documento…*
  (Ctrl+Maiusc+D) imposta larghezza e altezza a 200 px e la scala a 1, in modo che il `viewBox`
  sia `0 0 200 200`. Il nome del menu e la scorciatoia sono verificati, i campi della finestra
  no: a file salvato, controlla la prima riga.

**Aggiungere gli attributi `data-pk-…`**

- **[non verificato]** Apri *Modifica → Editore XML…* (Ctrl+Maiusc+X), seleziona l'oggetto nel
  disegno e aggiungi nel pannello un attributo con nome (per esempio `data-pk-fill`) e valore
  (`shell`). Per gli attributi interruttore il valore è `1`. Menu e scorciatoia sono
  verificati, i clic dentro il pannello no.
- **[verificato]** Per raggruppare, *Oggetto → Raggruppa* (Ctrl+G): crea un `<g>` attorno
  agli oggetti selezionati. Gli attributi che riguardano un insieme di forme (un occhio,
  un'antenna, una variante) vanno sul gruppo.
- In alternativa puoi aggiungere gli attributi con un editor di testo, a file salvato. È
  spesso più rapido.

**Che cosa scrive Inkscape, e che cosa ne pensa il formato**

- **[verificato]** I colori cambiati in Inkscape finiscono in `style="fill:#…"`. Va bene: lo
  stile vale come colore normale e, se ci sono entrambi, vince sull'attributo.
- **[verificato]** Nascondere un oggetto scrive `style="display:none"`, che il formato accetta
  al posto di `display="none"`. Rendere visibile un oggetto che aveva `display="none"` lo
  trasforma in `display="inline"`, accettato anche questo. (La prova è fatta con i comandi
  "nascondi" e "mostra"; l'icona dell'occhio in *Oggetto → Livelli e Oggetti…*,
  Ctrl+Maiusc+L, dovrebbe fare lo stesso ma non l'abbiamo cliccata.) Ricorda di lasciare
  visibile solo l'aspetto predefinito prima di salvare.
- **[verificato]** Inkscape aggiunge un `id` a ogni elemento. Sono innocui.
- **[verificato]** **Spostare un gruppo aggiunge `transform="translate(…)"` al gruppo.** Su un
  gruppo con `data-pk-anim`, `data-pk-blink` o `data-pk-pupil` è un errore, e in più
  `data-pk-origin` non si sposta insieme al disegno. Spostare un singolo tracciato o un
  cerchio, invece, ne riscrive le coordinate senza aggiungere `transform` (con le preferenze
  predefinite). Ruotare un cerchio lascia `transform="rotate(…)"`.
- **[non verificato]** Per spostare una parte animata, quindi, entra nel gruppo (doppio clic)
  e sposta le forme che contiene, non il gruppo. Poi correggi a mano `data-pk-origin`.

**Che cosa spegnere**

- **[verificato]** Niente testi, immagini incorporate, filtri (sfocature, ombre), motivi di
  riempimento, punte di freccia sui tracciati: il validatore rifiuta `<text>`, `<image>`,
  `<filter>`, `<pattern>` e `<marker>`. Le sfumature lineari e radiali sono ammesse.
- **[verificato]** I testi si convertono con *Tracciato → Da oggetto a tracciato*
  (Ctrl+Maiusc+C): al posto di `<text>` resta un tracciato.
- **[non verificato]** I filtri si tolgono con *Filtri → Rimuovi filtri*. Il nome del menu è
  verificato, l'esito no: quando l'abbiamo provato dalla riga di comando il filtro è rimasto
  nel file. Dopo averne tolto uno, controlla con il validatore che non resti alcun `<filter>`;
  *File → Pulisci documento* elimina le definizioni che nessun oggetto usa più (questo è
  **[verificato]**). Attenzione anche al cursore della sfocatura nel pannello *Riempimento e
  Contorni*: crea un filtro.

**Salvare**

- **[verificato]** Salva come **SVG puro** (*File → Salva come…*, tipo "SVG puro (\*.svg)").
  Il file che ne esce è valido così com'è, compresa la riga `<?xml …?>` iniziale.
- **[verificato]** Non salvare come "Inkscape SVG": aggiunge un elemento privato e il
  validatore risponde `svg: element <sodipodi:namedview> is not allowed`.
- **[verificato]** **Non usare "SVG ottimizzato".** Con le opzioni predefinite fa due danni:
  - sposta i colori comuni a più forme sul gruppo che le contiene, e per ogni forma rimasta
    senza colore il validatore risponde
    `needs a plain fill color (attribute or inline style) as its standalone color`;
  - elimina il gruppo vuoto dell'opzione "niente", e il validatore risponde
    `manifest: variant "accessory/none" has no element in the SVG (use an empty <g> for "nothing")`.

  I colori vengono spostati anche disattivando "Unisci i gruppi" e "Crea gruppi per attributi
  simili".

### Figma

Non abbiamo Figma a disposizione: **tutte le indicazioni sui suoi menu sono [non verificato]**.

- **[non verificato]** Disegna in un frame di 200 × 200 e dai ai livelli nomi parlanti
  (`eye-left`, `pupil-left`, `antenna-right`).
- **[non verificato]** Niente effetti (ombre, sfocature) né riempimenti con immagini; converti
  i testi in contorni.
- **[non verificato]** Esporta il frame in SVG attivando, fra le opzioni di esportazione,
  quella che include l'attributo `id`: i nomi dei livelli diventano `id` e nel file ritrovi
  subito gli elementi.
- **[non verificato]** Figma non scrive attributi personalizzati. Gli attributi `data-pk-…`
  si aggiungono **dopo**, aprendo il file esportato in un editor di testo.

Che cosa fare a mano sul file esportato, qualunque sia il programma:

1. sulla radice `<svg>` aggiungi `data-pk="1"` e controlla che ci sia `viewBox="0 0 200 200"`;
2. sugli elementi giusti aggiungi `data-pk-fill`, `data-pk-stroke`, `data-pk-eye` e gli altri,
   aiutandoti con gli `id`;
3. aggiungi `display="none"` agli stati senza `idle` e alle varianti non predefinite;
4. se una parte che deve muoversi è stata esportata con un attributo `transform`, o se una
   parte con `data-pk-origin` sta dentro un gruppo con `transform`, ridisegnala al suo posto
   (o togli il `transform` correggendo le coordinate).

**[verificato]** Su un file scritto a mano che imita la busta di un'esportazione di questo
tipo (`width` e `height` sulla radice, un gruppo con `id` e `clip-path`, un `clipPath` con un
rettangolo in `<defs>`) il validatore non ha nulla da dire: `width`, `height`, `id`,
`clipPath` e maschere possono restare. Se invece quel gruppo esterno porta un `transform`, le
parti con `data-pk-origin` vengono rifiutate.

---

## 5. Provare il personaggio

### Da solo, nel browser

Trascina `character.svg` in una scheda del browser. Devi vedere il personaggio fermo,
nell'aspetto predefinito: colori predefiniti, varianti predefinite, posa `idle`. Se compaiono
insieme la tazza, il libro e le stelline, manca qualche `display="none"`.

### Con gli strumenti del repository dei personaggi

Il repository [pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters)
contiene gli strumenti che controllano un personaggio e ne preparano i file. Servono
[Node.js](https://nodejs.org) (versione 20 o successiva) e git. Da un terminale:

```
git clone https://github.com/inalto/pomodoro-paws-characters.git
cd pomodoro-paws-characters
npm ci
npm run new -- snail --name "Chiocciola" --author "Ada Verdi"
```

`npm ci` installa gli strumenti esattamente nelle versioni fissate dal repository (funziona
anche `npm install`). L'ultimo comando crea `characters/snail/` con i due file del modello,
già compilati con `id`, nome e autore: al posto di `snail`, `Chiocciola` e `Ada Verdi` metti
i tuoi. Aggiungi `--kind plant` per una pianta o un fungo. Disegna lì dentro,
poi (sempre con il tuo `id` al posto di `snail`):

| Comando | Che cosa fa |
| --- | --- |
| `npm run validate -- snail` | Controlla `characters/snail/` e stampa l'elenco dei problemi, uno per riga. Senza nome controlla tutti i personaggi. |
| `npm run preview` | Scrive `previews/snail.svg` (l'aspetto predefinito) e `previews/snail.sheet.svg`, una tavola con le dimensioni, i quattro stati, ogni variante, altri colori e un primo piano degli occhi con le pupille a fine corsa e a metà battito. Sono immagini ferme: aprile nel browser. |
| `npm run bundle` | Scrive `bundles/snail.pkc.json`, il file unico da dare all'app. |
| `npm run build` | Fa le due cose precedenti in un colpo. |
| `npm run play -- snail` | Scrive `play/snail.html`, una pagina in cui il personaggio **si muove** come nell'app: respira, sbatte le palpebre e segue il puntatore con lo sguardo, con i pulsanti per i quattro stati, ogni forma, i colori, le dimensioni e un fondo scuro. Aprila nel browser. Non usa la rete, e la cartella `play/` è solo tua: Git la ignora. |

`preview`, `bundle` e `play` non scrivono nulla finché `validate` segnala problemi. Gli strumenti
parlano inglese: lo sono i messaggi di `validate`, spiegati [più sotto](#gli-errori-più-comuni)
uno per uno, e le poche scritte della tavola e della pagina di `play` (*light background* è
il fondo chiaro, *dark background* quello scuro, *other colors* gli altri colori).

**Una cartella da un'altra parte.** `validate` accetta anche il percorso di una cartella
fuori da `characters/`, ma le regole del repository valgono lo stesso: la cartella deve
**chiamarsi come l'`id`** e contenere **esattamente i due file**, `character.svg` e
`manifest.json`, senza nient'altro accanto. La chiocciola di questa guida è tenuta così,
quindi dal repository dei personaggi questo comando passa:

```
npm run validate -- ../pomodoro-paws/docs/guide/img/snail
```

(con il percorso in cui hai la tua copia del repository dell'app). Una cartella chiamata
`test` con un manifest che dice `"id": "snail"` fallisce con
`manifest.id: must be "test", the name of the folder`, e fallisce anche se nella cartella c'è
un terzo file.

### Dentro l'app

La pagina scritta da `npm run play` è una sala prove; il palco è l'app, e l'ultimo controllo
si fa lì. I nomi qui sotto sono quelli che leggi sullo schermo.

1. In Pomodoro Paws apri **Personalizza**: sotto l'elenco dei personaggi c'è il pulsante
   **Aggiungi personaggio**. Premilo.
2. Scegli il file `.pkc.json`, oppure seleziona insieme i due file sciolti, `character.svg` e
   `manifest.json`.
3. L'app controlla il personaggio e te lo mostra con nome, tipo, autore, licenza e
   identificativo. Premi **Aggiungi**. Se qualcosa non va compare *Questo personaggio non può
   essere aggiunto* con l'elenco dei problemi, gli stessi messaggi di `npm run validate`, e non
   viene salvato nulla.
4. Il personaggio entra nell'elenco, nel gruppo **Aggiunti**: selezionalo lì. Sotto
   l'elenco compare «Aggiunti: n di 24».

Mentre disegni, aggiungi di nuovo il personaggio dopo ogni modifica: quando ce n'è già uno
con lo stesso `id` il pulsante diventa **Sostituisci**, e il file nuovo prende il posto del
vecchio. Un `id` che appartiene a uno dei dieci personaggi inclusi viene rifiutato. L'app tiene
al massimo **24** personaggi aggiunti: arrivati a 24 bisogna toglierne uno (la piccola **×**
sulla sua scheda, poi *Rimuovi*) prima di aggiungerne un altro, ma sostituirne uno si può
sempre.

**Esportare.** La strada inversa è **Esporta personaggio**, più in basso nella stessa pagina,
nella scheda col nome del personaggio scelto. Salva un file `<id>.pkc.json` di quel
personaggio, incluso o aggiunto: **Originale**, com'è stato disegnato, oppure **Con le mie
personalizzazioni**, con i colori e le forme che hai scelto come predefiniti. Per un
personaggio incluso l'identificativo prende un suffisso modificabile (`cat` diventa
`cat-mio`), così la copia si può aggiungere accanto all'originale; autore e licenza restano
quelli di chi l'ha disegnato. Il file si riaggiunge senza errori, ed è comodo per provare un
personaggio su un altro computer o per passarlo a qualcuno.

Il file `.pkc.json` è semplicemente la scheda e il disegno in un unico file di testo, al
massimo di 80 KB:

```
{
  "pkc": 1,
  "manifest": { …il contenuto di manifest.json… },
  "svg": "<svg …>…</svg>"
}
```

Lo prepara `npm run bundle`; quello della chiocciola è
[img/snail.pkc.json](img/snail.pkc.json), se vuoi provare subito.

### Che cosa guardare

- **Tutti e quattro gli stati.** La pagina di `npm run play` ha un pulsante per ciascuno;
  nell'app, l'anteprima di *Personalizza* permette di passare da uno all'altro senza
  aspettare il timer.
- **Ogni combinazione di varianti**, anche quelle che non ti piacciono.
- **Colori estremi** in ogni slot: bianco, nero, un colore molto saturo. I tratti del viso
  si leggono ancora? I contorni si vedono?
- **In piccolo.** L'elenco dei personaggi lo mostra a 64 px, le miniature delle forme a 48.
- **Tema chiaro e tema scuro.**
- **Lo sguardo.** Muovi il puntatore tutto intorno: le pupille restano dentro gli occhi? La
  tavola di anteprima mostra la stessa cosa da ferma, nella riga *Eyes*.
- **I perni.** Antenne, code, orecchie e ali ruotano attorno al punto in cui sono
  attaccate?
- **Animazioni ridotte** (*Impostazioni → Animazioni → Ridotte*): la posa resta sensata anche
  da ferma?

---

## 6. Prima di condividere

### La lista di controllo

- [ ] La prima riga ha `viewBox="0 0 200 200"` e `data-pk="1"`.
- [ ] Il disegno sta fra 8 e 192 e appoggia a terra intorno a y = 188.
- [ ] `character.svg` pesa meno di 60 KB, disegna meno di 2000 elementi (`<use>` compresi) e non
      contiene testi, immagini, filtri, stili o collegamenti esterni.
- [ ] I tratti sono larghi almeno 3 unità e il personaggio si riconosce a 48 px.
- [ ] Ogni elemento con `data-pk-fill` o `data-pk-stroke` ha anche il suo colore normale.
- [ ] Ogni slot del manifest è usato nel disegno, e viceversa.
- [ ] Bocca, sopracciglia e contorno degli occhi usano l'`-ink` della superficie su cui stanno.
- [ ] C'è almeno un occhio con la sua pupilla, e la corsa tiene la pupilla dentro l'occhio.
- [ ] `focus`, `break` e `done` hanno ciascuno qualcosa che li distingue da `idle`.
- [ ] Tutto ciò che non fa parte dell'aspetto predefinito ha `display="none"`; il resto no.
- [ ] Ogni opzione del manifest esiste nel disegno, compresa "niente" (un gruppo vuoto).
- [ ] Nessun `transform` sugli elementi con `data-pk-anim`, `data-pk-blink`, `data-pk-pupil`.
- [ ] Ogni parte attaccata che ruota (`sway`, `wag` o `wiggle`) ha il suo `data-pk-origin`.
- [ ] Nel manifest: `id` uguale al nome della cartella, il tuo nome in `author`,
      `"license": "CC-BY-4.0"`.
- [ ] Il disegno è tuo e originale.
- [ ] `npm run validate` non segnala problemi.

### Gli errori più comuni

Il validatore parla inglese. Questi sono i suoi messaggi veri, ottenuti rompendo apposta la
chiocciola in un punto alla volta, con che cosa vogliono dire e come si rimedia. Nei messaggi
l'elemento è indicato con il suo nome, il suo `id` se ne ha uno (Inkscape ne dà uno a ogni
elemento) e i suoi attributi `data-pk-…`, per aiutarti a trovarlo. Gli strumenti scrivono in
inglese americano: "color", non "colour".

**La radice e il file**

| Messaggio | Che cosa è successo | Rimedio |
| --- | --- | --- |
| `svg: root must carry data-pk="1"` | Manca l'attributo sulla radice. | Aggiungi `data-pk="1"` al tag `<svg>`. |
| `svg: root viewBox must be "0 0 200 200"` | La tela ha un'altra misura (spesso un foglio A4 in millimetri). | Imposta il documento a 200 × 200 e riposiziona il disegno. |
| `svg: element <text> is not allowed` | C'è un elemento fuori dall'elenco: capita anche con `<image>`, `<filter>`, `<style>`, `<metadata>`, `<pattern>`, `<marker>`, `<sodipodi:namedview>`. | Converti i testi in tracciati, togli filtri e immagini, salva come SVG puro. |
| `svg: attribute href on <use> is not allowed (event handler or external reference)` | Un collegamento porta fuori dal file, oppure c'è un attributo `on…`. | Tieni solo riferimenti interni (`#nome`). |
| `svg: file is 68520 bytes, the limit is 61440` | Il file supera i 60 KB. | Semplifica i tracciati, riduci i decimali. |
| `svg: draws more than 2000 elements once every <use> copy and clip-path/mask reference is counted` | Con tutte le copie fatte dai `<use>`, e con un `clipPath` o una `mask` contati di nuovo per ogni elemento che li usa, il disegno supera i 2000 elementi. | Usa meno copie annidate; un clip condiviso da molte forme, se è grande, va semplificato. |
| `svg: a <use>, clip-path or mask reference leads back to itself` | Un `<use>`, un `clip-path` o una `mask` puntano a un elemento che a sua volta, direttamente o no, li contiene. | Togli il giro: un riferimento deve puntare a qualcosa che non lo richiama. |
| `svg: elements are nested more than 256 levels deep` | Troppi gruppi uno dentro l'altro. | Appiattisci i gruppi inutili. |
| `svg: not a well-formed SVG document with an <svg> root` | Il file non è XML valido (un tag non chiuso, una virgoletta mancante). | Riaprilo nel programma di disegno e salvalo di nuovo, o cerca l'errore nell'editor di testo. |

**Colori**

| Messaggio | Che cosa è successo | Rimedio |
| --- | --- | --- |
| `svg: color slot "guscio" is used but not declared in manifest.colors` | Il disegno usa uno slot che il manifest non elenca (spesso un errore di battitura). | Correggi il nome, o aggiungi lo slot al manifest. |
| `manifest: color slot "eyes" is never used in the SVG` | Il manifest elenca uno slot che nessun elemento usa. | Usalo nel disegno o toglilo dal manifest. |
| `svg: <circle data-pk-fill="shell" data-pk-stroke="shell-dark"> needs a plain fill color (attribute or inline style) as its standalone color` | L'elemento ha `data-pk-fill` ma non un `fill` vero (manca, è `none`, o è finito sul gruppo). | Scrivi il colore predefinito in `fill` sullo stesso elemento. Lo stesso vale per `stroke`. |
| `svg: data-pk-fill="Shell" is not a valid slot name` | Maiuscole, spazi o caratteri strani nel nome. | Solo minuscole, cifre e trattini. |
| `manifest.colors[0].default: must be a #rrggbb color` | Un colore del manifest non ha sei cifre (`#fd9`, `red`). | Scrivilo per esteso: `#ffdd99`. |
| `manifest.colors[3].slot: "shell-dark" ends with a reserved shade suffix (-dark, -light, -ink)` | Uno slot ha il nome di una tonalità. | Rinominalo: le tonalità le crea l'app. |

**Stati e varianti**

| Messaggio | Che cosa è successo | Rimedio |
| --- | --- | --- |
| `svg: <path data-pk-state="break" data-pk-stroke="body-ink"> is not part of the default idle look, so it needs display="none"` | Uno stato senza `idle`, o una variante non predefinita, è visibile nel file. | Aggiungi `display="none"`. |
| `svg: <g data-pk-variant-group="shell" data-pk-variant="spiral"> is part of the default idle look, so it must not be hidden` | Il contrario: è nascosto qualcosa che fa parte dell'aspetto predefinito. | Togli `display="none"` (o rendilo visibile nel programma di disegno). |
| `svg: data-pk-state="idle work done" must list one or more of: idle, focus, break, done` | Un nome di stato non esiste. | Usa solo i quattro stati. |
| `svg: <g data-pk-variant="hat"> needs both data-pk-variant-group and data-pk-variant` | Manca uno dei due attributi della coppia. | Aggiungi l'altro. |
| `manifest: variant "accessory/none" has no element in the SVG (use an empty <g> for "nothing")` | Un'opzione del manifest non c'è nel disegno. Tipico dell'opzione "niente", o dopo un salvataggio "ottimizzato". | Aggiungi un `<g>` vuoto con i due attributi. |
| `svg: variant "accessory/tie" is not an option in manifest.variants` | Il disegno ha un'opzione che il manifest non elenca. | Aggiungila al manifest o correggi il nome. |
| `manifest.variants[0].default: must be one of the option ids` | Il `default` del gruppo non è fra le sue opzioni. | Correggilo. |

**Occhi**

| Messaggio | Che cosa è successo | Rimedio |
| --- | --- | --- |
| `svg: at least one data-pk-eye with a data-pk-pupil inside is required` | Non c'è nessun occhio completo. Per le piante il messaggio è `svg: a plant needs a face too: at least one data-pk-eye with a data-pk-pupil inside`. | Aggiungi un occhio con la sua pupilla. |
| `svg: <g data-pk-eye="1" data-pk-eye-range="3 4.5"> has no data-pk-pupil element inside` | Un occhio senza pupilla. | Metti `data-pk-pupil` sulla pupilla, dentro l'occhio. |
| `svg: <g data-pk-pupil="1"> must be inside a data-pk-eye element` | Una pupilla fuori da ogni occhio. | Spostala dentro, o metti `data-pk-eye` sul gruppo che la contiene. |
| `svg: data-pk-eye-range on <g data-pk-eye="1" data-pk-eye-range="3 4,5"> must be one or two numbers between 0 and 20` | La corsa ha un valore non valido: qui una virgola decimale, letta come terzo numero. | Uno o due numeri, con il punto decimale, non tutti a zero. |

**Movimento**

| Messaggio | Che cosa è successo | Rimedio |
| --- | --- | --- |
| `svg: <g data-pk-anim="wag" data-pk-origin="52 94" data-pk-speed="0.6"> is moved by the engine, so it cannot have a transform attribute (draw it at its final coordinates; a transformed <g> around it works only without data-pk-origin)` | Un elemento con `data-pk-anim`, `data-pk-blink` o `data-pk-pupil` ha un `transform`. Tipico dopo aver spostato un gruppo in Inkscape. | Togli il `transform` e sposta le forme dentro il gruppo. |
| `svg: <g data-pk-anim="wag" data-pk-origin="52 94" data-pk-speed="0.6"> has data-pk-origin but sits inside <g>, which has a transform: the origin would not be in viewBox units (remove the transform from the ancestors, or bake it into the shapes)` | Un gruppo più esterno ha un `transform`. | Togli il `transform` da quel gruppo. |
| `svg: <g data-pk-blink="1" data-pk-anim="bob"> can be only one of data-pk-anim, data-pk-blink, data-pk-pupil` | Due ruoli sullo stesso elemento. | Usa due gruppi, uno dentro l'altro. |
| `svg: <g data-pk-origin="52 94" data-pk-speed="0.6"> has data-pk-origin/speed/phase without data-pk-anim` | Perno, velocità o fase senza un movimento. | Aggiungi `data-pk-anim`, o togli gli altri. |
| `svg: data-pk-anim="jump" must be one of: breathe, sway, bob, wag, float, wiggle` | Un movimento che non esiste. | Scegline uno dei sei. |
| `svg: data-pk-speed="6" must be a number between 0.25 and 4` | Velocità fuori misura. Analogo per `data-pk-phase` (fra 0 e 1) e `data-pk-origin` (due numeri). | Correggi il valore. |

**Manifest**

| Messaggio | Che cosa è successo | Rimedio |
| --- | --- | --- |
| `manifest.id: must be lower-case letters, digits and dashes, starting with a letter` | L'`id` ha maiuscole, spazi o comincia con una cifra. | Per esempio `my-snail`. |
| `manifest.author: required` | Manca un campo obbligatorio (vale anche per `name`, `license` e ogni `label`). | Compilalo. |
| `manifest.kind: must be "animal" or "plant"` | Un tipo che non esiste. | Scegli uno dei due. |
| `manifest.pkc: must be 1` | `pkc` manca o è scritto fra virgolette. | Scrivi `"pkc": 1`. |

Il repository dei personaggi aggiunge qualche controllo suo (la licenza, il nome della
cartella, una reazione per ogni stato, nessun campo sconosciuto nel manifest): i suoi messaggi
dicono da soli che cosa manca.

### La licenza: CC BY 4.0

I personaggi della comunità sono pubblicati con licenza
[Creative Commons Attribuzione 4.0 Internazionale](https://creativecommons.org/licenses/by/4.0/deed.it)
(CC BY 4.0). Per te che disegni significa:

- **resti l'autore** e conservi i tuoi diritti. Puoi usare il tuo disegno altrove come
  vuoi, anche con altre licenze;
- **chiunque può** copiare, ridistribuire e modificare il personaggio, anche a scopo
  commerciale, **a patto di citarti**: indicare il tuo nome, la licenza e se ha fatto
  modifiche;
- **l'app ti cita**: il nome che scrivi in `author` compare nei crediti di Pomodoro Paws,
  accanto al nome del personaggio e alla licenza;
- **non si torna indietro**: puoi smettere di distribuire il disegno, ma chi l'ha già ricevuto
  con questa licenza può continuare a usarlo;
- **deve essere tuo**: pubblicando dichiari che il disegno è opera tua e originale. Non
  ricalcare e non copiare personaggi, mascotte o disegni esistenti, nemmeno quelli di altre
  app.

Nel manifest si scrive `"license": "CC-BY-4.0"`. Il codice del repository dei personaggi è
invece sotto licenza MIT, come l'app e i suoi dieci personaggi inclusi. Questo è un riassunto,
non un parere legale: fa fede il
[testo della licenza](https://creativecommons.org/licenses/by/4.0/legalcode.it).

### Proporre il personaggio

I personaggi della comunità vivono in
[github.com/inalto/pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters).
Per proporre il tuo serve un account GitHub.

1. Crea una tua copia del repository con **Fork**, scaricala (`git clone`) e lancia lì
   dentro `npm ci`.
2. Crea la cartella del personaggio: `npm run new -- il-tuo-id`. Dentro devono esserci
   esattamente due file, `character.svg` e `manifest.json`, e nient'altro.
3. Disegna, poi lancia `npm run validate -- il-tuo-id` finché non segnala più nulla.
4. Lancia `npm run build`: aggiorna il file `.pkc.json`, le anteprime e le gallerie. Questi
   file generati fanno parte della proposta: `npm run check` controlla che siano aggiornati.
5. Registra le modifiche (`git add`, `git commit`), caricale sulla tua copia (`git push`) e
   da GitHub apri una **pull request** verso il repository originale. Un personaggio per
   pull request.
6. Compila la lista che la pull request ti propone: chi è il personaggio, e la dichiarazione
   che il disegno è tuo e che lo pubblichi con licenza CC BY 4.0.

Il regolamento è il
[CONTRIBUTING.it.md](https://github.com/inalto/pomodoro-paws-characters/blob/main/CONTRIBUTING.it.md)
del repository: elenca tutto ciò che viene controllato, dagli strumenti e da chi fa la
revisione. Dove dice qualcosa di diverso da questi passi, fa fede quello.

---

## 7. Riferimento rapido

Tutti gli attributi del formato, una riga ciascuno. Per i dettagli:
[tabella degli attributi](../character-format.md#tabella-degli-attributi) e
[regole di validazione](../character-format.md#regole-di-validazione) nella specifica.

| Attributo | Dove va | Valore | Che cosa fa | Dettagli |
| --- | --- | --- | --- | --- |
| `data-pk` | radice `<svg>` | `1` | dichiara il formato; obbligatorio, insieme a `viewBox="0 0 200 200"` | [Il file SVG](../character-format.md#il-file-svg) |
| `data-pk-fill` | forme, gruppi, `<stop>` di una sfumatura | `slot`, `slot-dark`, `slot-light`, `slot-ink` | il riempimento segue lo slot (su uno `<stop>`: il suo `stop-color`) | [Colori](../character-format.md#colori) |
| `data-pk-stroke` | forme e gruppi | come sopra | il contorno segue lo slot | [Colori](../character-format.md#colori) |
| `data-pk-eye` | un elemento per occhio | `1` | è un occhio: deve contenere una pupilla | [Occhi](../character-format.md#occhi) |
| `data-pk-eye-range` | sull'elemento `data-pk-eye` | un numero, o due (orizzontale verticale), da 0 a 20; se manca vale 4 | corsa massima della pupilla | [Occhi](../character-format.md#occhi) |
| `data-pk-pupil` | dentro un `data-pk-eye` | `1` | la parte che segue il puntatore | [Occhi](../character-format.md#occhi) |
| `data-pk-blink` | l'occhio intero, o un gruppo che lo contiene | `1` | si schiaccia a ogni battito di ciglia | [Battito di ciglia](../character-format.md#battito-di-ciglia) |
| `data-pk-state` | qualsiasi elemento | uno o più fra `idle` `focus` `break` `done` | visibile solo in quegli stati | [Stati](../character-format.md#stati) |
| `data-pk-variant-group` | qualsiasi elemento, con `data-pk-variant` | nome del gruppo | il gruppo di scelte a cui appartiene | [Varianti di forma](../character-format.md#varianti-di-forma) |
| `data-pk-variant` | qualsiasi elemento, con `data-pk-variant-group` | nome dell'opzione | visibile solo se è l'opzione scelta | [Varianti di forma](../character-format.md#varianti-di-forma) |
| `data-pk-anim` | qualsiasi elemento tranne la radice | `breathe` `sway` `bob` `wag` `float` `wiggle` | movimento ciclico | [Movimento](../character-format.md#movimento) |
| `data-pk-origin` | sull'elemento `data-pk-anim`, non dentro gruppi con `transform` | `x y` | perno del movimento | [Movimento](../character-format.md#movimento) |
| `data-pk-speed` | sull'elemento `data-pk-anim` | da `0.25` a `4` | velocità relativa | [Movimento](../character-format.md#movimento) |
| `data-pk-phase` | sull'elemento `data-pk-anim` | da `0` a `1` | sfasamento del ciclo | [Movimento](../character-format.md#movimento) |

Non fanno parte del formato ma servono:

| Attributo | Dove va | Che cosa fa |
| --- | --- | --- |
| `display="none"` (o `style="display:none"`) | stati senza `idle`, varianti non predefinite | nasconde nel file ciò che non è l'aspetto predefinito |
| `fill`, `stroke`, `stop-color` | ogni elemento con `data-pk-fill` / `data-pk-stroke` | il colore che si vede aprendo il file da solo |

Li scrive l'app, tu non metterli: `data-pk-current-state` e `data-pk-motion` sulla radice.
