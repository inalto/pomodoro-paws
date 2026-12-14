**English** · [Italiano](Il-timer)

# The timer

Contents: [Phases and the cycle](#phases-and-the-cycle) · [Presets and durations](#presets-and-durations) ·
[Start, pause, resume](#start-pause-resume) · [When a phase ends](#when-a-phase-ends) ·
[Automatic start](#automatic-start-and-the-two-minute-rule) · [Skip](#skip) · [Reset](#reset) ·
[Keeping time](#how-the-timer-keeps-time) · [Keyboard shortcuts](#keyboard-shortcuts)

## Phases and the cycle

There are three phases: **Focus**, **Pausa breve** (short break) and **Pausa lunga** (long break).
A cycle is a number of focus sessions followed by one long break. By default that is four
focus sessions: focus, short break, focus, short break, focus, short break, focus, long break.
After the long break a new cycle starts.

The row of dots under the countdown shows how many focus sessions of the current cycle are done.
Each new day starts a new cycle: if the timer is idle and was last used on an earlier day, the dots
reset and a break left waiting goes back to a focus. A session in progress or paused is never touched,
but if you reset or skip it the next day, the cycle starts from zero.

You can pick the phase with the three tabs at the top of the page, but only while the timer is
idle. While a session is running or paused the tabs are locked, with the hint **Per cambiare fase,
azzera o salta la sessione in corso** (to change phase, reset or skip the current session).

## Presets and durations

Durations are in **Impostazioni** (settings) under **Timer**. There are three presets, shown as
focus / short break / long break in minutes:

| Preset | Focus | Short break | Long break |
| --- | --- | --- | --- |
| **Pomodoro classico** (classic Pomodoro, the default) | 25 | 5 | 15 |
| **Deep Work** | 50 | 10 | 30 |
| **Studio leggero** (light study) | 15 | 3 | 10 |

![The Timer section of the settings, with the three presets selected and durations below](images/settings.webp)

You can also set each duration yourself, from 1 to 180 minutes, and the number of focus sessions
before the long break (**Pomodori prima della pausa lunga**), from 1 to 12. When the numbers do not
match a preset the page says **Personalizzato** (custom).

Changes apply at once, with no save button. An idle timer follows the new durations immediately; a
session already running keeps its length, and the new durations count from the next one.

## Start, pause, resume

**Start** begins the countdown of the current phase. **Pausa** (pause) stops it and keeps exactly
what was left; **Riprendi** (resume) continues from there. Time spent paused is not part of the
session.

## When a phase ends

When the countdown reaches zero the session is recorded as completed, and the timer moves to the
next phase and waits, idle. On the Timer page a banner proposes it:

- after a focus session, **Ottimo lavoro! Pausa di 5 minuti?** (the number is the length of the
  break that comes next);
- after a break, **Pronto per un altro focus?** (ready for another focus?).

![The banner after a focus session, proposing a 5-minute break](images/break-proposal.webp)

If you are on another page of the app, a short message says the phase has ended. If notifications
are on, you also get a system notification; see [Troubleshooting and FAQ](Troubleshooting-and-FAQ)
if it does not appear.

## Automatic start and the two-minute rule

In **Impostazioni → Timer** two switches let the next phase start on its own:
**Avvia le pause in automatico** (start breaks automatically) and **Avvia il focus in automatico**
(start focus automatically). Both are off by default.

Automatic start only applies if you are there. The timer starts the next phase on its own only
when it notices the end of the previous one within **two minutes** (120 seconds) of when it was
due. If the computer was asleep or the app was closed and the end is noticed later, the next phase
is only proposed and waits for you. The session that ended is still recorded with the time it was
meant to end, not the time you came back.

The margin is two minutes and not a few seconds because browsers can let a hidden tab wake up
only about once a minute.

## Skip

**Salta** (skip) leaves the current phase now.

- Skipping a **focus** session takes you to the break that would have followed it. The focus does
  not count as a pomodoro and the cycle does not move forward. If the focus had been running for a
  minute or more, the app first asks **Saltare questo focus?** (skip this focus?) with the note
  that the pomodoro in progress will not be counted; **Continua** keeps going, **Salta** confirms.
  A focus that has run for less than a minute is skipped without a question.
- Skipping a **short break** (the button reads **Salta la pausa**) goes to focus.
- Skipping a **long break** goes to focus and starts a new cycle.

An interrupted session of at least 5 seconds is recorded as interrupted; it adds to focus time but
is not a pomodoro (see [History and statistics](History-and-Statistics)). Anything shorter than
5 seconds is treated as an accidental start and is not recorded.

## Reset

**Reset** returns the current phase to its full length, idle, on the same phase. If a session is
running or paused the app asks first, **Azzerare la sessione?** (reset the session?): the time
goes back to the start and the session does not count as completed. **Azzera** confirms,
**Continua la sessione** keeps going. With the timer idle, Reset does not ask. The 5-second rule
above applies here too.

## How the timer keeps time

The timer does not count seconds. When a session starts it stores the moment it will end, and
what is left is always that moment minus the current time. For this reason it does not lose time
when you switch tab, when the window is hidden or when the computer goes to sleep. In the desktop
app the Rust process closes the phase on time even with the window hidden. If the system clock is
set back while a session is running, the countdown does not wait for the clock to catch up: it
restarts from what was left at the last start or resume.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Space | Start, pause or resume |
| R | Reset (asks first if a session is under way) |
| S | Skip the current phase (asks first during a focus that is well under way) |
| M | Open the [mini window](Mini-Window), where it is available |
| ? | Show the list of shortcuts, from any page |

Space, R, S and M work on the Timer page, when the keyboard is on the page itself and not on a
text field or a button. Combined with Ctrl, Alt or Cmd they are left alone. You can turn the
shortcuts off in **Impostazioni → Aspetto → Scorciatoie da tastiera**.
