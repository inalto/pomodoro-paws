**English** · [Italiano](Personaggi-e-sfondi)

# Characters and backgrounds

The **Personalizza** (customise) page is where you choose the companion that sits next to the
countdown, how it looks, and the background behind the timer. Every change is saved at once.

![The customise page: a grey fox with a violet bow, and the list of characters](images/customize.webp)

## The ten characters

Ten characters come with the app, all original and drawn for it:

| Group | Characters (Italian name) |
| --- | --- |
| **Animali** (animals) | Gatto (cat), Cane (dog), Coniglio (rabbit), Volpe (fox), Orso (bear), Pinguino (penguin) |
| **Piante** (plants) | Cactus, Germoglio (sprout), Girasole (sunflower), Pomodoro (tomato) |

![The ten characters side by side](images/characters.webp)

The cat is the default. What the character does follows the timer: it is calm while waiting,
works while a focus session runs, relaxes during a break and celebrates when a session ends. The
eyes follow the pointer (or your last touch) and blink now and then. With reduced motion
(see below) colours, shapes and poses stay, but nothing moves.

## Making it yours

On the left, **Anteprima** (preview) shows the character. The four buttons under it,
**In attesa** (waiting), **Al lavoro** (working), **In pausa** (on a break) and **Festeggia**
(celebrating), let you look at each state without running the timer.

On the right:

- **Personaggio** (character): choose one. Characters you added yourself appear in a third group,
  **Aggiunti** (added);
- **Colori** (colours): each part of the character that can change colour has a row of ready-made
  swatches and **Colore libero** (free colour), which opens a colour picker;
- **Forme** (shapes): alternatives for the ears, the tail, accessories and similar details,
  depending on the character;
- **Sorprendimi** (surprise me) picks a random combination of colours and shapes;
- **Ripristina predefiniti** (restore defaults) puts the character back as it was drawn.

Each character remembers how you left it. If you change the colours of the fox, switch to the cat
and come back, the fox still has them. A character with no options says so on the page.

## Backgrounds

**Sfondo** (background) offers eight, shown as small swatches under **Scegli lo sfondo**:

**Carta** (paper, the default), **Pois** (polka dots), **Tovaglia a quadretti** (checked
tablecloth), **Alba** (dawn), **Finestra con pioggia** (window with rain), **Mensola con piante**
(shelf with plants), **Cielo stellato** (starry sky) and **Tinta unita** (plain colour).

**Tinta dello sfondo** (background tint) lets you replace the background's colour with your own;
the tint follows you from one background to the next, and **Ripristina tinta** (reset tint) removes
it.

### Transparency

Right after the backgrounds, in **Personalizza → Sfondo**, the **Trasparenza** (transparency) block
lets you see the desktop behind the app. It has one or two sliders, with the value in percent next
to them (in steps of 5 %); the effect shows at once and saves itself. 100 % is the normal look, and
the starting value.

- **Opacità dello sfondo dell'app** (app background opacity, 30 % to 100 %): fades the main
  window's background. Cards, navigation, buttons, fields, dialogs and toasts stay at least 92 %
  solid, and text that sits directly on the page (titles, intros, the day switcher in History) gets
  a small plate in the same colour as the cards.
- **Opacità del riquadro della mini finestra** (mini window panel opacity, 0 % to 100 %): fades the
  square around the character. At 0 % only the character and the time are left; the time and the
  phase sit on a plate that is at least 92 % solid. The character never fades. See
  [Mini window](Mini-Window).

**Where it is.** Only in the desktop app. The mini window's slider is there on Windows, macOS and
Linux; the main window's slider **only on Windows**. In the browser and in the phone apps the block
is not shown (a web page cannot be transparent, and a phone has no desktop behind it).

**The background in the mini window.** The mini window's panel wears the same background chosen
here, with the same tint, wherever the mini window exists.

### Accent colours

In **Personalizza → Colori d'accento** (accent colours) you choose the colour of buttons, dial and
marks: one for **Focus**, one for **Pausa breve** (short break) and one for **Pausa lunga** (long
break). Each row has eight suggested colours (the first is the built-in one) and **Colore libero**
(free colour) to pick any other. **Ripristina i colori** (reset colours) brings all three back to
the built-in ones.

The colour you pick gives the hue: the app darkens or lightens it as much as needed for text and
buttons to stay readable, in the light and in the dark theme. That is why a light yellow becomes an
ochre in the light theme. The choice also applies in the mini window.

**Legibility.** A translucent area over any desktop shows a colour somewhere between "the surface
over black" and "the surface over white", because every desktop pixel lies between the two. So
everything that carries text stays at least 92 % opaque: at that minimum every text colour, in both
the light and the dark theme, keeps AA contrast (at least 4.5:1) over black and over white, so over
any desktop, moving or colourful. This is a calculation, checked by a test on the app's colours; it
is not a measurement over your desktop.

**What has been tried.** On Windows: window styles and frame the same as before, maximise and
restore, and the pages with the slider at its lowest, with contrast measured in a browser over black
and white. **Not yet looked at** on a screen: the result over a real desktop, snapping to an edge,
the shadow and the startup. Nothing has been tried on macOS or Linux: there the main window stays
opaque and its slider is not shown.

## Theme and motion

In **Impostazioni → Aspetto** (settings, appearance):

- **Tema** (theme): **Sistema** (follow the device), **Chiaro** (light) or **Scuro** (dark);
- **Animazioni** (animations): **Sistema**, **Ridotte** (reduced) or **Complete** (full). With
  "Sistema" the app respects the device's reduce-motion setting.

![The customise page in the dark theme](images/customize-dark.webp)

The timer in the dark theme:

![The timer page in the dark theme](images/timer-dark.webp)

## More characters

You can add characters drawn by other people, or draw your own: see
[Creating characters](Creating-Characters). The project also keeps a repository of community
characters: <https://github.com/inalto/pomodoro-paws-characters>. The **Info** page lists every
character with its author and licence; the bundled ones are by Alain Martini under the MIT licence.
