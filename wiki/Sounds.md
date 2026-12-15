**English** · [Italiano](Suoni)

# Sounds

The sounds are made by the app itself, on your device, with the browser's Web Audio. The one
exception is the meow: it is one of 15 short recordings supplied by the author, chosen at random
(never the same one twice in a row). They are included with the app (about 160 KB); in the
browser version they come from the same site as the app, never from anyone else. They are loaded
while a session is running, or when you press **Prova** (try) next to the meow; until then, or if your device
cannot play them, you hear the synthesized meow instead.

## The sounds

They are in **Impostazioni → Suoni** (settings, sounds).

| Setting | What it does | Default |
| --- | --- | --- |
| **Suoni attivi** (sounds on) | Master switch for everything below. | on |
| **Volume generale** (overall volume) | Overall level, 0 to 100%. | 70% |
| **Suono all'inizio del focus** (sound at the start of focus) | A sound when a focus session starts (the bell, or what you choose below). | on |
| **Suono a fine sessione** (sound at the end of a session) | A sound when a phase reaches zero: a random meow at the end of a focus, what you choose below at the end of a break. | on |
| **Tick dei secondi** (ticking seconds) | A soft tick every second while the timer runs. | off |
| **Suoni d'ambiente** (ambient sounds) | **Pioggia** (rain), **Caffè** (café) and **Lofi**, each with its own volume slider. | all at 0 (off) |

Next to the start sound, the end sound and the tick there is a **Prova** (try) button, and next to each ambient
sound an **Ascolta** (listen) button, to hear them without running the timer.

Under the **Lofi** slider there is **Brano lofi** (lofi tune), to choose which tune plays: **A caso**
(at random, the default) or one of six: **Sul divano** (on the sofa), **Fusa notturne** (night
purrs), **Gatto alla finestra** (cat at the window), **Coperta di lana** (woollen blanket),
**Baffi al sole** (whiskers in the sun), **Pisolino** (little nap). The tunes differ in tempo, key
and chords; **Pisolino**, for example, is in a minor key and **Coperta di lana** has no drums.
They are not recordings: the app generates them itself while they play, with Web Audio, and each
bar is played afresh (the melodies vary). The volume is always the one of the **Lofi** slider.

- With **A caso**, each time the Lofi starts (at the start of a focus, or with **Ascolta**) the app
  picks a tune, never the same as the last one while the app stays open. During a focus the tune
  does not change. Pressing **Ascolta** again with **A caso**, when only the preview is playing,
  picks another one.
- With a chosen tune, that one always plays. If you change the choice while the Lofi is sounding,
  the new tune fades in and the old one fades out. **Ascolta** plays the chosen tune.

How they behave:

- The start sound (the bell, by default) plays when a focus session starts from idle. It does not ring when you resume after a
  pause. If a focus session starts by itself after a break (see [The timer](The-Timer)), the start sound
  comes just after the sound of the break that ended (and its little chime, if it has one).
- The end sound plays when a phase reaches zero. It does not play when you skip or reset.
- Ambient sounds play only while a focus session is running. They stop when you pause and during
  breaks. Bring a slider to zero to turn that sound off. You can mix the three.
- The tick, when on, follows the running timer in any phase.

## Which sound

Under the switches, **Quale suono** (which sound) lets you choose what plays at two moments. At
the end of a focus a random meow always plays, as above.

| Moment | Choices | Default |
| --- | --- | --- |
| **Inizio del focus** (start of the focus) | **Campana** (bell), **Un miagolio a caso** (a random meow), one of the 15 included meows, one of yours | Campana |
| **Fine della pausa** (end of the break, short or long) | the same, plus **Nessun suono** (no sound) | Un miagolio a caso |

- The switches above still apply: the choice only says **which** sound plays; if the start or the
  end-of-session switch is off, that moment stays silent (and a note next to the choice, under the name of the moment, says *Ora non
  suona: «…» è spento.*, "it does not play now: ... is off"). The master switch silences everything too.
- Every meow, included or yours, is followed by the little chime, as at the end of a focus; the
  bell is not. A meow you choose plays even if you switched it off in the random pick.
- **Prova** next to a choice plays exactly what will play.
- If the chosen sound is gone (you deleted it, or its file is missing), the moment's default plays
  and the choice shows *Suono non trovato* (not found) or *(file mancante)* (file missing), with a note.
  If you import it again from a pack, the choice counts again.
- If the chosen recording is not ready yet, the app waits a moment (about a second and a half) and
  then plays the default.

## Your own meows

Under the sound switches, **I tuoi miagolii** (your meows) lets you add meows of your own and choose
which ones play.

### Adding

