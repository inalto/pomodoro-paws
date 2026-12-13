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
| **Campana all'inizio del focus** (bell at the start of focus) | A bell when a focus session starts. | on |
| **Miao a fine sessione** (meow at the end of a session) | A meow when a phase reaches zero. | on |
| **Tick dei secondi** (ticking seconds) | A soft tick every second while the timer runs. | off |
| **Suoni d'ambiente** (ambient sounds) | **Pioggia** (rain), **Caffè** (café) and **Lofi**, each with its own volume slider. | all at 0 (off) |

Next to the bell, the meow and the tick there is a **Prova** (try) button, and next to each ambient
sound an **Ascolta** (listen) button, to hear them without running the timer.

How they behave:

- The bell rings when a focus session starts from idle. It does not ring when you resume after a
  pause. If a focus session starts by itself after a break (see [The timer](The-Timer)), the bell
  comes just after the meow of the break that ended, and its little chime.
- The meow plays when a phase reaches zero. It does not play when you skip or reset.
- Ambient sounds play only while a focus session is running. They stop when you pause and during
  breaks. Bring a slider to zero to turn that sound off. You can mix the three.
- The tick, when on, follows the running timer in any phase.

## Good to know

- Browsers do not let a page make sound until you have interacted with it, with a click, a touch or
  a key. Pressing **Start** is enough. Until then the app stays silent.
- If the app is open in several tabs, only one of them plays the sounds, so you do not hear a
  bell several times.
- When a phase ends while the app is in the background on a phone, the sound you hear is the
  system's notification sound, not the meow: the app's sounds need the page to be awake. See
  [Troubleshooting and FAQ](Troubleshooting-and-FAQ).
