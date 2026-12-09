# PKC v1 — il formato dei personaggi

**Italiano** · [English](character-format.en.md)

PKC, il formato dei personaggi di Pomodoro Paws, è lo standard con cui l'app carica i suoi personaggi.
Un personaggio è una cartella con due file:

```
src/characters/<id>/
  character.svg    il disegno, un normale SVG con alcuni attributi data-pk-*
  manifest.json    nome, autore, licenza, colori e forme che l'utente può cambiare
```

Il motore (`src/characters/engine.ts`) non contiene codice specifico per nessun personaggio:
legge gli attributi `data-pk-*` e fa tutto da solo. Qualsiasi SVG che rispetta questa pagina
viene quindi **colorato, personalizzato e animato in automatico**:

- i colori scelti dall'utente vengono applicati agli elementi che dichiarano uno *slot*;
- le *varianti di forma* (orecchie, coda, accessori…) si accendono e si spengono;
- gli **occhi seguono il puntatore** (o l'ultimo tocco) e ogni tanto sbattono le palpebre;
- il personaggio respira, scodinzola, ondeggia; cambia ritmo e posa quando l'utente lavora,
  è in pausa o ha finito una sessione;
- con "animazioni ridotte" restano colori, forme e pose, ma niente si muove.

Per aggiungere un personaggio basta creare la cartella: il registro lo trova da solo e il test
`npx vitest run src/characters` lo valida. Le cartelle che iniziano con `_` (come `_template`)
non compaiono nell'app.

Per condividere un personaggio i due file viaggiano insieme in un solo file, `<id>.pkc.json`:
chi usa l'app lo aggiunge da *Personalizza → Aggiungi personaggio*, senza toccare il codice
(vedi [Il file .pkc.json](#il-file-pkcjson)).

Indice: [Il file SVG](#il-file-svg) · [Colori](#colori) · [Occhi](#occhi) ·
[Stati](#stati) · [Varianti di forma](#varianti-di-forma) · [Movimento](#movimento) ·
[manifest.json](#manifestjson) · [Tabella degli attributi](#tabella-degli-attributi) ·
[Esempio completo](#esempio-completo) · [Consigli di disegno](#consigli-di-disegno) ·
[Inkscape](#inkscape) · [Figma](#figma) · [Regole di validazione](#regole-di-validazione) ·
[Sicurezza](#sicurezza) · [Il file .pkc.json](#il-file-pkcjson) ·
[Aggiungere ed esportare nell'app](#aggiungere-ed-esportare-nellapp) ·
[Per chi sviluppa](#per-chi-sviluppa)

## Il file SVG

- Un solo file SVG, al massimo **60 KB**.
- La radice è `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" data-pk="1">`.
  Tutte le misure di questa pagina sono in unità del viewBox (200 × 200).
- Solo forme vettoriali. Elementi ammessi: `svg` (solo la radice), `g`, `path`, `circle`,
  `ellipse`, `rect`, `line`, `polyline`, `polygon`, `defs`, `linearGradient`, `radialGradient`,
  `stop`, `clipPath`, `mask`, `use`, `symbol`, `title`, `desc`.
- Niente script, niente `<style>`, niente testo (`<text>`: converti le scritte in tracciati),
  niente immagini raster, niente `<foreignObject>`, niente animazioni SMIL (`<animate>`…),
  niente filtri: le animazioni le fa il motore.
- Nessun riferimento esterno: `href` e `url(...)` possono puntare solo dentro il file
  (`#frammento`). Niente font, niente `@import`, niente `data:`.
- Negli attributi (compreso `style`) sono ammesse solo queste funzioni CSS: `var()`, `rgb()`,
  `rgba()`, `hsl()`, `hsla()`, `calc()`, `url(#…)` e le trasformazioni (`translate`,
  `translateX`, `translateY`, `scale`, `scaleX`, `scaleY`, `rotate`, `skew`, `skewX`, `skewY`,
  `matrix`). Tutte le altre sono rifiutate, a partire da quelle che scaricano qualcosa
  (`image-set()`, `image()`, `cross-fade()`…). In uno `style` non si possono usare virgolette
  né definire proprietà personalizzate (`--nome: …`).
- Gli `id` non sono richiesti. Se li usi (per `clipPath`, sfumature, `<use>`) il motore li
  rinomina per ogni copia del personaggio in pagina, quindi non possono entrare in conflitto.
- Al massimo **2000 elementi disegnati**, contando ogni copia fatta da un `<use>` (anche le copie
  di copie) e un `clipPath` o una `mask` di nuovo per ogni elemento che li usa. Pochi KB di `<use>`
  annidati chiederebbero altrimenti milioni di forme e bloccherebbero la pagina. I personaggi
  inclusi ne disegnano meno di 200.
- **Il file deve essere bello anche aperto da solo**, senza motore: mostra il personaggio con
  i colori e le forme predefinite, nello stato di attesa (`idle`). Per questo ogni elemento
  colorabile ha anche un colore normale, e tutto ciò che non fa parte dell'aspetto predefinito
  porta `display="none"` (vedi [Stati](#stati) e [Varianti di forma](#varianti-di-forma)).

XML vuole un valore per ogni attributo: gli attributi "interruttore" (`data-pk-eye`,
`data-pk-pupil`, `data-pk-blink`) si scrivono con un valore qualsiasi, per convenzione `"1"`.

## Colori

Un elemento dichiara da quale *slot* prende il colore:

```xml
<ellipse cx="100" cy="118" rx="60" ry="66"
         fill="#ffd76a" stroke="#e8b11b" stroke-width="4"
         data-pk-fill="body" data-pk-stroke="body-dark"/>
```

- `data-pk-fill="<slot>"` e/o `data-pk-stroke="<slot>"` collegano riempimento e contorno a uno
  slot elencato in `manifest.json`.
- Il `fill` / `stroke` normale (attributo, oppure `style="fill:#…"` come lo scrive Inkscape) è
  il colore che si vede aprendo il file da solo: usa il colore predefinito dello slot.
- Il motore imposta sulla radice una proprietà CSS per ogni slot, `--pk-<slot>`, e fa puntare
  l'elemento a `var(--pk-<slot>, <colore del file>)`. Cambiare colore costa una sola scrittura.
- Messo su un `<g>`, il colore si eredita come sempre in SVG.
- **Sfumature**: per far seguire uno slot a una sfumatura metti `data-pk-fill` sui suoi
  `<stop>`, ciascuno con un normale `stop-color`: il motore collega `stop-color` (non `fill`)
  a `var(--pk-<slot>, <stop-color del file>)`. Su uno `<stop>` si usa solo `data-pk-fill`.

  ```xml
  <linearGradient id="pelo" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffd76a" data-pk-fill="body-light"/>
    <stop offset="1" stop-color="#e8b11b" data-pk-fill="body-dark"/>
  </linearGradient>
  <ellipse cx="100" cy="118" rx="60" ry="66" fill="url(#pelo)"/>
  ```

- `data-pk-fill` e `data-pk-stroke` non hanno effetto, e sono un errore, sugli elementi che
  non vengono mai disegnati: `linearGradient`, `radialGradient`, `defs`, `clipPath`, `mask`,
  `title`, `desc`. Per un `<use>` vale l'ereditarietà: funziona solo se le forme copiate non
  hanno un colore proprio.

### Tonalità derivate

Da ogni slot il motore calcola tre tonalità (in `src/characters/palette.ts`), utilizzabili al
posto dello slot stesso:

| Riferimento | Che cos'è | A cosa serve |
| --- | --- | --- |
| `<slot>` | il colore scelto dall'utente | superfici |
| `<slot>-dark` | 20 punti di luminosità in meno, un po' meno saturo. Se il colore è molto scuro (luminosità < 30%) diventa invece 22 punti **più chiaro**, così resta visibile | contorni, strisce, ombre |
| `<slot>-light` | a metà strada verso il bianco | riflessi, punte, dettagli chiari |
| `<slot>-ink` | un tono molto scuro della stessa tinta, oppure molto chiaro quando contrasta di più | tratti disegnati *sopra* lo slot: sopracciglia, bocca, contorno degli occhi |

Esempio: sopracciglia con `data-pk-stroke="fur-ink"` restano leggibili sia su un gatto bianco
(tratto scuro) sia su un gatto nero (tratto chiaro). Uno slot non può chiamarsi con uno di
questi suffissi (`-dark`, `-light`, `-ink`).

### Colori fissi

Gli elementi **senza** `data-pk-fill` / `data-pk-stroke` tengono il colore del file e non si
adattano a nulla: bianco degli occhi, riflessi, guance, ombra a terra, oggetti di scena.
Scegli tu colori che funzionino su sfondo chiaro e scuro.

## Occhi

```xml
<g data-pk-eye="1" data-pk-eye-range="3 5">
  <g data-pk-blink="1">
    <ellipse cx="76" cy="106" rx="13" ry="15" fill="#fffdf8" stroke="#3c3420" stroke-width="3"/>
    <g data-pk-pupil="1">
      <circle cx="76" cy="106" r="8.5" fill="#33261f"/>
      <circle cx="73" cy="102.5" r="3" fill="#ffffff"/>
    </g>
  </g>
</g>
```

- `data-pk-eye` marca un occhio (un elemento per occhio). Dentro ci deve essere almeno un
  elemento `data-pk-pupil`: è la parte che si muove (pupilla, iride e riflessi insieme).
- `data-pk-eye-range` è la corsa massima della pupilla dal centro, in unità del viewBox:
  un numero (`"4"`, cerchio) oppure due (`"4 5"`, orizzontale e verticale). Se manca vale 4;
  il massimo è 20 e almeno un numero deve essere maggiore di zero. Per tenere la pupilla dentro
  l'occhio: **corsa = raggio dell'occhio − metà dello spessore del contorno − raggio della
  pupilla**, una volta in orizzontale e una in verticale se l'occhio è ovale. Nell'esempio sotto
  l'occhio ha `rx` 13, `ry` 15, contorno 3 e pupilla di raggio 8,5: 13 − 1,5 − 8,5 = 3 in
  orizzontale e 15 − 1,5 − 8,5 = 5 in verticale, quindi `"3 5"`. La corsa si misura dalla
  posizione disegnata della pupilla; sulle diagonali di un occhio ovale la pupilla può sfiorare
  il contorno.
- Il motore converte la posizione del puntatore in coordinate SVG (`getScreenCTM`), sposta
  ogni pupilla verso il puntatore con un movimento morbido e la tiene dentro la corsa. Più il
  puntatore è lontano, più la pupilla si avvicina al bordo (lo raggiunge a 90 unità).
- La posizione di riposo è quella disegnata. Dopo 4 secondi senza movimenti, o quando il
  puntatore esce dalla finestra, lo sguardo torna al centro. Sugli schermi touch gli occhi
  guardano l'ultimo tocco e tornano al centro dopo 2,5 secondi.
- Ogni occhio guarda per conto suo: con il puntatore in mezzo agli occhi il personaggio
  incrocia lo sguardo.
- L'elemento `data-pk-pupil` non deve avere un attributo `transform` (lo usa il motore) e non
  dovrebbe stare dentro gruppi ruotati o scalati.
- **Anche le piante hanno una faccia**: almeno un occhio con pupilla è obbligatorio per tutti.

### Battito di ciglia

`data-pk-blink` marca ciò che si schiaccia quando il personaggio sbatte le palpebre: l'intero
occhio (bianco, pupilla e riflesso), oppure un gruppo che lo contiene, come nell'esempio. A
intervalli casuali fra 2,5 e 6 secondi il motore applica per 200 ms una riduzione verticale
attorno al centro dell'elemento: l'occhio si chiude schiacciandosi, quindi una palpebra
disegnata a parte non serve (si schiaccerebbe lei, lasciando l'occhio aperto).

## Stati

Il personaggio è sempre in uno di quattro stati:

| Stato | Quando | Idee |
| --- | --- | --- |
| `idle` | timer fermo | posa neutra |
| `focus` | sessione di lavoro in corso | computer, libro, matita, sopracciglia concentrate |
| `break` | pausa in corso | tazza di tè, occhi chiusi e contenti |
| `done` | sessione appena conclusa | stelline, braccia alzate, bocca aperta |

```xml
<path data-pk-state="break" display="none" d="M64 110 Q76 96 88 110" stroke="#3c3420" stroke-width="4.5"/>
<g data-pk-state="idle focus done"> … occhi aperti … </g>
```

- `data-pk-state` elenca, separati da spazi, gli stati in cui l'elemento è visibile. Gli
  elementi senza questo attributo sono sempre visibili.
- Un elemento che **non** elenca `idle` deve avere `display="none"` nel file (va bene anche
  `style="display:none"`): così il file aperto da solo mostra la posa di attesa. Al
  caricamento il motore toglie questi `display` e da lì gestisce lui la visibilità.
- Il motore scrive lo stato corrente sulla radice, in `data-pk-current-state`, e cambia il
  ritmo di tutte le animazioni (vedi [Movimento](#movimento)).
- I personaggi inclusi nell'app devono reagire a `focus`, `break` e `done` con almeno un
  elemento ciascuno.

## Varianti di forma

```xml
<g data-pk-variant-group="tuft" data-pk-variant="none"/>
<g data-pk-variant-group="tuft" data-pk-variant="curl" display="none">
  <path d="M100 52 C94 34 108 24 116 34" stroke="#e8b11b" stroke-width="7"/>
</g>
```

- `data-pk-variant-group` è il nome del gruppo di scelte, `data-pk-variant` l'opzione.
  Servono sempre tutti e due.
- Per ogni gruppo il motore mostra **una sola** opzione: quella scelta dall'utente o quella
  predefinita del manifest.
- La stessa opzione può comparire in più elementi (per esempio il retro e il davanti di un
  orecchio, in punti diversi dell'ordine di disegno): si accendono insieme.
- L'opzione "niente" è un gruppo vuoto: ogni opzione del manifest deve esistere nell'SVG.
- Nel file, le opzioni non predefinite hanno `display="none"`; quella predefinita no.
- Varianti e stati si possono annidare (un accessorio con una parte visibile solo in `done`).

## Movimento

`data-pk-anim` aggancia un elemento (di solito un `<g>`) a un'animazione ciclica, leggera e
sempre uguale per tutti i personaggi, così l'insieme resta coerente.

| Valore | Movimento in `idle` | Durata base | Perno predefinito |
| --- | --- | --- | --- |
| `breathe` | si allarga di poco (1,2% × 2,8%) e torna | 4 s | centro in basso |
| `sway` | oscilla di ±2,5° | 5 s | centro in basso |
| `bob` | sale di 2,5 unità e ridiscende | 3,6 s | — |
| `wag` | ruota di ±7° (code, ali, foglie) | 2,2 s | centro in basso: **indica `data-pk-origin`** |
| `float` | sale di 5 unità e si attenua (vapore, stelline, "zzz") | 3 s | — |
| `wiggle` | resta fermo, poi una scrollatina a fine ciclo | 2,4 s | centro in basso |

Opzioni, valide solo insieme a `data-pk-anim`:

- `data-pk-origin="x y"` — il perno di rotazione/scala (per esempio il punto in cui la coda è
  attaccata al corpo), nel sistema di coordinate dell'elemento stesso. Coincide con le unità
  del viewBox solo se nessun elemento che lo contiene ha un attributo `transform`: per questo
  **un elemento con `data-pk-origin` non può stare dentro un gruppo trasformato** (togli il
  `transform` dai gruppi attorno, o applicalo alle forme). Senza `data-pk-origin`, il perno è
  il centro del lato inferiore dell'elemento.
- `data-pk-speed="n"` — moltiplicatore di velocità da 0,25 a 4 (predefinito 1).
- `data-pk-phase="n"` — da 0 a 1: sposta l'inizio del ciclo, per non far muovere all'unisono
  due elementi uguali (due stelline, due zampe).

Lo stato cambia il ritmo di tutto, senza che tu debba fare nulla:

| Stato | Effetto |
| --- | --- |
| `idle` | durate base |
| `focus` | tutto un po' più svelto (durate × 0,85). `bob` diventa un piccolo cenno "al lavoro" verso il basso (1,2 s) e `wiggle` un battere veloce su e giù, come su una tastiera (0,46 s) |
| `break` | tutto più lento (durate × 1,6): respiro profondo, coda pigra |
| `done` | tutto più vivace (durate × 0,6) e **un saltello di gioia** dell'intero personaggio, una volta sola |

Regole:

- un elemento con `data-pk-anim`, `data-pk-blink` o `data-pk-pupil` non deve avere un
  attributo `transform` (lo sovrascriverebbe il motore): se serve, mettilo su un `<g>` attorno;
- un elemento può avere uno solo di questi tre ruoli; si possono però annidare (una testa che
  fa `bob` dentro un corpo che fa `breathe`);
- le animazioni escono di poco dal disegno: lascia qualche unità di margine ai bordi.

### Animazioni ridotte

Se l'utente (o il sistema operativo) chiede meno movimento, il motore non avvia nessun ciclo,
non fa battere le ciglia e lascia le pupille al centro. Colori, varianti e stati funzionano
come sempre: la posa cambia, ma senza muoversi.

## manifest.json

```json
{
  "pkc": 1,
  "id": "chick",
  "name": "Pulcino",
  "kind": "animal",
  "author": "Alain Martini",
  "license": "MIT",
  "colors": [
    { "slot": "body", "label": "Piume", "default": "#ffd76a", "presets": ["#ffd76a", "#fff4d6"] }
  ],
  "variants": [
    {
      "group": "tuft",
      "label": "Ciuffo",
      "default": "none",
      "options": [
        { "id": "none", "label": "Nessuno" },
        { "id": "curl", "label": "Ricciolo" }
      ]
    }
  ]
}
```

| Campo | Tipo | Note |
| --- | --- | --- |
| `pkc` | `1` | versione del formato |
| `id` | testo | minuscole, cifre e trattini; uguale al nome della cartella |
| `name` | testo | nome mostrato all'utente, in italiano |
| `kind` | `"animal"` \| `"plant"` | `"plant"` per piante e funghi (un cactus, un pomodoro, un fungo); `"animal"` per tutto il resto, anche un fantasmino o una teiera con la faccia. L'app lo usa per dividere i personaggi inclusi in *Animali* e *Piante* e lo mostra come *Tipo* quando si aggiunge un personaggio; quelli aggiunti stanno sempre nel gruppo *Aggiunti*, qualunque sia il tipo. Le regole di disegno sono le stesse |
| `author`, `license` | testo | crediti del disegno, mostrati nell'app |
| `colors[]` | elenco, anche vuoto | gli slot che l'utente può cambiare |
| `colors[].slot` | testo | parole minuscole separate da trattini (`fur`, `ear-inner`); non può finire in `-dark`, `-light`, `-ink` |
| `colors[].label` | testo | etichetta in italiano |
| `colors[].default` | `#rrggbb` | colore predefinito, sei cifre esadecimali |
| `colors[].presets` | elenco di `#rrggbb` | facoltativo: i colori proposti come campioni |
| `variants[]` | elenco, anche vuoto | i gruppi di forme |
| `variants[].group` | testo | come gli slot |
| `variants[].label` | testo | etichetta in italiano |
| `variants[].default` | testo | deve essere uno degli `options[].id` |
| `variants[].options[]` | almeno due | `id` (come gli slot) e `label` |

Il tipo TypeScript è `CharacterManifest` in `src/types.ts`. La scelta dell'utente è un
`CharacterConfig`: `{ id, colors: { slot: "#rrggbb" }, variants: { group: "option" } }`.

## Tabella degli attributi

| Attributo | Dove | Valore | Effetto |
| --- | --- | --- | --- |
| `data-pk` | radice `<svg>` | `1` | dichiara la versione del formato |
| `viewBox` | radice `<svg>` | `0 0 200 200` | sistema di coordinate comune a tutti i personaggi |
| `data-pk-fill` | forme e gruppi; `<stop>` di una sfumatura | `<slot>`, `<slot>-dark`, `<slot>-light`, `<slot>-ink` | il riempimento segue lo slot (su uno `<stop>`: il suo `stop-color`) |
| `data-pk-stroke` | forme e gruppi (non gli `<stop>`) | come sopra | il contorno segue lo slot |
| `data-pk-eye` | un elemento per occhio | `1` | l'occhio: contiene la pupilla |
| `data-pk-eye-range` | elemento `data-pk-eye` | `r` oppure `rx ry`, da 0 a 20 (predefinito 4) | corsa massima della pupilla |
| `data-pk-pupil` | dentro un `data-pk-eye` | `1` | la parte che segue il puntatore |
| `data-pk-blink` | l'occhio intero, o un gruppo che lo contiene | `1` | si schiaccia a ogni battito di ciglia |
| `data-pk-state` | qualsiasi elemento | uno o più fra `idle focus break done` | visibile solo in quegli stati |
| `data-pk-variant-group` | qualsiasi elemento | nome del gruppo | insieme a `data-pk-variant` |
| `data-pk-variant` | qualsiasi elemento | nome dell'opzione | visibile solo se è l'opzione scelta |
| `data-pk-anim` | qualsiasi elemento tranne la radice | `breathe` `sway` `bob` `wag` `float` `wiggle` | animazione ciclica |
| `data-pk-origin` | elemento `data-pk-anim`, non dentro gruppi con `transform` | `x y` | perno dell'animazione |
| `data-pk-speed` | elemento `data-pk-anim` | da `0.25` a `4` | velocità relativa |
| `data-pk-phase` | elemento `data-pk-anim` | da `0` a `1` | sfasamento del ciclo |
| `display="none"` | elementi con stato o variante | — | nasconde nel file ciò che non è l'aspetto predefinito |

Attributi che scrive il motore (non metterli nel file): `data-pk-current-state` e
`data-pk-motion` (`full` / `reduced`) sulla radice, la classe `pk-root`, la classe `pk-blink`
durante un battito di ciglia.

## Esempio completo

Un pulcino con due colori, una variante, occhi che seguono il puntatore, un'ala che si agita
e una reazione per ogni stato. Questo esempio è controllato dai test: se smette di rispettare
il formato, la suite fallisce.

`character.svg`

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" data-pk="1"
     fill="none" stroke-linecap="round" stroke-linejoin="round">

  <!-- Colore fisso (nessun data-pk-fill): l'ombra resta sempre uguale. -->
  <ellipse cx="100" cy="186" rx="48" ry="6" fill="#4a3a33" opacity="0.12"/>

  <!-- Tutto il pulcino respira. -->
  <g data-pk-anim="breathe">

    <!-- Variante di forma "tuft": il motore ne mostra una sola. Quella predefinita ("none")
         è visibile nel file, l'altra ha display="none". -->
    <g data-pk-variant-group="tuft" data-pk-variant="none"/>
    <g data-pk-variant-group="tuft" data-pk-variant="curl" display="none">
      <path d="M100 52 C94 34 108 24 116 34" stroke-width="7" stroke="#e8b11b" data-pk-stroke="body-dark"/>
    </g>

    <!-- Zampe: slot "beak". -->
    <path d="M84 180 V190 M116 180 V190" stroke-width="6" stroke="#b75f21" data-pk-stroke="beak-dark"/>

    <!-- Corpo: riempimento nello slot "body", contorno nella tonalità derivata "body-dark". -->
    <ellipse cx="100" cy="118" rx="60" ry="66" stroke-width="4" fill="#ffd76a" data-pk-fill="body" stroke="#e8b11b" data-pk-stroke="body-dark"/>

    <!-- Ala che si agita attorno al punto in cui è attaccata (data-pk-origin). -->
    <g data-pk-anim="wag" data-pk-origin="150 122" data-pk-speed="0.8">
      <ellipse cx="160" cy="136" rx="12" ry="22" stroke-width="4" fill="#fbe9b8" data-pk-fill="body-light" stroke="#e8b11b" data-pk-stroke="body-dark"/>
    </g>

    <!-- Guance: colore fisso. -->
    <ellipse cx="60" cy="128" rx="9" ry="6" fill="#f58f8a" opacity="0.5"/>
    <ellipse cx="140" cy="128" rx="9" ry="6" fill="#f58f8a" opacity="0.5"/>

    <!-- Occhi aperti: visibili in tutti gli stati tranne "break". -->
    <g data-pk-state="idle focus done">
      <g data-pk-eye="1" data-pk-eye-range="3 5">
        <g data-pk-blink="1">
          <ellipse cx="76" cy="106" rx="13" ry="15" fill="#fffdf8" stroke-width="3" stroke="#3c3420" data-pk-stroke="body-ink"/>
          <g data-pk-pupil="1">
            <circle cx="76" cy="106" r="8.5" fill="#33261f"/>
            <circle cx="73" cy="102.5" r="3" fill="#ffffff"/>
          </g>
        </g>
      </g>
      <g data-pk-eye="1" data-pk-eye-range="3 5">
        <g data-pk-blink="1">
          <ellipse cx="124" cy="106" rx="13" ry="15" fill="#fffdf8" stroke-width="3" stroke="#3c3420" data-pk-stroke="body-ink"/>
          <g data-pk-pupil="1">
            <circle cx="124" cy="106" r="8.5" fill="#33261f"/>
            <circle cx="121" cy="102.5" r="3" fill="#ffffff"/>
          </g>
        </g>
      </g>
    </g>

    <!-- In pausa: occhi chiusi e contenti. Non fa parte della posa "idle", quindi display="none". -->
    <path data-pk-state="break" display="none" d="M64 110 Q76 96 88 110 M112 110 Q124 96 136 110"
          stroke-width="4.5" stroke="#3c3420" data-pk-stroke="body-ink"/>

    <!-- Al lavoro: sopracciglia concentrate. -->
    <path data-pk-state="focus" display="none" d="M66 82 L84 86 M134 82 L116 86"
          stroke-width="4" stroke="#3c3420" data-pk-stroke="body-ink"/>

    <!-- Becco. -->
    <path d="M90 124 H110 L100 136 Z" stroke-width="3" fill="#f0914e" data-pk-fill="beak" stroke="#b75f21" data-pk-stroke="beak-dark"/>
  </g>

  <!-- Fine sessione: una stellina che fluttua. -->
  <g data-pk-state="done" display="none">
    <g data-pk-anim="float" data-pk-phase="0.3">
      <path d="M30 50 Q32.4 58.6 41 61 Q32.4 63.4 30 72 Q27.6 63.4 19 61 Q27.6 58.6 30 50 Z" fill="#f4b93a"/>
    </g>
  </g>
</svg>
```

`manifest.json`

```json
{
  "pkc": 1,
  "id": "chick",
  "name": "Pulcino",
  "kind": "animal",
  "author": "Alain Martini",
  "license": "MIT",
  "colors": [
    { "slot": "body", "label": "Piume", "default": "#ffd76a", "presets": ["#ffd76a", "#fff4d6", "#f6c1a8", "#bfe3f2"] },
    { "slot": "beak", "label": "Becco e zampe", "default": "#f0914e" }
  ],
  "variants": [
    {
      "group": "tuft",
      "label": "Ciuffo",
      "default": "none",
      "options": [
        { "id": "none", "label": "Nessuno" },
        { "id": "curl", "label": "Ricciolo" }
      ]
    }
  ]
}
```

Altri due riferimenti nel repository:

- `src/characters/_template/` — il personaggio più piccolo possibile (una pallina con due
  occhi), commentato riga per riga. Copialo per iniziare.
- `src/characters/cat/` — il gatto dell'app: sei slot colore, quattro gruppi di varianti
  (orecchie, coda, mantello, accessorio), oggetti di scena per ogni stato.

## Consigli di disegno

Il personaggio viene mostrato da 48 px a 220 px: 48 px nelle miniature delle forme in
*Personalizza*, 64 px nell'elenco dei personaggi, circa 96 px nella mini-finestra, fino a
200 px nella pagina Timer e 220 px nell'anteprima.

- **Forme grandi e piene.** Testa grande, corpo piccolo, occhi grandi con un riflesso bianco:
  è ciò che resta leggibile a 48 px.
- **Tratti di almeno 3 unità**, meglio 4, con estremità e giunzioni arrotondate
  (`stroke-linecap="round" stroke-linejoin="round"`). Niente dettagli sottili.
- **Contorni colorati**: usa `<slot>-dark` invece del nero, l'effetto è più morbido e segue il
  colore scelto.
- **Tratti del viso con `-ink`**: bocca, sopracciglia e contorno degli occhi devono leggersi
  su qualsiasi colore l'utente scelga per lo slot su cui sono disegnati. Non far passare una
  macchia di un altro slot sotto questi tratti.
- **Il viso resta libero**: gli oggetti di scena (computer, tazza) stanno in basso o di lato.
- **Occhi**: un fondo chiaro fisso, una pupilla scura e grande, corsa di 3–5 unità.
- **Margini**: tieni il disegno fra 8 e 192 unità e appoggialo a terra intorno a y = 188, con
  un'ombra ovale fissa. Il saltello di `done` alza il personaggio del 5%.
- **Varianti**: prova tutte le combinazioni; due varianti di gruppi diversi non devono
  coprirsi a vicenda (un fiocco e una sciarpa nello stesso punto vanno nello stesso gruppo).
- **Ordine di disegno**: ciò che sta dietro viene prima nel file. Una coda dietro il corpo va
  scritta prima del corpo.
- Per ritagliare una macchia sulla sagoma del corpo usa un `clipPath` definito nel file.
- Tutto originale: niente tracciati, loghi o personaggi presi da altre opere.

## Inkscape

1. *File → Proprietà del documento*: larghezza e altezza 200 px, scala 1, in modo che il
   viewBox sia `0 0 200 200`.
2. Disegna usando gruppi (Ctrl+G) per le parti che si muovono o che cambiano.
3. Apri l'*Editor XML* (Ctrl+Maiusc+X), seleziona l'elemento e aggiungi con **+** gli
   attributi `data-pk-…`. Per gli attributi interruttore scrivi `1` come valore. Sulla radice
   `svg:svg` aggiungi `data-pk` = `1`.
4. Inkscape scrive i colori in `style="fill:#…"`: va bene così, il motore li riconosce.
5. Per nascondere ciò che non è l'aspetto predefinito usa l'occhio nel pannello *Livelli e
   oggetti*: Inkscape scrive `style="display:none"`, che il formato accetta.
6. Converti i testi in tracciati (*Tracciato → Da oggetto a tracciato*), non usare filtri
   (sfocature, ombre) né immagini incorporate, e non applicare trasformazioni direttamente
   agli elementi con `data-pk-anim`, `data-pk-blink` o `data-pk-pupil`.
7. Salva come **SVG puro** (*Plain SVG*), non "Inkscape SVG": gli elementi privati di
   Inkscape (`sodipodi:namedview`, `metadata`) non fanno parte del formato. Con *SVG
   ottimizzato* controlla che gli attributi `data-pk-*` ci siano ancora.
8. Lancia i test: l'elenco degli errori dice esattamente che cosa manca.

## Figma

1. Disegna in un frame 200 × 200 e dai ai livelli nomi parlanti (`eye-left`, `pupil-left`,
   `tail`).
2. Niente effetti (ombre, sfocature), niente riempimenti con immagini; converti i testi in
   contorni.
3. Esporta il frame in SVG con l'opzione **Include "id" attribute**: i nomi dei livelli
   diventano `id` e ritrovi subito gli elementi nel file.
4. Figma non esporta attributi personalizzati: apri il file in un editor di testo e aggiungi
   a mano `data-pk="1"` sulla radice e gli attributi `data-pk-…` sugli elementi giusti.
   Aggiungi anche `display="none"` a stati e varianti non predefiniti.
5. Gli `id`, i `clipPath` e le maschere generati da Figma possono restare. `width` e `height`
   sulla radice vengono ignorati.

## Regole di validazione

`validateCharacter(svgText, manifest)` in `src/characters/validate.ts` restituisce l'elenco
dei problemi (vuoto = valido). Le regole:

**File**

1. Il file non è vuoto e pesa al massimo 60 KB.
2. È XML ben formato e la radice è `<svg>` nello spazio dei nomi SVG.
3. La radice ha `data-pk="1"` e `viewBox="0 0 200 200"`.
4. Contiene solo gli elementi ammessi (vedi [Il file SVG](#il-file-svg)); nessun `<svg>`
   annidato; al massimo 256 livelli di elementi uno dentro l'altro. Contando ogni copia fatta da
   un `<use>` e ogni `clipPath` / `mask` ridisegnato per ogni riferimento, gli elementi
   disegnati sono al massimo 2000, e nessun riferimento riporta a se stesso.
5. Nessun attributo `on…`, nessun `href` / `xlink:href` che non inizi con `#`, nessun
   `url(...)` che non punti a `#…`, niente `javascript:`, `data:`, `@import`, `xml:base`;
   nessuna funzione CSS fuori dall'elenco ammesso (vedi [Il file SVG](#il-file-svg)) e, negli
   `style`, niente virgolette né proprietà personalizzate.

**Colori**

6. Ogni `data-pk-fill` / `data-pk-stroke` ha un nome valido e il suo slot di base è
   dichiarato in `manifest.colors`.
7. Ogni slot del manifest è usato almeno una volta (anche solo tramite una tonalità derivata).
8. Un elemento collegato a uno slot ha anche un colore normale (`fill` / `stroke` come
   attributo o nello `style`; `stop-color` per uno `<stop>`), diverso da `none` e senza
   `var(...)`. Uno `<stop>` usa solo `data-pk-fill`; `linearGradient`, `radialGradient`,
   `defs`, `clipPath`, `mask`, `title` e `desc` non portano né `data-pk-fill` né
   `data-pk-stroke`.
9. Nel manifest: slot unici, nome valido e non riservato, etichetta presente, `default` in
   formato `#rrggbb`, `presets` (se presenti) tutti `#rrggbb`.

**Varianti**

10. `data-pk-variant-group` e `data-pk-variant` compaiono sempre insieme, con nomi validi.
11. Ogni gruppo e ogni opzione disegnati sono dichiarati in `manifest.variants`.
12. Ogni opzione del manifest ha almeno un elemento nell'SVG.
13. Nel manifest: gruppi unici, almeno due opzioni con `id` unici ed etichetta, `default` fra
    le opzioni.

**Stati e aspetto del file**

14. `data-pk-state` elenca solo `idle`, `focus`, `break`, `done` (almeno uno).
15. Un elemento che non fa parte dell'aspetto predefinito (variante non predefinita, oppure
    stato senza `idle`) è nascosto con `display="none"`; uno che ne fa parte non è nascosto.

**Occhi**

16. C'è almeno un `data-pk-eye` con un `data-pk-pupil` dentro: vale per gli animali e per le
    piante.
17. Ogni `data-pk-eye` contiene una pupilla; ogni `data-pk-pupil` sta dentro un occhio; gli
    occhi non sono annidati; un elemento non è insieme occhio e pupilla.
18. `data-pk-eye-range`, se presente, è fatto di uno o due numeri fra 0 e 20, non tutti zero.

**Movimento**

19. `data-pk-anim` è uno fra `breathe`, `sway`, `bob`, `wag`, `float`, `wiggle`.
20. `data-pk-origin` sono due numeri; `data-pk-speed` è fra 0,25 e 4; `data-pk-phase` è fra 0
    e 1; tutti e tre richiedono `data-pk-anim` sullo stesso elemento.
21. Un elemento ha al più uno fra `data-pk-anim`, `data-pk-blink`, `data-pk-pupil`, non ha un
    attributo `transform` e non è la radice. Un elemento con `data-pk-origin` non ha, sotto la
    radice, antenati con un attributo `transform`.

**Manifest**

22. `pkc` è `1`; `id` è fatto di minuscole, cifre e trattini; `name`, `author`, `license`
    non sono vuoti; `kind` è `animal` o `plant`; `colors` e `variants` sono elenchi.

I test aggiungono, per i personaggi inclusi nell'app: `id` uguale al nome della cartella,
autore e licenza presenti, almeno un elemento per ciascuno degli stati `focus`, `break`,
`done`.

## Sicurezza

Un personaggio è un file che potrebbe arrivare da chiunque, quindi il motore non si fida:
prima di inserirlo nella pagina lo analizza con `DOMParser` (come `image/svg+xml`) e lo
ripulisce (`sanitizeSvg`):

- rifiuta ciò che non ha una radice `<svg>`;
- elimina ogni elemento fuori dall'elenco ammesso: `script`, `foreignObject`, `iframe`,
  `object`, `embed`, `audio`, `video`, `style`, `image`, `text`, `a`, animazioni SMIL…;
- elimina commenti, istruzioni di elaborazione (`<?xml-stylesheet …?>`) e sezioni CDATA;
- elimina ogni attributo `on…`, ogni `href` / `xlink:href` che non sia un `#frammento` dello
  stesso documento e ogni valore con `url(...)` esterni, `javascript:`, `data:`, `@import`;
- elimina ogni attributo il cui valore usa una funzione CSS fuori dall'elenco ammesso (così
  `image-set()`, `image()`, `cross-fade()` e simili non arrivano mai alla pagina) e ogni
  `style` con virgolette, sequenze di escape o proprietà personalizzate (`--nome: …`), che
  potrebbero nascondere un indirizzo dietro a `var()`.

In più, la pagina dell'app dichiara una *Content Security Policy* che permette di caricare
immagini, font e script solo dall'app stessa: anche un indirizzo sfuggito ai controlli non
verrebbe richiesto.

Il file non può quindi eseguire codice né fare richieste di rete. Un file che non passa la
validazione viene comunque mostrato per quanto possibile, senza le parti eliminate.

Un personaggio **aggiunto dall'utente** passa controlli più severi: se non supera la validazione
viene rifiutato per intero, e nell'app non arriva nulla (vedi sotto).

## Il file .pkc.json

Un personaggio da condividere è **un solo file**, `<id>.pkc.json` (per esempio `pulcino.pkc.json`):
JSON in UTF-8, al massimo **80 KB**, con tre campi.

```
{
  "pkc": 1,
  "manifest": { "pkc": 1, "id": "pulcino", "name": "Pulcino", … },
  "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 200\" data-pk=\"1\">…</svg>"
}
```

| Campo | Contenuto |
| --- | --- |
| `pkc` | `1`, la versione del formato del file |
| `manifest` | il contenuto di `manifest.json`, così com'è descritto [sopra](#manifestjson) |
| `svg` | il testo di `character.svg`, come stringa JSON |

Il nome del file è l'`id` del manifest seguito da `.pkc.json`. Altri campi, nel file o nel
manifest, non sono un errore ma vengono ignorati e non vengono conservati. Lo stesso formato è
usato dalla raccolta della comunità,
[github.com/inalto/pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters).

## Aggiungere ed esportare nell'app

Tutto sta in *Personalizza*. Il pulsante **Aggiungi personaggio** è nella scheda *Personaggio*,
sotto l'elenco (accanto, «Aggiunti: n di 24» quando ce n'è almeno uno, e i link ai *Personaggi
della comunità* e alla *Guida per creare un personaggio*); **Esporta personaggio** è più in basso,
nella scheda col nome del personaggio scelto, sotto *Sorprendimi* e *Ripristina predefiniti*.

**Aggiungi personaggio** accetta un file `.pkc.json`, oppure `character.svg` e `manifest.json`
scelti insieme (i file si riconoscono dal contenuto, non dal nome). Prima di salvare qualsiasi
cosa l'app:

1. rifiuta file oltre gli 80 KB (in tutto), file che non sono JSON, versioni del formato più
   recenti (`pkc` maggiore di 1) e dichiarazioni `DOCTYPE` / `ENTITY` nel disegno;
2. legge il JSON scartando le chiavi `__proto__`, `constructor` e `prototype`, ovunque si
   trovino;
3. passa disegno e manifest al validatore (tutte le [regole](#regole-di-validazione)); in più
   `id`, slot, gruppi e opzioni non possono chiamarsi `constructor` o `prototype`, l'`id` è lungo
   al massimo 64 caratteri, nomi, etichette, autore e licenza al massimo 200, senza caratteri di
   controllo (nemmeno gli a capo) e senza i caratteri che forzano la direzione del testo
   (U+202A–U+202E, U+2066–U+2069), che altrove nell'app capovolgerebbero il testo intorno;
4. ripulisce il disegno con lo stesso `sanitizeSvg` del motore, ricostruisce il manifest con i
   soli campi noti e valida di nuovo il risultato. Viene salvato **il disegno ripulito**, mai il
   file così come è arrivato.

Se un controllo non passa, l'app mostra *Questo personaggio non può essere aggiunto* con i motivi
(quelli del validatore sono in inglese, come nei test) e non salva nulla. Se passa, mostra
un'anteprima con il personaggio disegnato, nome, tipo, autore, licenza e identificativo, e chiede
conferma con **Aggiungi** (o **Sostituisci**, vedi sotto) e **Annulla**.

- Un `id` uguale a quello di un personaggio incluso nell'app è rifiutato: per aggiungerne una
  variante basta cambiare `id` nel manifest.
- Un `id` uguale a quello di un personaggio già aggiunto chiede **Sostituire?**: il nuovo prende
  il posto del vecchio, nella stessa posizione; colori e forme scelti restano, se valgono ancora.
- Si possono aggiungere al massimo **24** personaggi: ognuno viaggia nelle preferenze, che l'app
  salva a ogni modifica. Con 24 già aggiunti, l'app chiede di rimuoverne uno prima di aggiungerne
  un altro; sostituirne uno è sempre possibile.

I personaggi aggiunti stanno nelle preferenze (`prefs.importedCharacters`, per `id`: manifest,
disegno ripulito, data di aggiunta). A ogni caricamento delle preferenze, comprese quelle che
arrivano con l'import di uno storico, ogni voce viene validata e ripulita di nuovo e quelle che
non passano vengono scartate: un blob di preferenze ostile o rovinato non può né bloccare l'app
né portare contenuto attivo nella pagina. Applicare le impostazioni di uno storico importato non
toglie i personaggi aggiunti su questo dispositivo: quelli del file si aggiungono (a parità di
`id` vince il file), sempre entro i 24. Compaiono nel gruppo **Aggiunti**, dopo animali e
piante, si personalizzano come gli altri, sono nei crediti della pagina *Info* con autore e
licenza e si tolgono con la **×** sulla loro scheda, dopo la conferma *Rimuovere…?* (se era
quello scelto, torna il gatto).

**Esporta personaggio** salva il personaggio scelto, incluso o aggiunto, come `<id>.pkc.json`:

- **Originale**: il manifest e il disegno così come sono;
- **Con le mie personalizzazioni**: i colori e le forme scelti diventano i predefiniti del
  manifest (il colore predefinito originale resta fra i campioni) e il disegno viene aggiornato
  di conseguenza, così anche aperto da solo mostra le forme scelte. Per un personaggio incluso
  nell'app l'`id` riceve un suffisso modificabile (`cat` → `cat-mio`), controllato con le
  regole degli `id`, così la copia si può aggiungere accanto all'originale. Autore e licenza
  restano sempre quelli dell'originale.

Un file esportato si riaggiunge senza errori (i test lo verificano per ogni personaggio incluso).
Nella versione web il file si scarica; nell'app nativa si sceglie dove salvarlo, e il comando
`export_character_to_file` scrive solo un JSON con `pkc`, `manifest` e `svg`, entro gli 80 KB,
in un file `.json`.

Per disegnarne uno: la guida
[Creare personaggi](guide/creare-personaggi.it.md) (in inglese:
[Creating characters](guide/creating-characters.en.md)). I personaggi della comunità sono
raccolti in [github.com/inalto/pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters).

## Per chi sviluppa

| Cosa | Dove |
| --- | --- |
| Motore: `new CharacterEngine(host, asset, { interactive, reducedMotion })`, poi `setConfig(config)`, `setState(state)`, `setOptions(...)`, `destroy()` | `src/characters/engine.ts` |
| Tonalità derivate e proprietà CSS | `src/characters/palette.ts` |
| Validatore | `src/characters/validate.ts` |
| Personaggi inclusi (le cartelle) | `src/characters/bundled.ts` |
| Registro, reattivo (inclusi + aggiunti): `listCharacters()`, `listBundledCharacters()`, `listImportedCharacters()`, `isImportedCharacter(id)`, `getCharacter(id)`, `defaultConfig(id)`, `resolveConfig(config)` | `src/characters/registry.ts` |
| File `.pkc.json`: lettura e controlli (`readCharacterFiles`, `checkCharacter`), preferenze (`normalizeImportedCharacters`), export (`bundleText`, `customizedCharacter`) | `src/characters/transfer.ts` |
| Scegliere e salvare i file (browser e Tauri) | `src/characters/files.ts` |
| Componente Vue: `<CharacterView :config :state :size :interactive :label :asset />` (`asset` disegna un personaggio non ancora nel registro, per l'anteprima) | `src/components/CharacterView.vue` |
| Test | `src/characters/__tests__/` |

Dettagli utili:

- Il motore inserisce nel documento un solo `<style data-pk-engine>` con le animazioni,
  qualunque sia il numero di personaggi in pagina.
- Tutti i personaggi di una finestra condividono un solo ascoltatore `pointermove` (passivo) e
  un solo ciclo `requestAnimationFrame`, che gira soltanto mentre le pupille si muovono e si
  ferma quando la scheda è nascosta.
- L'SVG inserito ha `pointer-events: none` e `aria-hidden="true"`: clic e nome accessibile
  appartengono all'elemento che lo ospita (`CharacterView` usa `role="img"` e `aria-label`
  quando riceve `label`).
- `CharacterView` legge le animazioni ridotte da `<html data-motion="reduced|full">` e, se
  l'attributo manca, da `prefers-reduced-motion`.
- La conversione puntatore → SVG è una funzione sostituibile (`options.mapper`), così i test
  girano anche in jsdom, dove `getScreenCTM` non esiste.

Per aggiungere un personaggio all'app:

1. copia `src/characters/_template` in `src/characters/<id>`;
2. disegna, aggiorna `manifest.json` (`id` uguale al nome della cartella);
3. `npx vitest run src/characters` finché non è verde;
4. guardalo in tutti gli stati, a 48 px e a 220 px, con colori chiari e scuri.

Non serve toccare altro codice.
