# Logo di Pomodoro Paws

*[English below](#pomodoro-paws-logo)*

Il marchio è un'impronta di zampa: quattro cuscinetti blu notte e, al posto del cuscinetto
principale, un cronometro rosso con la lancetta sull'una e mezza. Sotto o accanto, la scritta
**Pomodoro** in blu e **Paws** in rosso.

L'immagine di partenza, fornita dal proprietario, è `logo-source.webp` (1254 × 1254 px). I file SVG
sono ridisegnati a mano su quella griglia: forme semplici (ellissi, archi, rettangoli arrotondati),
nessun tracciato automatico e nessuna immagine incorporata.

## File

| File | Uso |
| --- | --- |
| `logo-mark.svg` | Il marchio da solo, quadrato, fondo trasparente. Da 48 px in su. |
| `logo-mark-dark.svg` | Come sopra, cuscinetti chiari (`#f4eadc`) per fondi scuri. |
| `logo-mark-small.svg` | Versione semplificata per 16–48 px: colori pieni, niente quadrante, tacche e riflesso; lancetta e perno più grossi, spazio fra cuscinetti e cronometro più largo. |
| `logo-mark-mono.svg` | Un solo colore (`#262e3c`); quadrante, tacche e lancetta sono fori trasparenti. Per ricolorare, cambiare i due `fill`. |
| `logo.svg`, `logo-dark.svg` | Marchio sopra la scritta, come nell'originale. Chiaro e per fondi scuri. |
| `logo-horizontal.svg`, `logo-horizontal-dark.svg` | Marchio a sinistra, scritta a destra, per intestazioni. |
| `app-icon.svg`, `app-icon.png` | Icona dell'app 1024 × 1024 sulla griglia Apple: lastra 824 × 824 con angoli di raggio 185, margine trasparente. Sorgente di `icon.icns`, `icon.png` e dei PNG desktop. |
| `app-icon-windows.svg` | Lastra quasi a tutta superficie: fotogrammi 48/64/256 di `icon.ico` e riquadri `Square*Logo.png`. |
| `app-icon-small.svg` | Marchio semplificato su lastra a tutta superficie: fotogrammi 16/24/32 di `icon.ico`, `32x32.png`, `favicon.ico`. |
| `app-icon-ios.svg` | Quadrato pieno, senza trasparenza (iOS applica la sua maschera): icone iOS e `apple-touch-icon.png`. |
| `android-foreground.svg`, `android-monochrome.svg` | Livelli dell'icona adattiva Android (tela 108 dp, marchio largo 58 dp, dentro il cerchio sicuro di 66 dp). Il fondo è il colore `#FBF8F6`. |
| `tools/` | Gli script che generano tutti i file qui sopra e le icone (vedi *Rigenerare*). |

## Colori

| Nome | Hex | Dove |
| --- | --- | --- |
| Blu notte | `#262e3c` | Cuscinetti, «Pomodoro», versione monocromatica |
| Rosso | `#d8352b` | «Paws», cronometro nelle versioni piatte (piccola, favicon) |
| Rosso corona | `#df382e` | Corona del cronometro |
| Cassa (sfumatura) | `#ef4b2e` → `#d8332c` → `#9d1527` | Cassa del cronometro, dall'alto a sinistra al basso |
| Quadrante (sfumatura) | `#ea4530` → `#cd2a2b` | Disco del quadrante |
| Bianco | `#ffffff` | Riflesso, tacche, lancetta, perno |
| Crema chiaro | `#f4eadc` | Cuscinetti e «Pomodoro» nelle varianti per fondi scuri |
| Lastra | `#fbf8f6` | Fondo delle icone dell'app |

## Scritta

La scritta dell'immagine originale non è un carattere esistente. È ricomposta in **Nunito**, il
carattere già incluso nell'app (`@fontsource-variable/nunito`, SIL Open Font License 1.1), istanza
variabile di peso 850 (fra ExtraBold e Black), spaziatura −0,02 em, «Pomodoro» e «Paws» separate da
29 unità. Nei file SVG la scritta è **convertita in tracciati**: non serve il carattere per
vederla. Per comporla di nuovo in un programma di grafica: Nunito, peso 850 (o ExtraBold 800).

## Misure minime

- `logo-mark.svg`: almeno 48 px di larghezza. Sotto, `logo-mark-small.svg` (leggibile fino a 16 px).
- `logo.svg`: almeno 160 px di larghezza.
- `logo-horizontal.svg`: almeno 140 px di larghezza (circa 30 px di altezza).

## Spazio di rispetto

Attorno al logo lasciare libero almeno quanto la corona del cronometro è larga (126 unità della
griglia, circa un sesto della larghezza del marchio). I file hanno già un piccolo margine, che non
sostituisce questo spazio.

## Sì e no

- Sì: usare i file così come sono, ingranditi o ridotti in proporzione.
- Sì: le varianti `-dark` sui fondi scuri, `logo-mark-mono.svg` quando serve un solo colore.
- No: cambiare i colori, togliere il rosso da «Paws», allungare o schiacciare.
- No: ricomporre la scritta con un altro carattere o con un'altra spaziatura.
- No: aggiungere contorni, ombre, effetti, o mettere il marchio su fondi che si confondono con il
  blu o con il rosso.
- No: usare `logo-mark.svg` sotto i 48 px (al suo posto `logo-mark-small.svg`).

## Griglia

Tutte le coordinate sono in unità della griglia dell'immagine originale (1254 × 1254, asse a
x = 626). Ogni file sceglie il suo ritaglio con il `viewBox`: il marchio usa `226 138 800 800`.

