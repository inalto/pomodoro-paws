# Creating a character for Pomodoro Paws

*Versione italiana: [creare-personaggi.it.md](creare-personaggi.it.md)*

This guide takes you from a blank canvas to a character that blinks, follows the pointer with
its eyes and changes pose along with the timer. It is written for people who are at home in
Inkscape or Figma and do not program: there is no code to write, only a drawing to label.

This guide is meant to be enough on its own: everything you need to draw, test and publish a
character is here, in English. The complete, dry specification of the format is
[character-format.en.md](../character-format.en.md) (in Italian:
[character-format.md](../character-format.md)): the links that point there are for the fine
print.

**Contents**

1. [What you will make](#1-what-you-will-make)
2. [The five-minute version](#2-the-five-minute-version)
3. [Step by step: a snail](#3-step-by-step-a-snail)
   — [canvas](#31-the-canvas) · [drawing](#32-drawing-bold-shapes-sturdy-lines) ·
   [colours](#33-colours-the-slots) · [eyes](#34-eyes-pupils-and-range) ·
   [blinking](#35-blinking) · [states](#36-states-and-props) ·
   [variants](#37-shape-variants-and-accessories) · [motion](#38-motion-hooks-and-pivots) ·
   [manifest](#39-the-manifest-field-by-field)
4. [Tool notes: Inkscape and Figma](#4-tool-notes-inkscape-and-figma)
5. [Testing your character](#5-testing-your-character)
6. [Before you share](#6-before-you-share)
7. [Quick reference](#7-quick-reference)

---

## 1. What you will make

![The example snail in the four timer states and, below, with colours and shapes picked by a user](img/hero.png)

A character is two files:

- **`character.svg`** — the drawing. A normal SVG, with a few `data-pk-…` attributes on the
  parts that should change colour, move, or show up only at certain moments.
- **`manifest.json`** — the fact sheet: name, author, licence, and the colours and shapes the
  user will be able to change.

You draw and you label. The app does everything else, by itself and in the same way for every
character:

- it applies the colours the user picks, and works out the matching shades for outlines,
  highlights and face lines;
- it switches on one shape per group of variants (a spiral shell *or* a dotted one);
- it makes the pupils follow the pointer (or the last touch) and blinks the eyes at random
  intervals, between 2.5 and 6 seconds;
- it makes the parts you marked breathe, sway and float;
- it shows the right pose while the user works, takes a break or has just finished, changes
  the tempo of every movement and, when a session ends, makes the whole character hop;
- if the user asked for reduced motion, it keeps colours, shapes and poses and stops
  everything else.

The example in this guide is a snail drawn for the purpose. Its files are here, ready to open
and take apart:

- [img/snail/character.svg](img/snail/character.svg)
- [img/snail/manifest.json](img/snail/manifest.json)
- [img/snail.pkc.json](img/snail.pkc.json) — the same two files in one, in the form you hand
  to the app (see [Testing your character](#5-testing-your-character))

Like every community character, the snail is released under CC BY 4.0.

**What you need:** a vector drawing program (Inkscape, Figma, or any other that exports SVG)
and a text editor for touch-ups. For testing, the tools of the characters repository, which
need Node.js, and the app itself for the last check.

---

## 2. The five-minute version

If you just want to see how it works, start from the template: a blob with two eyes that
already has everything it needs.

![The template as it comes, with a new outline, with a new colour](img/quickstart.png)

1. **Get the template.** It lives in the characters repository,
   [pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters). With
   Node.js, `npm run new -- your-id` creates the folder `characters/your-id/` with a copy of
   it (the full commands are in [section 5](#5-testing-your-character)). Without Node.js, copy
   the folder `characters/_template/` by hand and give the copy the name of your character:
   lower-case letters, digits and dashes only.
2. **Change the outline.** Open `character.svg`. The body is a single path, the one with
   `data-pk-fill="body"`: move its nodes in your drawing program, or replace the value of `d`
   with another one. For the shape in the middle of the picture:

   ```
   d="M100 40 C116 40 128 52 140 78 C156 112 172 132 172 152 C172 174 150 182 100 182 C50 182 28 174 28 152 C28 132 44 112 60 78 C72 52 84 40 100 40 Z"
   ```

   Leave the eyes alone: they are ready to go.
3. **Change the fact sheet.** In `manifest.json` make sure that the `id` (the same as the
   folder name), the `name` and the `author` are yours: `npm run new` fills them in, in a
   copy made by hand you write them yourself. Under `colors` write another `default`, for
   example `#f4d77a`.
4. **Look at it.** Drag `character.svg` into a browser tab and you see the still drawing. To
   see it alive, run `npm run play -- your-id` and open the page it writes, or add the
   character to the app: *Personalizza → Aggiungi personaggio* (Customize → Add character).
   Both are explained in [section 5](#5-testing-your-character). It breathes, blinks, follows
   you with its eyes and closes them on a break, and you did nothing else.

The template is small, but it already answers every state of the timer: one colour slot
(`body`), two eyes with a pupil and a blink, a breathing loop, closed eyes for the break,
concentrated brows for work, and a sparkle that floats when a session ends. The rest of this
guide shows how each of those pieces is built, along with the ones the template leaves out.

> **There are two templates, and they are not the same.** The app's repository has one of its
> own, in `src/characters/_template/`: it is the starter for the characters built into the app,
> so its licence is MIT and it has no brows and no sparkle. A character started from that one
> fails the checks of the characters repository (wrong licence, `focus` and `done` that look
> like `idle`). For a community character, always start from `npm run new` or from
> `characters/_template/` in the characters repository.

---

## 3. Step by step: a snail

Let's build the snail from the picture above, from scratch. Each step quotes real lines from
its `character.svg`.

### 3.1 The canvas

![The 200 × 200 canvas, the margin between 8 and 192, and the ground line](img/canvas.png)

All characters share one canvas: a square of **200 × 200 units**. The first line of the file
says so, and it has to look like this:

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" data-pk="1" fill="none" stroke-linecap="round" stroke-linejoin="round">
```

- `viewBox="0 0 200 200"` is required, with exactly these numbers. Every measure in this
  guide is in these units.
- `data-pk="1"` declares that the file follows the character format, version 1.
- `fill="none"`, `stroke-linecap="round"` and `stroke-linejoin="round"` are optional, but
  worth setting here once and for all: lines get round ends and nothing is filled by
  accident.
- `width` and `height` on the root, if your program writes them, do no harm: the app ignores
  them.

Where to draw:

- keep everything **between 8 and 192**, across and down. The looping movements reach a
  little beyond the drawing (breathing stretches it by 2.8% in height, a swinging antenna
  sweeps sideways), and the margin keeps them off the edge of the picture. The hop at the end
  of a session is another matter: it lifts the whole picture by 5% (10 units), more than the
  margin, and that is fine. The app does not cut a character off at the edge of its canvas,
  so the hop simply rises above it for a moment;
- stand the character **on the ground around y = 188**, with an oval shadow under it. Ours:

  ```xml
  <ellipse cx="106" cy="187" rx="76" ry="7" fill="#4a3a33" opacity="0.12"/>
  ```

The file may weigh at most **60 KB** (61,440 bytes). That is generous: a character usually
weighs between 8 and 20 KB. The finished snail is 7.5 KB written by hand, and about 11 KB
after a save from Inkscape, which adds an `id` to every element.

Comments (`<!-- … -->`) are welcome anywhere in the file: the snail and the template are full
of them. The app throws them away when it loads the character (as it does processing
instructions and CDATA sections, which are an error here).

### 3.2 Drawing: bold shapes, sturdy lines

The character will be shown large (up to 200 px on the timer page, 220 px in the preview) but
also tiny: 64 px in the character list, 48 px in the shape thumbnails. At 64 px one canvas unit is a
third of a pixel: a line 3 units wide comes out just under one pixel.

![The snail at 220, 96, 64 and 48 pixels, on a light and on a dark background](img/sizes.png)

Hence the drawing rules:

- **Big, solid shapes.** A large head and large eyes with a white highlight are what still
  reads in a thumbnail. Fine detail disappears.
- **Lines at least 3 units wide, better 4.** In the snail the main outlines are 4, the spiral
  on the shell is 5, the face lines are between 3 and 4.5.
- **Coloured outlines, not black.** An outline in the dark version of the fill looks softer.
  You will see in a moment that the app can work that shade out for you.
- **Keep the face clear.** Books, cups and other props go low or to the side.
- **It has to work on light and on dark.** The app has a light and a dark theme, and the
  user can pick the background.
- **All original.** No tracing and no copies of other people's characters, mascots or
  artwork.

**What the file may contain.** Vector shapes only: `g`, `path`, `circle`, `ellipse`, `rect`,
`line`, `polyline`, `polygon`, and for the finer work `defs`, `linearGradient`,
`radialGradient`, `stop`, `clipPath`, `mask`, `use`, `symbol`, `title`, `desc`. Everything
else is refused: text (`<text>`: convert it to paths), images (`<image>`), filters such as
blurs and drop shadows (`<filter>`), style sheets (`<style>`), scripts, animation written in
the file, patterns (`<pattern>`), arrowheads (`<marker>`). No links to the outside: an `href`
may only point inside the file (`#name`). No `<!DOCTYPE>` and no CDATA sections either; the
`<?xml …?>` line at the top is fine.

There is also a ceiling on what the browser has to draw: **at most 2000 elements**, counting
every copy a `<use>` makes (copies of copies included) and a `clipPath` or `mask` again for
every element that uses it. A few KB of nested `<use>` would otherwise ask for millions of
shapes and freeze the page; that is why a reference that leads back to itself, or more than 256
levels of elements inside one another, are refused. An ordinary character draws well under
200, so nobody gets there by accident.

**Order matters.** In an SVG, what is written first lies behind. The snail is built from back
to front: the shell, then the antennae, then the body covering the base of both, and the face
last.

![Three stages of the drawing: the shell, then antennae and body, then the face](img/shapes.png)

At this point the drawing is an ordinary SVG, with colours written the usual way. The shell,
for example:

```
<circle cx="130" cy="110" r="50" stroke-width="4" fill="#e8876a" stroke="#bd502f"/>
```

The next steps add the labels.

### 3.3 Colours: the slots

A **slot** is a colour the user can change. You list the slots in the manifest, each with a
name, a label and a default colour. The snail has three: `body`, `shell` and `accent` (the
accessories).

In the drawing you say which parts follow which slot, with two attributes:

- `data-pk-fill="slot"` for the fill;
- `data-pk-stroke="slot"` for the outline.

The shell becomes:

```xml
<circle cx="130" cy="110" r="50" stroke-width="4" fill="#e8876a" data-pk-fill="shell" stroke="#bd502f" data-pk-stroke="shell-dark"/>
```

Two things to notice.

**The ordinary colour stays.** `fill="#e8876a"` is still there, next to `data-pk-fill`. It is
the colour you see when the file is opened on its own, and it is required: an element with
`data-pk-fill` must also have a real `fill` (not `none`), and one with `data-pk-stroke` a real
`stroke`. Use the slot's default colour. Both the attribute (`fill="#e8876a"`) and the style
that Inkscape writes (`style="fill:#e8876a"`) are fine.

**`shell-dark` is not in the manifest.** From every slot the app derives three shades, which
you can use in place of the slot by adding a suffix to its name:

| You write | You get | Use it for |
| --- | --- | --- |
| `shell` | the colour the user picked | surfaces |
| `shell-dark` | the same colour, 20 points of lightness darker and a little less saturated | outlines, stripes, shadows |
| `shell-light` | the colour half way to white | highlights, tips, dots |
| `shell-ink` | a very dark tone of the same hue, or a very light one when that contrasts better | lines drawn *on top of* that colour: mouth, brows, eye outlines |

![Which part of the snail takes which colour, and the shades derived from each slot](img/slots.png)

The shades cope with awkward colours by themselves. Watch what happens to the body:

![The snail with four body colours: with the dark ones the face lines turn light, and with the darkest the outline turns lighter](img/recolour.png)

- with a dark body (`#5a4a52`) the ink `body-ink` turns light: mouth and eye outlines stay
  readable;
- with a very dark body (lightness under 30%, like `#2c2630`) `body-dark` changes direction
  too: instead of getting darker it gets 22 points lighter, so the outline does not vanish.

This is why the suffix deserves a moment of thought:

- outlines and details of the **same** surface → `-dark` (or `-light`);
- anything drawn **on top of** a surface that must always be readable → the `-ink` of that
  surface. The snail's mouth sits on the body, so it uses `body-ink`:

  ```xml
  <path data-pk-state="idle focus break" d="M59 143 Q66 150 73 143" stroke-width="3.5" stroke="#3c3320" data-pk-stroke="body-ink"/>
  ```

  (`data-pk-state` comes up shortly). Do not let a patch of another slot run underneath these
  lines: the ink is worked out for one colour only.

**Which colour do I write in the file for the shades?** For validation, any colour will do. To
make the file opened on its own look like what the app will show, pick a darker or lighter
version of the default by eye: the app replaces it with the computed one anyway. The exact
values for the snail are in the figure above.

**Fixed colours.** Whatever has *neither* `data-pk-fill` nor `data-pk-stroke` keeps the colour
in the file and never changes. In the snail the whites of the eyes, the pupils, the blush, the
shine on the shell, the ground shadow, the steam and the sparkles are fixed. Choose colours
that sit well with any combination.

Rules to remember:

- slot names are lower-case words (letters and digits) joined by single dashes, starting with
  a letter: `body`, `ear-inner`. They cannot end in `-dark`, `-light` or `-ink`;
- every slot used in the drawing must be in the manifest, and every slot in the manifest must
  be used at least once in the drawing (a derived shade counts);
- on a group `<g>` the colour is inherited, as always in SVG; but the ordinary colour has to
  be written on the same element that carries `data-pk-fill`;
- for gradients, `data-pk-fill` goes on the individual `<stop>`s, each with its own
  `stop-color` (details in the [specification](../character-format.en.md#colours)).

### 3.4 Eyes, pupils and range

Eyes are the one thing that is mandatory: **every character needs at least one eye with a
pupil**, even a plant. An eye is built like this:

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

- `data-pk-eye` marks the eye: one element per eye, never one inside another.
- `data-pk-pupil`, inside the eye, marks the part that moves. Here it is a group holding the
  pupil and its white highlight: they travel together.
- `data-pk-blink` is about the eyelids: that is the next step.
- The value `"1"` is a convention. These three attributes are switches: what counts is that
  they are there, not what they contain.

**How the pupil moves.** The app shifts the pupil from where you drew it towards the pointer,
with a soft movement. The farther the pointer, the farther the pupil goes from its centre: it
reaches its limit when the pointer is 90 units away or more. After 4 seconds without movement,
or when the pointer leaves the window, the gaze returns to the centre; on touch screens the
eyes look at the last touch for 2.5 seconds. Each eye looks on its own, so with the pointer
between the eyes the character goes cross-eyed.

**The range.** `data-pk-eye-range` says how far the pupil may travel from its place, at most:
a single number applies in every direction (`"4"`), two numbers are horizontal and vertical
(`"3 4.5"`). If you leave it out it is 4. The largest value allowed is 20, and at least one of
the numbers must be above zero. Write decimals with a point: `4,5` would be read as two
numbers, 4 and 5.

To choose a range that never lets the pupil leave the eye:

> **range = radius of the eye − half the width of its outline − radius of the pupil**

![The geometry of one eye and the travel of its pupil; on the right the snail looking in three directions with the right range, and with a range that is too large](img/eye.png)

For the snail: horizontally 13 − 1.5 − 8.5 = **3**, vertically 14.5 − 1.5 − 8.5 = **4.5**.
With too generous a range (`"9"`, in the last frame) the pupils climb over the outline. In an
oval eye the formula lets the pupil graze the outline on the diagonals, by an amount you
cannot see; if you prefer to play safe, take half a unit off.

Elsewhere you may meet a shorter rule, *radius of the eye − radius of the pupil*. It forgets
the outline, half of which lies inside the eye, so at the end of its travel the pupil slides
under the outline by that much. With a thin outline you will not notice; the formula above is
the exact one.

More tips:

- a big pupil is sweeter, but leaves less room to travel. Between 3 and 5 units the gaze is
  noticeable without getting creepy;
- the range is measured from the position you drew. If you draw the pupil off-centre, reduce
  the range to match;
- the element with `data-pk-pupil` must not have a `transform` attribute (the app uses it),
  and eyes are better kept out of rotated or scaled groups.

### 3.5 Blinking

`data-pk-blink` marks what gets squashed when the character blinks: the whole eye (white,
pupil and highlight) or a group that contains it. In the snail it is the group just inside the
eye, as you saw above.

![One blink: the eye open, half way, closed](img/blink.png)

At random intervals, between 2.5 and 6 seconds, the app squashes every `data-pk-blink`
element vertically for 200 milliseconds, each around its own centre. The eye closes by
flattening, as in the picture.

- **Do not draw a separate eyelid.** It would be the one that gets squashed, leaving the eye
  open.
- **One group per eye.** That way each closes around its own centre.
- One element cannot have both `data-pk-blink` and `data-pk-pupil` (or `data-pk-anim`), and
  it must not have a `transform` attribute.

### 3.6 States and props

The character is always in one of four states:

| State | When | Ideas |
| --- | --- | --- |
| `idle` | the timer is not running (also when paused half way) | the neutral pose |
| `focus` | a work session is running | book, laptop, concentrated brows |
| `break` | a break is running | cup of tea, closed happy eyes |
| `done` | a phase has just ended: it lasts a few seconds | sparkles, open mouth |

`data-pk-state` lists, separated by spaces, the states in which an element is visible. What
has no such attribute is always visible.

![The four states of the snail: only the parts that carry data-pk-state are highlighted](img/states.png)

In the snail,

```xml
<g data-pk-state="idle focus done">
```

wraps the open eyes (every state except the break), while

```xml
<path data-pk-state="break" display="none" d="M37 127 Q49 114 61 127 M71 127 Q83 114 95 127" stroke-width="4.5" stroke="#3c3320" data-pk-stroke="body-ink"/>
```

is the pair of closed, happy eyes for the break. In the same way: the brows (`focus`), the
smile (`idle focus break`) and the open mouth (`done`), the book (`focus`), the cup (`break`),
the sparkles (`done`).

**The `display="none"` rule.** Opened on its own, the file must show the character in its
default look, in `idle`. So:

- an element whose list does **not** include `idle` must have `display="none"`
  (`style="display:none"`, which is what Inkscape writes when you hide an object, is fine
  too);
- an element whose list includes `idle` must not be hidden.

When it loads the character, the app removes these `display`s and from then on decides what is
shown.

**Props.** They sit well outside the group that breathes, standing on the ground, without
covering the face. The snail's book:

```xml
<g data-pk-state="focus" display="none">
  <path d="M42 154 L66 159 L90 154 V162 H42 Z" fill="#fffdf8" stroke="#8c8279" stroke-width="3"/>
  <path d="M66 162 L42 157 V183 L66 188 Z M66 162 L90 157 V183 L66 188 Z" stroke-width="3.5" fill="#5fb3a8" data-pk-fill="accent" stroke="#3d6f69" data-pk-stroke="accent-dark"/>
</g>
```

The pages have a fixed colour, the cover follows the `accent` slot.

The state also changes the tempo of every movement, with nothing for you to do: a little
quicker at work, slower on a break, lively when a session ends, with a hop of the whole
character (the numbers are in [step 3.8](#38-motion-hooks-and-pivots)).

The format does not force you to react to every state, but the characters repository does:
`focus`, `break` and `done` must each differ from `idle` by at least one element.

### 3.7 Shape variants and accessories

A **variant** is a choice between shapes: a spiral, striped or dotted shell; no accessory, a
party hat or a bow. Each choice carries two attributes, always as a pair:

- `data-pk-variant-group` — the name of the group of choices (`shell`, `accessory`);
- `data-pk-variant` — the name of the option (`spiral`, `stripes`, `dots`).

```xml
<g data-pk-variant-group="shell" data-pk-variant="spiral">
  <path d="M142 112 A8 8 0 0 0 126 112 A15 15 0 0 0 156 112 A22 22 0 0 0 112 112 A29 29 0 0 0 170 112" stroke-width="5" stroke="#bd502f" data-pk-stroke="shell-dark"/>
</g>
<g data-pk-variant-group="shell" data-pk-variant="stripes" display="none" clip-path="url(#shell-shape)">
  <path d="M73 140 L151 49 M91 156 L169 64 M109 171 L187 80" stroke-width="9" stroke="#bd502f" data-pk-stroke="shell-dark"/>
</g>
```

For each group the app shows **one** option: the one the user chose, or the one named as
`default` in the manifest.

![The nine combinations: three shells by three accessories](img/variants.png)

The rules:

- in the file, the default option is visible and all the others have `display="none"`: the
  same rule as for states;
- every option listed in the manifest must exist in the drawing, and the other way round. The
  "nothing" option is an empty group:

  ```xml
  <g data-pk-variant-group="accessory" data-pk-variant="none"/>
  ```

- the same option may sit on several elements, in different places in the file (the back and
  the front of an ear, say): they switch on together;
- variants and states can be nested inside each other.

Tips:

- **Two things in the same spot belong to the same group.** Hat and bow both sit on top of
  the head: they are two options of `accessory`, so the user picks one. Two different groups
  must never cover each other.
- **Try every combination**, as in the picture.
- **Put the accessory inside the part that moves.** Hat and bow are inside the group that
  breathes, so they move with the head.
- **To cut one shape to another, use a `clipPath`.** The stripes on the shell are straight
  lines cut to the circle of the shell. The cutting shape is defined once, inside `<defs>`
  (which holds things that are not drawn by themselves), and the group of the stripes points
  to it with `clip-path="url(#shell-shape)"`, as you saw above:

  ```xml
  <defs>
    <clipPath id="shell-shape">
      <circle cx="130" cy="110" r="48"/>
    </clipPath>
  </defs>
  ```

  `<defs>` can sit anywhere in the file; by convention it goes at the top, right after the
  opening `<svg>` tag, and that is where the snail has it. Use `id`s freely: the app renames them for each copy of the character on the page, so they
  cannot clash.

### 3.8 Motion: hooks and pivots

`data-pk-anim` hooks an element, usually a group, to one of the app's six looping movements.
They are gentle and the same for every character, which keeps the whole cast consistent.

| Value | What it does (timer not running) | One loop lasts | Use it for |
| --- | --- | --- | --- |
| `breathe` | **grows** a touch (1.2% wider, 2.8% taller) and comes back | 4 s | the whole body |
| `sway` | **turns** 2.5° to each side | 5 s | stems, plants |
| `bob` | **slides** up 2.5 units and comes down | 3.6 s | the head |
| `wag` | **turns** 7° to each side | 2.2 s | tails, wings, antennae, leaves |
| `float` | **slides** up 5 units and fades a little on the way | 3 s | steam, sparkles, "zzz" |
| `wiggle` | stays still for half the loop, then **turns** in a little shake: 6° one way, 5° the other, 3° back | 2.4 s | ears, paws |

The word in bold matters for the next point: what turns or grows does so around a pivot, what
slides has no use for one.

Three optional attributes, valid only on the same element that has `data-pk-anim`:

- `data-pk-origin="x y"` — the **pivot** the element turns or grows around, in canvas units.
  It counts for `breathe`, `sway`, `wag` and `wiggle`; `bob` and `float` only slide, so it
  changes nothing for them;
- `data-pk-speed="n"` — the speed, from 0.25 to 4: with 2 the loop takes half the time, with
  0.5 twice as long;
- `data-pk-phase="n"` — from 0 to 1: shifts the start of the loop. It keeps two identical
  elements from moving in unison.

In the snail the whole animal breathes, the antennae swing, steam and sparkles float:

```xml
<g data-pk-anim="wag" data-pk-origin="52 94" data-pk-speed="0.6">
  <path d="M52 94 C50 82 46 72 44 64" stroke-width="5" stroke="#d9af58" data-pk-stroke="body-dark"/>
  <circle cx="43" cy="60" r="7" stroke-width="3.5" fill="#f3d9a4" data-pk-fill="body" stroke="#d9af58" data-pk-stroke="body-dark"/>
</g>
<g data-pk-anim="wag" data-pk-origin="80 94" data-pk-speed="0.6" data-pk-phase="0.5">
```

![Three movements: the antennae turning around their pivot, the default pivot of the breathing loop, the steam at two different phases](img/motion.png)

**The pivot.** If you do not write `data-pk-origin`, the pivot is the middle of the bottom
edge of the box that encloses the element (in the middle of the picture, the one used for
breathing). That suits things that stand on their own, on the ground: a body that breathes, a
plant that sways from its pot. For things that are *attached* to something, name the point of
attachment yourself: the snail's antennae turn around the point where they leave the head,
`52 94` and `80 94`. Without `data-pk-origin` the left one would turn around `44 94`, eight
units off, and its base would slide across the head; for a tail attached at the side the
error would be far more obvious.

**The three movements that turn (`sway`, `wag` and `wiggle`) all work this way.** An ear
hooked to `wiggle` without a pivot shakes around the middle of its own bottom edge, not
around the point where it joins the head; a leaf hooked to `sway` does the same. So: **when
a part that turns is attached to something, always write its `data-pk-origin`**, whichever
of the three it uses.

**Speed and phase.** The antennae run at 0.6 (a lazy swing) and the second has phase 0.5:
when one goes right the other goes left. The two wisps of steam are offset in the same way, as
you can see on the right of the picture: one is low and solid, the other has already risen and
faded.

**What changes with the state:**

| State | Effect on movement |
| --- | --- |
| `idle` | the durations in the table |
| `focus` | everything a little quicker (durations × 0.85). `bob` becomes a small downward nod, every 1.2 s; `wiggle` a quick tap up and down, every 0.46 s, like paws on a keyboard |
| `break` | everything slower (durations × 1.6) |
| `done` | everything livelier (durations × 0.6) and one hop of the whole character |

Rules:

- an element with `data-pk-anim`, `data-pk-blink` or `data-pk-pupil` **must not have a
  `transform` attribute**: the app would overwrite it. Draw it where it belongs;
- an element can have **only one** of these three roles. They can be nested, though: the
  antennae (`wag`) are inside the body that breathes (`breathe`);
- an element with `data-pk-origin` cannot sit inside a group that has a `transform`
  attribute: the pivot would land somewhere other than where you drew it;
- the root `<svg>` cannot carry `data-pk-anim`.

**Reduced motion.** If the user or the system asks for less movement, no loop starts, the
eyes do not blink and the pupils stay centred. Colours, variants and poses work as always. The
same goes for thumbnails, which are always still.

### 3.9 The manifest, field by field

Here is the snail's `manifest.json`:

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

| Field | What goes in it |
| --- | --- |
| `pkc` | Always the number `1` (no quotes): the version of the format. |
| `id` | The technical name: lower-case letters, digits and dashes, starting with a letter. In the characters repository it must match the folder name, be 2 to 32 characters long, and differ from the ten characters that ship with the app (`cat`, `dog`, `bunny`, `fox`, `bear`, `penguin`, `cactus`, `sprout`, `sunflower`, `tomato`). |
| `name` | The name the user reads. |
| `kind` | `"animal"` or `"plant"`, nothing else. Plants and fungi are `"plant"`, everything else is `"animal"` (see below). |
| `author` | The name you want to be credited with; a nickname is fine. It appears in the app's credits. |
| `license` | The licence of the drawing. For community characters it is `"CC-BY-4.0"`, written exactly so. |
| `colors` | The list of slots. It may be empty (`[]`) as far as the format goes; the characters repository asks for at least one. |
| `colors[].slot` | The slot name, the one you use in `data-pk-fill` and `data-pk-stroke`. |
| `colors[].label` | The label the user reads next to the colour swatches. |
| `colors[].default` | The default colour, as `#rrggbb` with six digits (`#fd9` is not accepted). |
| `colors[].presets` | Optional: the colours offered as swatches, all `#rrggbb`. The default is always offered first, and the user can still pick any colour freely. Include at least one very light and one very dark swatch: those are the ones that put the drawing to the test. |
| `variants` | The list of shape groups. It may be empty. |
| `variants[].group` | The group name, the one in `data-pk-variant-group`. Same rules as slot names. |
| `variants[].label` | The label of the group. |
| `variants[].default` | The option shown when the user has not chosen: it must be one of the `id`s below. |
| `variants[].options` | At least two options, each with an `id` (the one in `data-pk-variant`) and a `label`. |

**Animal or plant?** `kind` has only these two values, and every character needs one. Plants
and fungi are `"plant"`: a cactus, a tomato, a mushroom (the one in the characters repository
is a `"plant"`). Everything else is `"animal"`: animals, imaginary creatures, and also objects
with a face, such as a cloud, a teapot or a little ghost. Nothing in the drawing depends on it:
the rules are the same, eyes included. The app shows the kind when someone adds the character,
and uses it to sort its ten built-in characters into *Animali* and *Piante* (Animals, Plants);
the characters people add get a group of their own, *Aggiunti* (Added), whatever their kind.

**Which language do I write names and labels in?** The format has **one text** for `name` and
for each `label`: there are no fields for translations, and the characters repository refuses
fields it does not know. The app shows these texts exactly as you wrote them, whatever
language its interface is in. So you have to pick one. **Italian and English are both
welcome: write in the language you know best**, and use the same one for every text of the
character. The ten built-in characters are in Italian, and so is the snail above. The
template comes with one label, in Italian, `"Corpo"`: `npm run new` writes `"Body"` instead
if you add `--lang en`.
Keep the texts short (a word or two; the repository accepts 60 characters at most).

**Technical names stay.** The user's choices are saved under the names of slots, groups and
options. If you rename `shell` to `house` after publishing, people who had customised the
snail get the default colours back. Labels and default colours can change whenever you like;
the `id`s, better not.

---

## 4. Tool notes: Inkscape and Figma

Every note below is marked:

- **[verified]** — we tried it ourselves, with Inkscape 1.3 on Windows and with the app's
  validator. The Inkscape tests were run from its command line, which uses the same saving
  code and the same operations as the interface; menu names and shortcuts were read from the
  files of the installation.
- **[not verified]** — it is what we expect to be right, but we have not tried it first-hand:
  take it as a lead and check the result with the validator.

### Inkscape

**Starting**

- **[verified]** The simplest way is to open the template's `character.svg` (or the snail's)
  in Inkscape and draw on top of it: the canvas is already right. Opening the file and saving
  it again as *Plain SVG* leaves `viewBox`, `data-pk="1"` and every `data-pk-…` attribute in
  place.
- **[not verified]** If you start from a new document, in *File → Document Properties…*
  (Ctrl+Shift+D) set width and height to 200 px and the scale to 1, so that the `viewBox` is
  `0 0 200 200`. The menu name and the shortcut are verified, the fields of the dialog are
  not: once the file is saved, check its first line.

**Adding the `data-pk-…` attributes**

- **[not verified]** Open *Edit → XML Editor…* (Ctrl+Shift+X), select the object in the
  drawing and add an attribute in the panel, with a name (for example `data-pk-fill`) and a
  value (`shell`). For the switch attributes the value is `1`. Menu and shortcut are verified,
  the clicks inside the panel are not.
- **[verified]** To group, *Object → Group* (Ctrl+G): it creates a `<g>` around the selected
  objects. Attributes that concern a set of shapes (an eye, an antenna, a variant) go on the
  group.
- You can also add the attributes in a text editor, once the file is saved. It is often
  quicker.

**What Inkscape writes, and what the format makes of it**

- **[verified]** Colours changed in Inkscape end up in `style="fill:#…"`. That is fine: the
  style counts as the ordinary colour and, when both are present, wins over the attribute.
- **[verified]** Hiding an object writes `style="display:none"`, which the format accepts in
  place of `display="none"`. Showing an object that had `display="none"` turns it into
  `display="inline"`, which is accepted too. (We tested the "hide" and "unhide" commands; the
  eye icon in *Object → Layers and Objects…*, Ctrl+Shift+L, should do the same, but we did
  not click it.) Remember to leave only the default look visible before you save.
- **[verified]** Inkscape adds an `id` to every element. They are harmless.
- **[verified]** **Moving a group adds `transform="translate(…)"` to the group.** On a group
  with `data-pk-anim`, `data-pk-blink` or `data-pk-pupil` that is an error, and on top of
  that `data-pk-origin` does not move with the drawing. Moving a single path or circle, on
  the other hand, rewrites its coordinates and adds no `transform` (with the default
  preferences). Rotating a circle leaves `transform="rotate(…)"` behind.
- **[not verified]** So, to move an animated part, enter the group (double-click) and move the
  shapes inside it, not the group. Then correct `data-pk-origin` by hand.

**What to switch off**

- **[verified]** No text, embedded images, filters (blur, drop shadow), pattern fills or
  arrowheads on paths: the validator refuses `<text>`, `<image>`, `<filter>`, `<pattern>` and
  `<marker>`. Linear and radial gradients are allowed.
- **[verified]** Text is converted with *Path → Object to Path* (Ctrl+Shift+C): a path is
  left where `<text>` was.
- **[not verified]** Filters are removed with *Filters → Remove Filters*. The menu name is
  verified, the outcome is not: when we tried it from the command line the filter stayed in
  the file. After removing one, check with the validator that no `<filter>` is left;
  *File → Clean Up Document* deletes the definitions no object uses any more (that part is
  **[verified]**). Mind the blur slider in the *Fill and Stroke* panel as well: it creates a
  filter.

**Saving**

- **[verified]** Save as **Plain SVG** (*File → Save As…*, type "Plain SVG (\*.svg)"). The
  file that comes out is valid as it is, including the `<?xml …?>` line at the top.
- **[verified]** Do not save as "Inkscape SVG": it adds a private element and the validator
  answers `svg: element <sodipodi:namedview> is not allowed`.
- **[verified]** **Do not use "Optimized SVG".** With its default options it does two kinds of
  damage:
  - it moves colours shared by several shapes up to the group that contains them, and for
    every shape left without a colour the validator answers
    `needs a plain fill color (attribute or inline style) as its standalone color`;
  - it deletes the empty group of the "nothing" option, and the validator answers
    `manifest: variant "accessory/none" has no element in the SVG (use an empty <g> for "nothing")`.

  The colours are moved even with "Collapse groups" and "Create groups for similar
  attributes" switched off.

### Figma

We have no Figma at hand: **every note about its menus is [not verified]**.

- **[not verified]** Draw in a 200 × 200 frame and give the layers telling names
  (`eye-left`, `pupil-left`, `antenna-right`).
- **[not verified]** No effects (shadows, blurs) and no image fills; convert text to outlines.
- **[not verified]** Export the frame as SVG with the export option that includes the `id`
  attribute switched on: layer names become `id`s, and you find the elements in the file
  straight away.
- **[not verified]** Figma does not write custom attributes. The `data-pk-…` attributes are
  added **afterwards**, by opening the exported file in a text editor.

What to do by hand on the exported file, whichever program it came from:

1. on the root `<svg>` add `data-pk="1"` and check that `viewBox="0 0 200 200"` is there;
2. on the right elements add `data-pk-fill`, `data-pk-stroke`, `data-pk-eye` and the others,
   using the `id`s to find your way;
3. add `display="none"` to the states without `idle` and to the non-default variants;
4. if a part that has to move was exported with a `transform` attribute, or if a part with
   `data-pk-origin` sits inside a group with a `transform`, redraw it in place (or remove the
   `transform` and correct the coordinates).

**[verified]** On a hand-written file that imitates the envelope of such an export (`width`
and `height` on the root, a group with an `id` and a `clip-path`, a `clipPath` with a
rectangle in `<defs>`) the validator has nothing to say: `width`, `height`, `id`s, `clipPath`s
and masks can stay. If that outer group carries a `transform`, though, the parts with
`data-pk-origin` are refused.

---

## 5. Testing your character

### On its own, in the browser

Drag `character.svg` into a browser tab. You should see the still character in its default
look: default colours, default variants, the `idle` pose. If the cup, the book and the
sparkles all show up together, a `display="none"` is missing somewhere.

### With the tools of the characters repository

The [pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters) repository
holds the tools that check a character and prepare its files. You need
[Node.js](https://nodejs.org) (version 20 or later) and git. From a terminal:

```
git clone https://github.com/inalto/pomodoro-paws-characters.git
cd pomodoro-paws-characters
npm ci
npm run new -- snail --name "Chiocciola" --author "Ada Verdi"
```

`npm ci` installs the tools exactly as the repository pins them (`npm install` works too).
The last command creates `characters/snail/` with the two files of the template, already
filled in with `id`, name and author: put your own in place of `snail`, `Chiocciola` and
`Ada Verdi`. Add `--kind plant` for a plant or a fungus. Draw in there, then
(always with your `id` in place of `snail`):

| Command | What it does |
| --- | --- |
| `npm run validate -- snail` | Checks `characters/snail/` and prints the list of problems, one per line. Without a name it checks every character. |
| `npm run preview` | Writes `previews/snail.svg` (the default look) and `previews/snail.sheet.svg`, a sheet with the sizes, the four states, every variant, other colours, and a close-up of the eyes with the pupils at the end of their travel and in mid-blink. They are still pictures: open them in a browser. |
| `npm run bundle` | Writes `bundles/snail.pkc.json`, the single file to hand to the app. |
| `npm run build` | Does the previous two in one go. |
| `npm run play -- snail` | Writes `play/snail.html`, a page where the character **moves** the way it does in the app: it breathes, blinks and follows the pointer with its eyes, with buttons for the four states, every shape, the colours, the sizes and a dark background. Open it in a browser. It needs no network, and the `play/` folder is yours alone: Git ignores it. |

`preview`, `bundle` and `play` write nothing while `validate` still reports problems. The most
common messages are explained [further down](#the-most-common-errors).

**A folder somewhere else.** `validate` also takes the path of a folder outside
`characters/`, but the rules of the repository still apply to it: the folder must be **named
after the `id`** and hold **exactly the two files**, `character.svg` and `manifest.json`,
with nothing beside them. The snail of this guide is kept that way, so from the characters
repository this passes:

```
npm run validate -- ../pomodoro-paws/docs/guide/img/snail
```

(with the path of wherever your copy of the app's repository is). A folder called `test`
with a manifest that says `"id": "snail"` fails with
`manifest.id: must be "test", the name of the folder`, and a third file in the folder fails
too.

### Inside the app

The page written by `npm run play` is a rehearsal room; the app is the stage, and the last
check belongs there. The app's interface is in Italian, so the names below are the ones you
will see on screen.

1. In Pomodoro Paws open **Personalizza** (Customize): under the list of characters there is the
   **Aggiungi personaggio** (Add character) button. Press it.
2. Choose the `.pkc.json` file, or select the two loose files together, `character.svg` and
   `manifest.json`.
3. The app checks the character and shows it with its name, kind, author, licence and
   identifier. Press **Aggiungi** (Add). If something is wrong you get *Questo personaggio non
   può essere aggiunto* (this character cannot be added) with the list of problems, the same
   messages as `npm run validate`, and nothing is saved.
4. The character joins the list under **Aggiunti** (Added): select it there. Under the list
   you now read «Aggiunti: n di 24» (Added: n of 24).

While you draw, add the character again after each change: when one with the same `id` is
already there, the button reads **Sostituisci** (Replace) and the new file takes the place of
the old one. An `id` that belongs to one of the ten built-in characters is refused. The app
keeps at most **24** added characters: at 24 you have to remove one (the small **×** on its
card, then *Rimuovi*) before adding another, but replacing one is always possible.

**Exporting.** The way back is **Esporta personaggio** (Export character), further down on the
same page, in the card named after the chosen character. It saves a `<id>.pkc.json` file of
that character, built-in or added: **Originale** (Original), as it was drawn, or **Con le mie
personalizzazioni** (With my customisations), with the colours and shapes you picked as its
defaults. For a built-in character the identifier gets an editable suffix (`cat` becomes
`cat-mio`), so the copy can be added next to the original; author and licence stay those of
whoever drew it. The file can be added again without errors, and it is handy for trying a
character on another computer or handing it to someone.

The `.pkc.json` file is simply the fact sheet and the drawing in a single text file, 80 KB at
most:

```
{
  "pkc": 1,
  "manifest": { …the contents of manifest.json… },
  "svg": "<svg …>…</svg>"
}
```

`npm run bundle` makes it for you; the snail's is [img/snail.pkc.json](img/snail.pkc.json),
if you want to try right away.

### What to look at

- **All four states.** The page from `npm run play` has a button for each; in the app, the
  preview of *Personalizza* lets you switch between them without waiting for the timer.
- **Every combination of variants**, including the ones you do not like.
- **Extreme colours** in every slot: white, black, a very saturated colour. Can you still
  read the face? Can you still see the outlines?
- **Small.** The character list shows it at 64 px, the shape thumbnails at 48.
- **Light theme and dark theme.**
- **The gaze.** Move the pointer all around: do the pupils stay inside the eyes? The preview
  sheet shows the same thing frozen, in its *Eyes* row.
- **The pivots.** Do antennae, tails, ears and wings turn around the point where they are
  attached?
- **Reduced motion** (*Impostazioni → Animazioni → Ridotte*, that is Settings → Animations →
  Reduced): does the pose still make sense when nothing moves?

---

## 6. Before you share

### The checklist

- [ ] The first line has `viewBox="0 0 200 200"` and `data-pk="1"`.
- [ ] The drawing stays between 8 and 192 and stands on the ground around y = 188.
- [ ] `character.svg` is under 60 KB, draws fewer than 2000 elements (`<use>` copies included)
      and holds no text, images, filters, styles or external links.
- [ ] Lines are at least 3 units wide and the character is recognisable at 48 px.
- [ ] Every element with `data-pk-fill` or `data-pk-stroke` also has its ordinary colour.
- [ ] Every slot in the manifest is used in the drawing, and the other way round.
- [ ] Mouth, brows and eye outlines use the `-ink` of the surface they sit on.
- [ ] There is at least one eye with its pupil, and the range keeps the pupil inside the eye.
- [ ] `focus`, `break` and `done` each have something that sets them apart from `idle`.
- [ ] Everything that is not part of the default look has `display="none"`; nothing else
      does.
- [ ] Every option in the manifest exists in the drawing, "nothing" included (an empty
      group).
- [ ] No `transform` on elements with `data-pk-anim`, `data-pk-blink`, `data-pk-pupil`.
- [ ] Every attached part that turns (`sway`, `wag` or `wiggle`) has its `data-pk-origin`.
- [ ] In the manifest: `id` equal to the folder name, your name in `author`,
      `"license": "CC-BY-4.0"`.
- [ ] The drawing is yours and original.
- [ ] `npm run validate` reports no problems.

### The most common errors

These are the validator's real messages, obtained by breaking the snail on purpose in one
place at a time, with what they mean and how to put things right. In the messages an element
is shown with its name, its `id` if it has one (Inkscape gives one to every element) and its
`data-pk-…` attributes, to help you find it. The tools write in American English: "color",
not "colour".

**The root and the file**

| Message | What happened | Fix |
| --- | --- | --- |
| `svg: root must carry data-pk="1"` | The attribute is missing from the root. | Add `data-pk="1"` to the `<svg>` tag. |
| `svg: root viewBox must be "0 0 200 200"` | The canvas has another size (often an A4 page in millimetres). | Set the document to 200 × 200 and reposition the drawing. |
| `svg: element <text> is not allowed` | There is an element outside the list: it also happens with `<image>`, `<filter>`, `<style>`, `<metadata>`, `<pattern>`, `<marker>`, `<sodipodi:namedview>`. | Convert text to paths, remove filters and images, save as Plain SVG. |
| `svg: attribute href on <use> is not allowed (event handler or external reference)` | A link leads out of the file, or there is an `on…` attribute. | Keep only internal references (`#name`). |
| `svg: file is 68520 bytes, the limit is 61440` | The file is over 60 KB. | Simplify the paths, trim the decimals. |
| `svg: draws more than 2000 elements once every <use> copy and clip-path/mask reference is counted` | Counting every copy a `<use>` makes, and a `clipPath` or `mask` again for every element that uses it, the drawing is over 2000 elements. | Use fewer nested copies; a big clip shared by many shapes needs simplifying. |
| `svg: a <use>, clip-path or mask reference leads back to itself` | A `<use>`, `clip-path` or `mask` points to an element that, directly or not, contains it in turn. | Break the loop: a reference must point at something that does not refer back. |
| `svg: elements are nested more than 256 levels deep` | Too many groups inside one another. | Flatten the groups you do not need. |
| `svg: not a well-formed SVG document with an <svg> root` | The file is not valid XML (an unclosed tag, a missing quote). | Open it again in the drawing program and save it anew, or look for the mistake in a text editor. |

**Colours**

| Message | What happened | Fix |
| --- | --- | --- |
| `svg: color slot "guscio" is used but not declared in manifest.colors` | The drawing uses a slot the manifest does not list (often a typo). | Correct the name, or add the slot to the manifest. |
| `manifest: color slot "eyes" is never used in the SVG` | The manifest lists a slot that no element uses. | Use it in the drawing or remove it from the manifest. |
| `svg: <circle data-pk-fill="shell" data-pk-stroke="shell-dark"> needs a plain fill color (attribute or inline style) as its standalone color` | The element has `data-pk-fill` but no real `fill` (it is missing, it is `none`, or it ended up on the group). | Write the default colour in `fill` on the same element. The same goes for `stroke`. |
| `svg: data-pk-fill="Shell" is not a valid slot name` | Capitals, spaces or odd characters in the name. | Lower-case letters, digits and dashes only. |
| `manifest.colors[0].default: must be a #rrggbb color` | A colour in the manifest does not have six digits (`#fd9`, `red`). | Write it in full: `#ffdd99`. |
| `manifest.colors[3].slot: "shell-dark" ends with a reserved shade suffix (-dark, -light, -ink)` | A slot has the name of a shade. | Rename it: the shades are made by the app. |

**States and variants**

| Message | What happened | Fix |
| --- | --- | --- |
| `svg: <path data-pk-state="break" data-pk-stroke="body-ink"> is not part of the default idle look, so it needs display="none"` | A state without `idle`, or a non-default variant, is visible in the file. | Add `display="none"`. |
| `svg: <g data-pk-variant-group="shell" data-pk-variant="spiral"> is part of the default idle look, so it must not be hidden` | The opposite: something that belongs to the default look is hidden. | Remove `display="none"` (or make it visible in the drawing program). |
| `svg: data-pk-state="idle work done" must list one or more of: idle, focus, break, done` | A state name that does not exist. | Use only the four states. |
| `svg: <g data-pk-variant="hat"> needs both data-pk-variant-group and data-pk-variant` | One attribute of the pair is missing. | Add the other. |
| `manifest: variant "accessory/none" has no element in the SVG (use an empty <g> for "nothing")` | An option in the manifest is not in the drawing. Typical of the "nothing" option, or after an "optimized" save. | Add an empty `<g>` with the two attributes. |
| `svg: variant "accessory/tie" is not an option in manifest.variants` | The drawing has an option the manifest does not list. | Add it to the manifest or correct the name. |
| `manifest.variants[0].default: must be one of the option ids` | The group's `default` is not among its options. | Correct it. |

**Eyes**

| Message | What happened | Fix |
| --- | --- | --- |
| `svg: at least one data-pk-eye with a data-pk-pupil inside is required` | There is no complete eye. For plants the message is `svg: a plant needs a face too: at least one data-pk-eye with a data-pk-pupil inside`. | Add an eye with its pupil. |
| `svg: <g data-pk-eye="1" data-pk-eye-range="3 4.5"> has no data-pk-pupil element inside` | An eye without a pupil. | Put `data-pk-pupil` on the pupil, inside the eye. |
| `svg: <g data-pk-pupil="1"> must be inside a data-pk-eye element` | A pupil outside any eye. | Move it inside, or put `data-pk-eye` on the group that contains it. |
| `svg: data-pk-eye-range on <g data-pk-eye="1" data-pk-eye-range="3 4,5"> must be one or two numbers between 0 and 20` | The range has an invalid value: here a decimal comma, read as a third number. | One or two numbers, with a decimal point, not all zero. |

**Motion**

| Message | What happened | Fix |
| --- | --- | --- |
| `svg: <g data-pk-anim="wag" data-pk-origin="52 94" data-pk-speed="0.6"> is moved by the engine, so it cannot have a transform attribute (draw it at its final coordinates; a transformed <g> around it works only without data-pk-origin)` | An element with `data-pk-anim`, `data-pk-blink` or `data-pk-pupil` has a `transform`. Typical after moving a group in Inkscape. | Remove the `transform` and move the shapes inside the group. |
| `svg: <g data-pk-anim="wag" data-pk-origin="52 94" data-pk-speed="0.6"> has data-pk-origin but sits inside <g>, which has a transform: the origin would not be in viewBox units (remove the transform from the ancestors, or bake it into the shapes)` | An outer group has a `transform`. | Remove the `transform` from that group. |
| `svg: <g data-pk-blink="1" data-pk-anim="bob"> can be only one of data-pk-anim, data-pk-blink, data-pk-pupil` | Two roles on the same element. | Use two groups, one inside the other. |
| `svg: <g data-pk-origin="52 94" data-pk-speed="0.6"> has data-pk-origin/speed/phase without data-pk-anim` | Pivot, speed or phase without a movement. | Add `data-pk-anim`, or remove the others. |
| `svg: data-pk-anim="jump" must be one of: breathe, sway, bob, wag, float, wiggle` | A movement that does not exist. | Pick one of the six. |
| `svg: data-pk-speed="6" must be a number between 0.25 and 4` | Speed out of range. Likewise for `data-pk-phase` (between 0 and 1) and `data-pk-origin` (two numbers). | Correct the value. |

**Manifest**

| Message | What happened | Fix |
| --- | --- | --- |
| `manifest.id: must be lower-case letters, digits and dashes, starting with a letter` | The `id` has capitals, spaces, or starts with a digit. | For example `my-snail`. |
| `manifest.author: required` | A required field is missing (the same goes for `name`, `license` and every `label`). | Fill it in. |
| `manifest.kind: must be "animal" or "plant"` | A kind that does not exist. | Pick one of the two. |
| `manifest.pkc: must be 1` | `pkc` is missing or written in quotes. | Write `"pkc": 1`. |

The characters repository adds a few checks of its own (the licence, the folder name, a
reaction to every state, no unknown fields in the manifest): its messages say for themselves
what is missing.

### The licence: CC BY 4.0

Community characters are published under the
[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)
licence (CC BY 4.0). For you as the artist this means:

- **you remain the author** and keep your rights. You can use your drawing elsewhere as you
  wish, under other licences too;
- **anyone may** copy, redistribute and adapt the character, commercially as well, **provided
  they credit you**: give your name, the licence, and say whether they changed anything;
- **the app credits you**: the name you write in `author` appears in the credits of Pomodoro
  Paws, next to the character's name and the licence;
- **there is no taking it back**: you can stop distributing the drawing, but whoever already
  received it under this licence can go on using it;
- **it has to be yours**: by publishing you state that the drawing is your own original work.
  Do not trace or copy existing characters, mascots or artwork, including those of other apps.

In the manifest you write `"license": "CC-BY-4.0"`. The code in the characters repository, by
contrast, is under the MIT licence, like the app and its ten built-in characters. This is a
summary, not legal advice: the
[text of the licence](https://creativecommons.org/licenses/by/4.0/legalcode) is what counts.

### Submitting your character

Community characters live at
[github.com/inalto/pomodoro-paws-characters](https://github.com/inalto/pomodoro-paws-characters).
To submit yours you need a GitHub account.

1. Make your own copy of the repository with **Fork**, download it (`git clone`) and run
   `npm ci` in it.
2. Create the character's folder: `npm run new -- your-id`. It must hold exactly two files,
   `character.svg` and `manifest.json`, and nothing else.
3. Draw, then run `npm run validate -- your-id` until it has nothing left to report.
4. Run `npm run build`: it refreshes the `.pkc.json` file, the previews and the galleries.
   These generated files are part of the submission: `npm run check` verifies that they are
   up to date.
5. Record your changes (`git add`, `git commit`), upload them to your copy (`git push`), and
   on GitHub open a **pull request** to the original repository. One character per pull
   request.
6. Fill in the checklist that the pull request shows you: who the character is, and the
   statement that the drawing is yours and that you publish it under CC BY 4.0.

The rule book is the repository's
[CONTRIBUTING.md](https://github.com/inalto/pomodoro-paws-characters/blob/main/CONTRIBUTING.md):
it lists everything that is checked, by the tools and by the person who reviews. Where it
differs from these steps, it is the one to follow.

---

## 7. Quick reference

Every attribute of the format, one line each. For the details:
[attribute table](../character-format.en.md#attribute-table) and
[validation rules](../character-format.en.md#validation-rules) in the specification.

| Attribute | Where it goes | Value | What it does | Details |
| --- | --- | --- | --- | --- |
| `data-pk` | root `<svg>` | `1` | declares the format; required, together with `viewBox="0 0 200 200"` | [The SVG file](../character-format.en.md#the-svg-file) |
| `data-pk-fill` | shapes, groups, the `<stop>`s of a gradient | `slot`, `slot-dark`, `slot-light`, `slot-ink` | the fill follows the slot (on a `<stop>`: its `stop-color`) | [Colours](../character-format.en.md#colours) |
| `data-pk-stroke` | shapes and groups | as above | the outline follows the slot | [Colours](../character-format.en.md#colours) |
| `data-pk-eye` | one element per eye | `1` | this is an eye: it must contain a pupil | [Eyes](../character-format.en.md#eyes) |
| `data-pk-eye-range` | on the `data-pk-eye` element | one number, or two (horizontal vertical), from 0 to 20; 4 when absent | how far the pupil may travel | [Eyes](../character-format.en.md#eyes) |
| `data-pk-pupil` | inside a `data-pk-eye` | `1` | the part that follows the pointer | [Eyes](../character-format.en.md#eyes) |
| `data-pk-blink` | the whole eye, or a group that contains it | `1` | squashed at every blink | [Blinking](../character-format.en.md#blinking) |
| `data-pk-state` | any element | one or more of `idle` `focus` `break` `done` | visible only in those states | [States](../character-format.en.md#states) |
| `data-pk-variant-group` | any element, with `data-pk-variant` | group name | the group of choices it belongs to | [Shape variants](../character-format.en.md#shape-variants) |
| `data-pk-variant` | any element, with `data-pk-variant-group` | option name | visible only when it is the chosen option | [Shape variants](../character-format.en.md#shape-variants) |
| `data-pk-anim` | any element except the root | `breathe` `sway` `bob` `wag` `float` `wiggle` | looping movement | [Motion](../character-format.en.md#motion) |
| `data-pk-origin` | on the `data-pk-anim` element, not inside groups with a `transform` | `x y` | pivot of the movement | [Motion](../character-format.en.md#motion) |
| `data-pk-speed` | on the `data-pk-anim` element | `0.25` to `4` | relative speed | [Motion](../character-format.en.md#motion) |
| `data-pk-phase` | on the `data-pk-anim` element | `0` to `1` | offset of the loop | [Motion](../character-format.en.md#motion) |

Not part of the format, but needed:

| Attribute | Where it goes | What it does |
| --- | --- | --- |
| `display="none"` (or `style="display:none"`) | states without `idle`, non-default variants | hides in the file whatever is not the default look |
| `fill`, `stroke`, `stop-color` | every element with `data-pk-fill` / `data-pk-stroke` | the colour you see when the file is opened on its own |

Written by the app, not by you: `data-pk-current-state` and `data-pk-motion` on the root.