**Aggiungi suono…** (add a sound) opens the file picker; you can pick several files at once. On a
computer (desktop app and browser) you can also drag files onto the group: a dashed frame says
*Rilascia qui i file audio* (drop the audio files here). mp3 and wav work everywhere; ogg and m4a
depend on your device. A file that is not audio (a text, a picture) is refused. Anything dropped
outside the group (a file, a link) does nothing: the app does not leave its page.

- Each sound is added straight away: the silence at the start and at the end is cut, and it is set to
  play as loud as the included meows. Files over 10 MB are refused before they are read, files over a
  minute as soon as they are read. You can keep up to 20 sounds.
- If it is still longer than 5 seconds without its silences, **Taglia** (trim) opens: the waveform
  with a 5-second window to move, with the mouse or a finger on the waveform, or with the keyboard on
  the **Inizio della selezione** (start of the selection) slider (arrows: a tenth of a second; Page
  Up / Page Down: a second; Home / End: to the ends). **Ascolta la selezione** (listen to the
  selection) plays what will be kept; **Taglia e aggiungi** (trim and add) adds it, **Annulla**
  (cancel) or Esc does not. Closing the dialog also stops the preview.

### Using, renaming, adjusting

- **Quali usare** (which to use): **Inclusi e miei** (included and mine, the default) picks among the
  15 included meows and yours; **Solo i miei** (only mine) only among yours. "Solo i miei" can be
  chosen when at least one of your sounds is on; if you switch them all off, the pick is among all
  of them again.
- Each of your sounds has a switch: off, it is not picked (**Ascolta** still plays it).
  **Rinomina** (rename) opens the name in a field: Enter saves, Esc cancels. The **Volume** slider
  sets how loud it plays (100% is the file as it is; when it is added the app picks the value that
  matches the included meows). **Elimina** (delete) removes it, after a question.
- **Miagolii inclusi (15)** (included meows), folded, lists ours: each with **Ascolta** and a switch.
  The last one on cannot be switched off (*Tieni acceso almeno un miagolio.*, keep at least one meow
  on).
- Never the same sound twice in a row. A change counts from the next meow.
- What is kept is a cleaned copy (mono WAV, at most about 240 KB), never your original file, and it
  stays on this device: in the app's data folder (desktop and phones), or in the browser's storage
  (browser version).

### Sound pack

Your sounds are not part of the history export. To move them to another device, or keep a copy, use
**Pacchetto di suoni** (sound pack):

- **Esporta i miei suoni** (export my sounds) saves a file named
  `pomodoro-paws-suoni-YYYY-MM-DD.pks.json` (downloaded in the browser; in the app you choose where
  to save it, and the name must end in `.json`). It holds each sound's name, volume and WAV (in base64); about 6.5 MB at most.
- **Importa suoni…** (import sounds) reads a pack and adds the sounds you do not have yet (the same
  sound is never added twice), up to the limit of 20. It then says, for example, *Importazione
  finita: 2 aggiunti, 1 già presente, 0 scartati.* (2 added, 1 already there, 0 discarded), and how
  many were left out if there was no room. Every sound in the file is checked again as if you added
  it yourself; those that fail are discarded. A file over 6.5 MB, one that is not a pack, or one with
  more than 20 sounds is refused.
- **Autore (facoltativo)** (author, optional) puts your name in the pack (40 characters at most).
  If you tick *Le registrazioni sono mie: le condivido con licenza CC BY 4.0* (the recordings are
  mine: I share them under CC BY 4.0) the pack declares the CC BY 4.0 licence: anybody may use and
  adapt the sounds as long as they credit you. It needs the author's name, and should be ticked
  only if you recorded the sounds yourself. Without the box the pack declares no licence. The two
  fields are not remembered between visits.
- If a pack you import has an author or a licence, the final notice shows them (*Suoni di «Ada»,
  licenza CC BY 4.0.*), as plain text. Earlier versions (0.1.3) still import packs with these
  fields, without showing them.
- **Miagolii della comunità** (community meows, under the buttons) opens in your browser the
  `sounds/` folder of the
  [characters repository](https://github.com/inalto/pomodoro-paws-characters/tree/main/sounds):
  packs to import, and how to propose yours (only your own recordings).
- With **Includi impostazioni** (include settings) the history export carries which meows you use
  (the choices above, and the sounds chosen for the focus start and the break end), not the sounds. If one of your sounds is not on the other device, the default plays.

On phones (Android and iOS) files are picked with the system picker and cannot be dragged; the
meow, yours too, plays only while the app is open.

## Good to know

- Browsers do not let a page make sound until you have interacted with it, with a click, a touch or
  a key. Pressing **Start** is enough. Until then the app stays silent.
- If the app is open in several tabs, only one of them plays the sounds, so you do not hear a
  bell several times.
- When a phase ends while the app is in the background on a phone, the sound you hear is the
  system's notification sound, not the meow: the app's sounds need the page to be awake. See
  [Troubleshooting and FAQ](Troubleshooting-and-FAQ).