## Rigenerare

Gli script in `tools/` ricreano tutti gli SVG di questa cartella, le icone in `src-tauri/icons/`,
le risorse Android (`src-tauri/gen/android/app/src/main/res/`: icone di avvio e icona delle
notifiche `drawable/ic_stat_paws.xml`) e i file web (`public/`, `site/favicon.*`,
`site/img/logo-horizontal*.svg`). Servono `fontkit`, `sharp` e `@resvg/resvg-js`, che non sono
dipendenze del progetto: copiare `tools/` in una cartella temporanea, installarli lì, poi

```sh
npm i fontkit sharp @resvg/resvg-js
POMODORO_REPO=/percorso/del/repository node build.mjs   # logo*.svg
POMODORO_REPO=/percorso/del/repository node icons.mjs   # app-icon*.svg, android-*.svg
POMODORO_REPO=/percorso/del/repository node gen-icons.mjs  # PNG, .ico, iOS, Android, notifica
POMODORO_REPO=/percorso/del/repository node web.mjs     # favicon, icone web, logo del sito
```

`icon.icns` viene da `npx tauri icon design/app-icon.png -o <cartella temporanea>` (copiare solo
`icon.icns`). Gli altri file prodotti da `tauri icon` non vanno usati: ricava tutto da una sola
immagine, mentre Windows, iOS e Android hanno qui versioni proprie. Dopo un cambio delle icone
`cargo build` non ricompila da solo: tocca `src-tauri/build.rs` prima di ricostruire, altrimenti
l'eseguibile tiene l'icona vecchia. Per iOS, dopo `npx tauri ios init`, copia
`src-tauri/icons/ios/AppIcon-*.png` in `src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/`
(stessi nomi di file). L'immagine per le anteprime
social (`site/img/og.jpg`) è stata ricomposta a parte: stessa composizione di prima, con il logo al
posto del titolo.

## Licenza

Logo © Alain Martini. Il repository è sotto [licenza MIT](../LICENSE) e il README del progetto
dice che codice, personaggi inclusi, illustrazioni e suoni sono originali e sotto licenza MIT;
questi file seguono quindi la stessa licenza. Se il nome e il logo devono restare riservati (come
marchio) è una decisione ancora aperta del proprietario.

---

# Pomodoro Paws logo

The mark is a paw print: four navy toe pads and, in place of the main pad, a red stopwatch with
its hand at half past one. Below or beside it, the wordmark **Pomodoro** in navy and **Paws** in red.

The starting image, supplied by the owner, is `logo-source.webp` (1254 × 1254 px). The SVG files
are redrawn by hand on that grid: simple shapes (ellipses, arcs, rounded rectangles), no automatic
tracing and no embedded bitmap.

## Files

| File | Use |
| --- | --- |
| `logo-mark.svg` | The mark alone, square, transparent background. 48 px and up. |
| `logo-mark-dark.svg` | As above, light toe pads (`#f4eadc`) for dark backgrounds. |
| `logo-mark-small.svg` | Simplified for 16–48 px: flat colours, no dial, ticks or highlight; thicker hand and hub, wider gap between pads and stopwatch. |
| `logo-mark-mono.svg` | One colour (`#262e3c`); dial highlight, ticks and hand are transparent cut-outs. To recolour, change both `fill` values. |
| `logo.svg`, `logo-dark.svg` | Mark above the wordmark, as in the original. Light and dark-background versions. |
| `logo-horizontal.svg`, `logo-horizontal-dark.svg` | Mark left, wordmark right, for headers. |
| `app-icon.svg`, `app-icon.png` | 1024 × 1024 app icon on the Apple grid: 824 × 824 plate, corner radius 185, transparent margin. Source of `icon.icns`, `icon.png` and the desktop PNGs. |
| `app-icon-windows.svg` | Near full-bleed plate: the 48/64/256 frames of `icon.ico` and the `Square*Logo.png` tiles. |
| `app-icon-small.svg` | Simplified mark on a full-bleed plate: the 16/24/32 frames of `icon.ico`, `32x32.png`, `favicon.ico`. |
| `app-icon-ios.svg` | Full square, no transparency (iOS applies its own mask): iOS icons and `apple-touch-icon.png`. |
| `android-foreground.svg`, `android-monochrome.svg` | Android adaptive icon layers (108 dp canvas, mark 58 dp wide, inside the 66 dp safe circle). The background is the colour `#FBF8F6`. |
| `tools/` | The scripts that generate every file above and the icons (see *Regenerating*). |

