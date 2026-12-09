# PKC v1 — the character format

[Italiano](character-format.md) · **English**

PKC, the character format of Pomodoro Paws, is the standard the app uses to load its characters.
A character is a folder with two files:

```
src/characters/<id>/
  character.svg    the drawing, an ordinary SVG with a few data-pk-* attributes
  manifest.json    name, author, licence, the colours and shapes the user can change
```

The engine (`src/characters/engine.ts`) holds no code specific to any character: it reads the
`data-pk-*` attributes and does everything on its own. Any SVG that follows this page is
therefore **coloured, customised and animated automatically**:

- the colours the user picks are applied to the elements that declare a *slot*;
- the *shape variants* (ears, tail, accessories…) are switched on and off;
- the **eyes follow the pointer** (or the last touch) and blink now and then;
- the character breathes, wags, sways; it changes pace and pose when the user is working, on a
  break, or has just finished a session;
- with "reduced animations" colours, shapes and poses stay, but nothing moves.

To add a character to the app, create the folder: the registry finds it by itself and the test
`npx vitest run src/characters` validates it. Folders starting with `_` (like `_template`) do
not appear in the app.

To share a character, the two files travel together in a single file, `<id>.pkc.json`: whoever
uses the app adds it from *Personalizza → Aggiungi personaggio* (Customize → Add character),
without touching the code (see [The .pkc.json file](#the-pkcjson-file)).

*The app's interface is in Italian, so the names of its buttons and groups are given as they
appear on screen, with a translation in brackets the first time.*

Contents: [The SVG file](#the-svg-file) · [Colours](#colours) · [Eyes](#eyes) ·
[States](#states) · [Shape variants](#shape-variants) · [Motion](#motion) ·
[manifest.json](#manifestjson) · [Attribute table](#attribute-table) ·
[Complete example](#complete-example) · [Drawing tips](#drawing-tips) ·
[Inkscape](#inkscape) · [Figma](#figma) · [Validation rules](#validation-rules) ·
[Security](#security) · [The .pkc.json file](#the-pkcjson-file) ·
[Adding and exporting in the app](#adding-and-exporting-in-the-app) ·
[For developers](#for-developers)

## The SVG file

- A single SVG file, at most **60 KB**.
- The root is `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" data-pk="1">`.
  Every measure on this page is in viewBox units (200 × 200).
- Vector shapes only. Allowed elements: `svg` (the root only), `g`, `path`, `circle`,
  `ellipse`, `rect`, `line`, `polyline`, `polygon`, `defs`, `linearGradient`, `radialGradient`,
  `stop`, `clipPath`, `mask`, `use`, `symbol`, `title`, `desc`.
- No scripts, no `<style>`, no text (`<text>`: convert lettering to paths), no raster images,
  no `<foreignObject>`, no SMIL animation (`<animate>`…), no filters: the engine does the
  animating.
- No external references: `href` and `url(...)` may only point inside the file (`#fragment`).
  No fonts, no `@import`, no `data:`.
- In attributes (`style` included) only these CSS functions are allowed: `var()`, `rgb()`,
  `rgba()`, `hsl()`, `hsla()`, `calc()`, `url(#…)` and the transforms (`translate`,
  `translateX`, `translateY`, `scale`, `scaleX`, `scaleY`, `rotate`, `skew`, `skewX`, `skewY`,
  `matrix`). All the others are refused, starting with the ones that fetch something
  (`image-set()`, `image()`, `cross-fade()`…). In a `style` you may not use quotes or define
  custom properties (`--name: …`).
- `id`s are not required. If you use them (for `clipPath`, gradients, `<use>`) the engine
  renames them for every copy of the character on the page, so they cannot clash.
- At most **2000 drawn elements**, counting every copy a `<use>` makes (copies of copies
  included) and a `clipPath` or `mask` again for every element that uses it. A few KB of nested
  `<use>` would otherwise ask for millions of shapes and freeze the page. The bundled characters
  draw fewer than 200.
- **The file must look good opened on its own**, without the engine: it shows the character
  with the default colours and shapes, in the waiting state (`idle`). That is why every
  colourable element also has a plain colour, and everything that is not part of the default
  look carries `display="none"` (see [States](#states) and [Shape variants](#shape-variants)).

XML wants a value for every attribute: the "switch" attributes (`data-pk-eye`,
`data-pk-pupil`, `data-pk-blink`) are written with any value, by convention `"1"`.

## Colours

An element declares which *slot* its colour comes from:

```xml
<ellipse cx="100" cy="118" rx="60" ry="66"
         fill="#ffd76a" stroke="#e8b11b" stroke-width="4"
         data-pk-fill="body" data-pk-stroke="body-dark"/>
```

- `data-pk-fill="<slot>"` and/or `data-pk-stroke="<slot>"` tie the fill and the outline to a
  slot listed in `manifest.json`.
- The plain `fill` / `stroke` (an attribute, or `style="fill:#…"` as Inkscape writes it) is the
  colour you see when the file is opened alone: use the slot's default colour.
- The engine sets a CSS property on the root for every slot, `--pk-<slot>`, and makes the
  element point to `var(--pk-<slot>, <colour in the file>)`. Changing a colour costs a single
  write.
- Put on a `<g>`, the colour is inherited as usual in SVG.
- **Gradients**: to make a slot drive a gradient, put `data-pk-fill` on its `<stop>`s, each
  with an ordinary `stop-color`: the engine ties `stop-color` (not `fill`) to
  `var(--pk-<slot>, <stop-color in the file>)`. On a `<stop>` only `data-pk-fill` is used.

  ```xml
  <linearGradient id="pelo" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffd76a" data-pk-fill="body-light"/>
    <stop offset="1" stop-color="#e8b11b" data-pk-fill="body-dark"/>
  </linearGradient>
  <ellipse cx="100" cy="118" rx="60" ry="66" fill="url(#pelo)"/>
  ```

- `data-pk-fill` and `data-pk-stroke` have no effect, and are an error, on elements that are
  never drawn: `linearGradient`, `radialGradient`, `defs`, `clipPath`, `mask`, `title`,
  `desc`. For a `<use>` inheritance applies: it works only if the copied shapes have no colour
  of their own.

### Derived shades

From every slot the engine computes three shades (in `src/characters/palette.ts`), which can be
used in place of the slot itself:

| Reference | What it is | What it is for |
| --- | --- | --- |
| `<slot>` | the colour the user picked | surfaces |
| `<slot>-dark` | 20 points less lightness, a little less saturated. If the colour is very dark (lightness < 30%) it becomes 22 points **lighter** instead, so it stays visible | outlines, stripes, shadows |
| `<slot>-light` | halfway towards white | highlights, tips, light details |
| `<slot>-ink` | a very dark tone of the same hue, or a very light one when that contrasts more | lines drawn *on top of* the slot: eyebrows, mouth, the outline of the eyes |

Example: eyebrows with `data-pk-stroke="fur-ink"` stay readable on a white cat (dark line) and
on a black cat (light line). A slot cannot be named with one of these suffixes (`-dark`,
`-light`, `-ink`).

### Fixed colours

Elements **without** `data-pk-fill` / `data-pk-stroke` keep the colour in the file and adapt to
nothing: the whites of the eyes, highlights, cheeks, the shadow on the ground, props. Pick
colours that work on a light and on a dark background.

## Eyes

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

- `data-pk-eye` marks an eye (one element per eye). Inside there must be at least one
  `data-pk-pupil` element: it is the part that moves (pupil, iris and highlights together).
- `data-pk-eye-range` is the pupil's maximum travel from the centre, in viewBox units: one
  number (`"4"`, a circle) or two (`"4 5"`, horizontal and vertical). When missing it is 4; the
  maximum is 20 and at least one number must be greater than zero. To keep the pupil inside the
  eye: **range = radius of the eye − half the width of its outline − radius of the pupil**, once
  across and once up and down if the eye is oval. In the example below the eye has `rx` 13, `ry`
  15, an outline 3 wide and a pupil of radius 8.5: 13 − 1.5 − 8.5 = 3 across and 15 − 1.5 − 8.5
  = 5 up and down, so `"3 5"`. The range is measured from the pupil's drawn position; on the
  diagonals of an oval eye the pupil may brush the outline.
- The engine converts the pointer position to SVG coordinates (`getScreenCTM`), moves every
  pupil towards the pointer with a soft motion and keeps it inside the range. The farther the
  pointer, the closer the pupil gets to the edge (it reaches it at 90 units).
- The rest position is the drawn one. After 4 seconds without movement, or when the pointer
  leaves the window, the gaze returns to the centre. On touch screens the eyes look at the last
  touch and return to the centre after 2.5 seconds.
- Every eye looks on its own: with the pointer between the eyes the character goes cross-eyed.
- The `data-pk-pupil` element must not have a `transform` attribute (the engine uses it) and
  should not sit inside rotated or scaled groups.
- **Plants have a face too**: at least one eye with a pupil is required for everyone.

### Blinking

`data-pk-blink` marks what is squashed when the character blinks: the whole eye (white, pupil
and highlight), or a group that contains it, as in the example. At random intervals between 2.5
and 6 seconds the engine applies for 200 ms a vertical squash around the element's centre: the
eye closes by flattening, so a separately drawn eyelid is not needed (it would be the one to
flatten, leaving the eye open).

## States

The character is always in one of four states:

| State | When | Ideas |
| --- | --- | --- |
| `idle` | timer stopped | neutral pose |
| `focus` | a work session is running | computer, book, pencil, concentrated eyebrows |
| `break` | a break is running | cup of tea, happy closed eyes |
| `done` | a session has just ended | little stars, raised arms, open mouth |

```xml
<path data-pk-state="break" display="none" d="M64 110 Q76 96 88 110" stroke="#3c3420" stroke-width="4.5"/>
<g data-pk-state="idle focus done"> … open eyes … </g>
```

- `data-pk-state` lists, separated by spaces, the states in which the element is visible.
  Elements without this attribute are always visible.
- An element that does **not** list `idle` must have `display="none"` in the file (`style="display:none"`
  is fine too): that way the file opened alone shows the waiting pose. On load the engine
  removes these `display`s and manages visibility itself from then on.
- The engine writes the current state on the root, in `data-pk-current-state`, and changes the
  pace of every animation (see [Motion](#motion)).
- The characters bundled with the app must react to `focus`, `break` and `done` with at least
  one element each.

## Shape variants

```xml
<g data-pk-variant-group="tuft" data-pk-variant="none"/>
<g data-pk-variant-group="tuft" data-pk-variant="curl" display="none">
  <path d="M100 52 C94 34 108 24 116 34" stroke="#e8b11b" stroke-width="7"/>
</g>
```

- `data-pk-variant-group` is the name of the group of choices, `data-pk-variant` the option.
  Both are always needed.
- For every group the engine shows **one** option only: the one the user picked, or the
  manifest's default.
- The same option may appear in several elements (for example the back and the front of an
  ear, at different points of the drawing order): they switch on together.
- The "nothing" option is an empty group: every option in the manifest must exist in the SVG.
- In the file, the non-default options have `display="none"`; the default one does not.
- Variants and states can be nested (an accessory with a part visible only in `done`).

## Motion

`data-pk-anim` hooks an element (usually a `<g>`) to a looping animation, light and always the
same for every character, so the whole stays consistent.

| Value | Motion in `idle` | Base duration | Default pivot |
| --- | --- | --- | --- |
| `breathe` | widens slightly (1.2% × 2.8%) and back | 4 s | bottom centre |
| `sway` | swings ±2.5° | 5 s | bottom centre |
| `bob` | rises 2.5 units and sinks back | 3.6 s | — |
| `wag` | rotates ±7° (tails, wings, leaves) | 2.2 s | bottom centre: **give `data-pk-origin`** |
| `float` | rises 5 units and fades (steam, little stars, "zzz") | 3 s | — |
| `wiggle` | stays still, then a little shake at the end of the cycle | 2.4 s | bottom centre |

Options, valid only together with `data-pk-anim`:

- `data-pk-origin="x y"` — the pivot of rotation/scale (for example the point where the tail
  joins the body), in the element's own coordinate system. It matches viewBox units only if no
  element that contains it has a `transform` attribute: that is why **an element with
  `data-pk-origin` cannot sit inside a transformed group** (remove the `transform` from the
  groups around it, or apply it to the shapes). Without `data-pk-origin` the pivot is the
  centre of the element's bottom edge.
- `data-pk-speed="n"` — a speed multiplier from 0.25 to 4 (default 1).
- `data-pk-phase="n"` — from 0 to 1: shifts the start of the cycle, so that two identical
  elements (two little stars, two paws) do not move in unison.

The state changes the pace of everything, without you doing anything:

| State | Effect |
| --- | --- |
| `idle` | base durations |
| `focus` | everything a bit quicker (durations × 0.85). `bob` becomes a small downward "at work" nod (1.2 s) and `wiggle` a quick up-and-down tapping, as on a keyboard (0.46 s) |
| `break` | everything slower (durations × 1.6): deep breathing, a lazy tail |
| `done` | everything livelier (durations × 0.6) and **a hop of joy** of the whole character, once |

Rules:

- an element with `data-pk-anim`, `data-pk-blink` or `data-pk-pupil` must not have a `transform`
  attribute (the engine would overwrite it): if you need one, put it on a `<g>` around it;
- an element can have only one of these three roles; they can be nested, though (a head doing
  `bob` inside a body doing `breathe`);
- animations go slightly outside the drawing: leave a few units of margin at the edges.

### Reduced animations

If the user (or the operating system) asks for less motion, the engine starts no loop, does not
blink and leaves the pupils in the centre. Colours, variants and states work as usual: the pose
changes, but without moving.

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

| Field | Type | Notes |
| --- | --- | --- |
| `pkc` | `1` | format version |
| `id` | text | lower-case letters, digits and dashes; equal to the folder name |
| `name` | text | the name shown to the user, in Italian for the bundled characters; one text only, shown as written |
| `kind` | `"animal"` \| `"plant"` | `"plant"` for plants and fungi (a cactus, a tomato, a mushroom); `"animal"` for everything else, a little ghost or a teapot with a face included. The app uses it to split the bundled characters into *Animali* and *Piante* (Animals, Plants) and shows it as *Tipo* (Type) when a character is added; added characters always go in the *Aggiunti* (Added) group, whatever their kind. The drawing rules are the same |
| `author`, `license` | text | credits for the drawing, shown in the app |
| `colors[]` | list, may be empty | the slots the user can change |
| `colors[].slot` | text | lower-case words separated by dashes (`fur`, `ear-inner`); it cannot end in `-dark`, `-light`, `-ink` |
| `colors[].label` | text | label shown next to the swatches |
| `colors[].default` | `#rrggbb` | default colour, six hexadecimal digits |
| `colors[].presets` | list of `#rrggbb` | optional: the colours offered as swatches |
| `variants[]` | list, may be empty | the groups of shapes |
| `variants[].group` | text | like the slots |
| `variants[].label` | text | label |
| `variants[].default` | text | must be one of the `options[].id` |
| `variants[].options[]` | at least two | `id` (like the slots) and `label` |

The TypeScript type is `CharacterManifest` in `src/types.ts`. The user's choice is a
`CharacterConfig`: `{ id, colors: { slot: "#rrggbb" }, variants: { group: "option" } }`.

## Attribute table

| Attribute | Where | Value | Effect |
| --- | --- | --- | --- |
| `data-pk` | root `<svg>` | `1` | declares the format version |
| `viewBox` | root `<svg>` | `0 0 200 200` | coordinate system shared by all characters |
| `data-pk-fill` | shapes and groups; the `<stop>`s of a gradient | `<slot>`, `<slot>-dark`, `<slot>-light`, `<slot>-ink` | the fill follows the slot (on a `<stop>`: its `stop-color`) |
| `data-pk-stroke` | shapes and groups (not `<stop>`s) | as above | the outline follows the slot |
| `data-pk-eye` | one element per eye | `1` | the eye: it contains the pupil |
| `data-pk-eye-range` | `data-pk-eye` element | `r` or `rx ry`, from 0 to 20 (default 4) | maximum travel of the pupil |
| `data-pk-pupil` | inside a `data-pk-eye` | `1` | the part that follows the pointer |
| `data-pk-blink` | the whole eye, or a group that contains it | `1` | squashed at every blink |
| `data-pk-state` | any element | one or more of `idle focus break done` | visible only in those states |
| `data-pk-variant-group` | any element | group name | together with `data-pk-variant` |
| `data-pk-variant` | any element | option name | visible only if it is the chosen option |
| `data-pk-anim` | any element except the root | `breathe` `sway` `bob` `wag` `float` `wiggle` | looping animation |
| `data-pk-origin` | `data-pk-anim` element, not inside groups with a `transform` | `x y` | pivot of the animation |
| `data-pk-speed` | `data-pk-anim` element | `0.25` to `4` | relative speed |
| `data-pk-phase` | `data-pk-anim` element | `0` to `1` | offset of the cycle |
| `display="none"` | elements with a state or a variant | — | hides in the file whatever is not the default look |

Attributes the engine writes (do not put them in the file): `data-pk-current-state` and
`data-pk-motion` (`full` / `reduced`) on the root, the class `pk-root`, the class `pk-blink`
during a blink.

## Complete example

A chick with two colours, one variant, eyes that follow the pointer, a flapping wing and a
reaction for every state. The Italian specification's copy of this example is checked by the
tests of the app's repository: if it stops following the format, the suite fails. This copy has
the same code, with the comments translated.

`character.svg`

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" data-pk="1"
     fill="none" stroke-linecap="round" stroke-linejoin="round">

  <!-- Fixed colour (no data-pk-fill): the shadow always stays the same. -->
  <ellipse cx="100" cy="186" rx="48" ry="6" fill="#4a3a33" opacity="0.12"/>

  <!-- The whole chick breathes. -->
  <g data-pk-anim="breathe">

    <!-- Shape variant "tuft": the engine shows only one. The default one ("none")
         is visible in the file, the other has display="none". -->
    <g data-pk-variant-group="tuft" data-pk-variant="none"/>
    <g data-pk-variant-group="tuft" data-pk-variant="curl" display="none">
      <path d="M100 52 C94 34 108 24 116 34" stroke-width="7" stroke="#e8b11b" data-pk-stroke="body-dark"/>
    </g>

    <!-- Feet: slot "beak". -->
    <path d="M84 180 V190 M116 180 V190" stroke-width="6" stroke="#b75f21" data-pk-stroke="beak-dark"/>

    <!-- Body: fill in the slot "body", outline in the derived shade "body-dark". -->
    <ellipse cx="100" cy="118" rx="60" ry="66" stroke-width="4" fill="#ffd76a" data-pk-fill="body" stroke="#e8b11b" data-pk-stroke="body-dark"/>

    <!-- Wing that flaps around the point where it is attached (data-pk-origin). -->
    <g data-pk-anim="wag" data-pk-origin="150 122" data-pk-speed="0.8">
      <ellipse cx="160" cy="136" rx="12" ry="22" stroke-width="4" fill="#fbe9b8" data-pk-fill="body-light" stroke="#e8b11b" data-pk-stroke="body-dark"/>
    </g>

    <!-- Cheeks: fixed colour. -->
    <ellipse cx="60" cy="128" rx="9" ry="6" fill="#f58f8a" opacity="0.5"/>
    <ellipse cx="140" cy="128" rx="9" ry="6" fill="#f58f8a" opacity="0.5"/>

    <!-- Open eyes: visible in every state except "break". -->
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

    <!-- On a break: closed, happy eyes. Not part of the "idle" pose, so display="none". -->
    <path data-pk-state="break" display="none" d="M64 110 Q76 96 88 110 M112 110 Q124 96 136 110"
          stroke-width="4.5" stroke="#3c3420" data-pk-stroke="body-ink"/>

    <!-- At work: concentrated eyebrows. -->
    <path data-pk-state="focus" display="none" d="M66 82 L84 86 M134 82 L116 86"
          stroke-width="4" stroke="#3c3420" data-pk-stroke="body-ink"/>

    <!-- Beak. -->
    <path d="M90 124 H110 L100 136 Z" stroke-width="3" fill="#f0914e" data-pk-fill="beak" stroke="#b75f21" data-pk-stroke="beak-dark"/>
  </g>

  <!-- End of session: a little star that floats. -->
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

Two more references in the repository:

- `src/characters/_template/` — the smallest possible character (a little ball with two eyes),
  commented line by line. Copy it to start.
- `src/characters/cat/` — the app's cat: six colour slots, four groups of variants (ears, tail,
  coat, accessory), props for every state.

## Drawing tips

The character is shown from 48 px to 220 px: 48 px in the shape thumbnails in *Personalizza*,
64 px in the character list, about 96 px in the mini window, up to 200 px on the Timer page and
220 px in the preview.

- **Big, solid shapes.** A big head, a small body, big eyes with a white highlight: that is what
  stays readable at 48 px.
- **Strokes at least 3 units wide**, better 4, with rounded ends and joins
  (`stroke-linecap="round" stroke-linejoin="round"`). No thin details.
- **Coloured outlines**: use `<slot>-dark` instead of black; the effect is softer and follows
  the chosen colour.
- **Face lines with `-ink`**: mouth, eyebrows and the outline of the eyes must be readable on
  whatever colour the user picks for the slot they are drawn on. Do not let a patch of another
  slot pass under these lines.
- **Keep the face clear**: props (computer, cup) go low or to the side.
- **Eyes**: a fixed light background, a big dark pupil, a range of 3–5 units.
- **Margins**: keep the drawing between 8 and 192 units and rest it on the ground around
  y = 188, with a fixed oval shadow. The `done` hop lifts the character by 5%.
- **Variants**: try every combination; two variants from different groups must not cover each
  other (a bow and a scarf in the same spot belong in the same group).
- **Drawing order**: what is behind comes first in the file. A tail behind the body is written
  before the body.
- To cut a patch to the shape of the body, use a `clipPath` defined in the file.
- All original: no paths, logos or characters taken from other works.

## Inkscape

1. *File → Document Properties*: width and height 200 px, scale 1, so that the viewBox is
   `0 0 200 200`.
2. Draw using groups (Ctrl+G) for the parts that move or change.
3. Open the *XML Editor* (Ctrl+Shift+X), select the element and add the `data-pk-…` attributes
   with **+**. For the switch attributes write `1` as the value. On the root `svg:svg` add
   `data-pk` = `1`.
4. Inkscape writes colours as `style="fill:#…"`: that is fine, the engine recognises them.
5. To hide whatever is not the default look use the eye in the *Layers and Objects* panel:
   Inkscape writes `style="display:none"`, which the format accepts.
6. Convert text to paths (*Path → Object to Path*), do not use filters (blurs, shadows) or
   embedded images, and do not apply transformations directly to elements with `data-pk-anim`,
   `data-pk-blink` or `data-pk-pupil`.
7. Save as **Plain SVG**, not "Inkscape SVG": Inkscape's private elements
   (`sodipodi:namedview`, `metadata`) are not part of the format. With *Optimized SVG* check
   that the `data-pk-*` attributes are still there.
8. Run the tests: the list of errors says exactly what is missing.

## Figma

1. Draw in a 200 × 200 frame and give the layers meaningful names (`eye-left`, `pupil-left`,
   `tail`).
2. No effects (shadows, blurs), no image fills; convert text to outlines.
3. Export the frame as SVG with the option **Include "id" attribute**: the layer names become
   `id`s and you find the elements in the file at once.
4. Figma does not export custom attributes: open the file in a text editor and add by hand
   `data-pk="1"` on the root and the `data-pk-…` attributes on the right elements. Also add
   `display="none"` to the states and variants that are not the default.
5. The `id`s, `clipPath`s and masks generated by Figma may stay. `width` and `height` on the
   root are ignored.

## Validation rules

`validateCharacter(svgText, manifest)` in `src/characters/validate.ts` returns the list of
problems (empty = valid). The rules:

**File**

1. The file is not empty and weighs at most 60 KB.
2. It is well-formed XML and the root is `<svg>` in the SVG namespace.
3. The root has `data-pk="1"` and `viewBox="0 0 200 200"`.
4. It contains only the allowed elements (see [The SVG file](#the-svg-file)); no nested
   `<svg>`; at most 256 levels of elements inside one another. Counting every copy a `<use>`
   makes and every `clipPath` / `mask` redrawn for every reference, the drawn elements are at
   most 2000, and no reference leads back to itself.
5. No `on…` attribute, no `href` / `xlink:href` that does not start with `#`, no `url(...)`
   that does not point to `#…`, no `javascript:`, `data:`, `@import`, `xml:base`; no CSS
   function outside the allowed list (see [The SVG file](#the-svg-file)) and, in `style`
   attributes, no quotes and no custom properties.

**Colours**

6. Every `data-pk-fill` / `data-pk-stroke` has a valid name and its base slot is declared in
   `manifest.colors`.
7. Every slot in the manifest is used at least once (even only through a derived shade).
8. An element tied to a slot also has a plain colour (`fill` / `stroke` as an attribute or in
   the `style`; `stop-color` for a `<stop>`), different from `none` and without `var(...)`. A
   `<stop>` uses only `data-pk-fill`; `linearGradient`, `radialGradient`, `defs`, `clipPath`,
   `mask`, `title` and `desc` carry neither `data-pk-fill` nor `data-pk-stroke`.
9. In the manifest: unique slots, a valid and non-reserved name, a label, a `default` in
   `#rrggbb` format, `presets` (if present) all `#rrggbb`.

**Variants**

10. `data-pk-variant-group` and `data-pk-variant` always appear together, with valid names.
11. Every group and option drawn is declared in `manifest.variants`.
12. Every option in the manifest has at least one element in the SVG.
13. In the manifest: unique groups, at least two options with unique `id`s and a label, a
    `default` among the options.

**States and the look of the file**

14. `data-pk-state` lists only `idle`, `focus`, `break`, `done` (at least one).
15. An element that is not part of the default look (a non-default variant, or a state without
    `idle`) is hidden with `display="none"`; one that is part of it is not hidden.

**Eyes**

16. There is at least one `data-pk-eye` with a `data-pk-pupil` inside: it holds for animals and
    for plants.
17. Every `data-pk-eye` contains a pupil; every `data-pk-pupil` sits inside an eye; eyes are
    not nested; an element is not both eye and pupil.
18. `data-pk-eye-range`, if present, is made of one or two numbers between 0 and 20, not all
    zero.

**Motion**

19. `data-pk-anim` is one of `breathe`, `sway`, `bob`, `wag`, `float`, `wiggle`.
20. `data-pk-origin` is two numbers; `data-pk-speed` is between 0.25 and 4; `data-pk-phase` is
    between 0 and 1; all three require `data-pk-anim` on the same element.
21. An element has at most one of `data-pk-anim`, `data-pk-blink`, `data-pk-pupil`, has no
    `transform` attribute and is not the root. An element with `data-pk-origin` has, below the
    root, no ancestors with a `transform` attribute.

**Manifest**

22. `pkc` is `1`; `id` is made of lower-case letters, digits and dashes; `name`, `author`,
    `license` are not empty; `kind` is `animal` or `plant`; `colors` and `variants` are lists.

For the characters bundled with the app, the tests add: `id` equal to the folder name, author
and licence present, at least one element for each of the states `focus`, `break`, `done`.

## Security

A character is a file that could come from anyone, so the engine does not trust it: before
inserting it in the page it parses it with `DOMParser` (as `image/svg+xml`) and cleans it
(`sanitizeSvg`):

- it refuses whatever has no `<svg>` root;
- it removes every element outside the allowed list: `script`, `foreignObject`, `iframe`,
  `object`, `embed`, `audio`, `video`, `style`, `image`, `text`, `a`, SMIL animations…;
- it removes comments, processing instructions (`<?xml-stylesheet …?>`) and CDATA sections;
- it removes every `on…` attribute, every `href` / `xlink:href` that is not a `#fragment` of
  the same document and every value with external `url(...)`, `javascript:`, `data:`, `@import`;
- it removes every attribute whose value uses a CSS function outside the allowed list (so
  `image-set()`, `image()`, `cross-fade()` and the like never reach the page) and every `style`
  with quotes, escape sequences or custom properties (`--name: …`), which could hide an address
  behind a `var()`.

On top of that, the app's page declares a *Content Security Policy* that allows loading
images, fonts and scripts only from the app itself: even an address that slipped past the checks
would not be requested.

The file therefore cannot run code or make network requests. A file that does not pass
validation is still shown as far as possible, without the removed parts.

A character **added by the user** goes through stricter checks: if it does not pass validation
it is refused as a whole, and nothing reaches the app (see below).

## The .pkc.json file

A character to share is **a single file**, `<id>.pkc.json` (for example `pulcino.pkc.json`):
JSON in UTF-8, at most **80 KB**, with three fields.

```
{
  "pkc": 1,
  "manifest": { "pkc": 1, "id": "pulcino", "name": "Pulcino", … },
  "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 200\" data-pk=\"1\">…</svg>"
}
```

| Field | Content |
| --- | --- |
| `pkc` | `1`, the version of the file format |
| `manifest` | the content of `manifest.json`, as described [above](#manifestjson) |
| `svg` | the text of `character.svg`, as a JSON string |

The file name is the manifest's `id` followed by `.pkc.json`. Other fields, in the file or in
the manifest, are not an error but are ignored and not kept. The same format is used by the
community collection,
[github.com/inalto/pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters).

## Adding and exporting in the app

Everything is in *Personalizza* (Customize). The **Aggiungi personaggio** (Add character) button
is in the *Personaggio* (Character) card, under the list («Aggiunti: n di 24», Added: n of 24,
appears next to it once there is at least one, together with the links *Personaggi della
comunità* and *Guida per creare un personaggio*); **Esporta personaggio** (Export character) is
further down, in the card named after the chosen character, under *Sorprendimi* (Surprise me)
and *Ripristina predefiniti* (Restore defaults).

**Aggiungi personaggio** accepts a `.pkc.json` file, or `character.svg` and `manifest.json`
chosen together (files are told apart by their content, not by their name). Before saving
anything the app:

1. refuses files over 80 KB (in total), files that are not JSON, newer format versions (`pkc`
   greater than 1) and `DOCTYPE` / `ENTITY` declarations in the drawing;
2. reads the JSON discarding the keys `__proto__`, `constructor` and `prototype`, wherever they
   are;
3. passes the drawing and the manifest to the validator (all the [rules](#validation-rules));
   besides that, `id`, slots, groups and options cannot be called `constructor` or `prototype`,
   the `id` is at most 64 characters long, names, labels, author and licence at most 200, with
   no control characters (not even line breaks) and none of the characters that force the
   direction of text (U+202A–U+202E, U+2066–U+2069), which elsewhere in the app would flip the
   text around them;
4. cleans the drawing with the same `sanitizeSvg` as the engine, rebuilds the manifest with the
   known fields only and validates the result again. **The cleaned drawing** is what is saved,
   never the file as it arrived.

If a check fails, the app shows *Questo personaggio non può essere aggiunto* (This character
cannot be added) with the reasons (the validator's are in English, as in the tests) and saves
nothing. If it passes, it shows a preview with the character drawn, name, type, author, licence
and identifier, and asks for confirmation with **Aggiungi** (Add) or **Sostituisci** (Replace,
see below) and **Annulla** (Cancel).

- An `id` equal to that of a character bundled with the app is refused: to add a variant of one,
  just change the `id` in the manifest.
- An `id` equal to that of a character already added asks **Sostituire?** (Replace?): the new
  one takes the place of the old one, in the same position; the colours and shapes chosen stay,
  if they are still valid.
- At most **24** characters can be added: each one travels in the preferences, which the app
  saves at every change. With 24 already added, the app asks you to remove one before adding
  another; replacing one is always possible.

The added characters live in the preferences (`prefs.importedCharacters`, by `id`: manifest,
cleaned drawing, date added). Every time the preferences are loaded, including those that come
with a history import, every entry is validated and cleaned again and those that do not pass are
discarded: a hostile or damaged preferences blob can neither block the app nor bring active
content into the page. Applying the settings of an imported history does not remove the
characters added on this device: those in the file are added (on equal `id` the file wins),
always within the 24. They appear in the **Aggiunti** group, after animals and plants, are
customised like the others, are in the credits of the *Info* page with author and licence and
are removed with the **×** on their card, after the *Rimuovere…?* (Remove…?) confirmation (if it
was the chosen one, the cat comes back).

**Esporta personaggio** saves the chosen character, bundled or added, as `<id>.pkc.json`:

- **Originale** (Original): the manifest and the drawing as they are;
- **Con le mie personalizzazioni** (With my customisations): the colours and shapes chosen become
  the manifest's defaults (the original default colour stays among the presets) and the drawing
  is updated to match, so that even opened alone it shows the chosen shapes. For a character
  bundled with the app the `id` gets an editable suffix (`cat` → `cat-mio`), checked with the
  rules for `id`s, so that the copy can be added next to the original. Author and licence always
  stay those of the original.

An exported file can be added again without errors (the tests check it for every bundled
character). In the web version the file is downloaded; in the native app you choose where to
save it, and the `export_character_to_file` command writes only a JSON with `pkc`, `manifest`
and `svg`, within 80 KB, to a `.json` file.

To draw one: the guide
[Creating characters](guide/creating-characters.en.md) (in Italian:
[Creare personaggi](guide/creare-personaggi.it.md)). The community's characters are collected in
[github.com/inalto/pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters).

## For developers

| What | Where |
| --- | --- |
| Engine: `new CharacterEngine(host, asset, { interactive, reducedMotion })`, then `setConfig(config)`, `setState(state)`, `setOptions(...)`, `destroy()` | `src/characters/engine.ts` |
| Derived shades and CSS properties | `src/characters/palette.ts` |
| Validator | `src/characters/validate.ts` |
| Bundled characters (the folders) | `src/characters/bundled.ts` |
| Registry, reactive (bundled + added): `listCharacters()`, `listBundledCharacters()`, `listImportedCharacters()`, `isImportedCharacter(id)`, `getCharacter(id)`, `defaultConfig(id)`, `resolveConfig(config)` | `src/characters/registry.ts` |
| The `.pkc.json` file: reading and checks (`readCharacterFiles`, `checkCharacter`), preferences (`normalizeImportedCharacters`), export (`bundleText`, `customizedCharacter`) | `src/characters/transfer.ts` |
| Picking and saving files (browser and Tauri) | `src/characters/files.ts` |
| Vue component: `<CharacterView :config :state :size :interactive :label :asset />` (`asset` draws a character not yet in the registry, for the preview) | `src/components/CharacterView.vue` |
| Tests | `src/characters/__tests__/` |

Useful details:

- The engine inserts a single `<style data-pk-engine>` with the animations in the document,
  whatever the number of characters on the page.
- All the characters of a window share one (passive) `pointermove` listener and one
  `requestAnimationFrame` loop, which runs only while pupils are moving and stops when the tab is
  hidden.
- The inserted SVG has `pointer-events: none` and `aria-hidden="true"`: clicks and the
  accessible name belong to the element that hosts it (`CharacterView` uses `role="img"` and
  `aria-label` when it receives `label`).
- `CharacterView` reads reduced animations from `<html data-motion="reduced|full">` and, if the
  attribute is missing, from `prefers-reduced-motion`.
- The pointer → SVG conversion is a replaceable function (`options.mapper`), so the tests also
  run in jsdom, where `getScreenCTM` does not exist.

To add a character to the app:

1. copy `src/characters/_template` to `src/characters/<id>`;
2. draw, update `manifest.json` (`id` equal to the folder name);
3. `npx vitest run src/characters` until it is green;
4. look at it in every state, at 48 px and at 220 px, with light and dark colours.

No other code needs touching.