## Colours

| Name | Hex | Where |
| --- | --- | --- |
| Navy | `#262e3c` | Toe pads, "Pomodoro", mono version |
| Red | `#d8352b` | "Paws", stopwatch in the flat versions (small, favicon) |
| Crown red | `#df382e` | Stopwatch crown |
| Case (gradient) | `#ef4b2e` → `#d8332c` → `#9d1527` | Stopwatch case, top left to bottom |
| Dial (gradient) | `#ea4530` → `#cd2a2b` | Dial disc |
| White | `#ffffff` | Highlight, ticks, hand, hub |
| Light cream | `#f4eadc` | Toe pads and "Pomodoro" in the dark-background variants |
| Plate | `#fbf8f6` | App icon background |

## Wordmark

The lettering in the original image is not an existing typeface. It is reset in **Nunito**, the
typeface the app already bundles (`@fontsource-variable/nunito`, SIL Open Font License 1.1),
variable instance weight 850 (between ExtraBold and Black), −0.02 em tracking, "Pomodoro" and
"Paws" 29 units apart. In the SVG files the wordmark is **converted to outlines**: no font is
needed to display it. To set it again in a design tool: Nunito, weight 850 (or ExtraBold 800).

## Minimum sizes

- `logo-mark.svg`: at least 48 px wide. Below that, `logo-mark-small.svg` (legible down to 16 px).
- `logo.svg`: at least 160 px wide.
- `logo-horizontal.svg`: at least 140 px wide (about 30 px tall).

## Clear space

Keep free around the logo at least the width of the stopwatch crown (126 grid units, about one
sixth of the mark's width). The files already include a small margin, which does not replace it.

## Do and don't

- Do: use the files as they are, scaled proportionally.
- Do: use the `-dark` variants on dark backgrounds, `logo-mark-mono.svg` where one colour is needed.
- Don't: change the colours, drop the red from "Paws", stretch or squash.
- Don't: reset the wordmark in another typeface or with other spacing.
- Don't: add outlines, shadows or effects, or place the mark on backgrounds that blend with the
  navy or the red.
- Don't: use `logo-mark.svg` below 48 px (use `logo-mark-small.svg`).

## Grid

All coordinates are in units of the original image's grid (1254 × 1254, axis at x = 626). Each
file picks its crop with the `viewBox`: the mark uses `226 138 800 800`.

## Regenerating

The scripts in `tools/` recreate every SVG in this folder, the icons in `src-tauri/icons/`, the
Android resources (`src-tauri/gen/android/app/src/main/res/`: launcher icons and the notification
icon `drawable/ic_stat_paws.xml`) and the web files (`public/`, `site/favicon.*`,
`site/img/logo-horizontal*.svg`). They need `fontkit`, `sharp` and `@resvg/resvg-js`, which are not
project dependencies: copy `tools/` to a temporary folder, install them there, then run the four
commands shown in the Italian section with `POMODORO_REPO` set to the repository path.

`icon.icns` comes from `npx tauri icon design/app-icon.png -o <temporary folder>` (copy only
`icon.icns`). Do not use the other files `tauri icon` writes: it derives everything from one
image, while Windows, iOS and Android have their own versions here. After changing the icons,
`cargo build` does not rebuild by itself: touch `src-tauri/build.rs` before building, or the
executable keeps the old icon. For iOS, after `npx tauri ios init`, copy
`src-tauri/icons/ios/AppIcon-*.png` into `src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/`
(same file names). The social preview image
(`site/img/og.jpg`) was recomposed separately: the same composition as before, with the logo in
place of the title.

## Licence

Logo © Alain Martini. The repository is under the [MIT licence](../LICENSE) and the project README
states that the code, bundled characters, illustrations and sounds are original and MIT-licensed;
these files therefore follow the same licence. Whether the name and logo should instead be
reserved (as a trademark) is an open decision for the owner.
