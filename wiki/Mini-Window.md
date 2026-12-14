**English** · [Italiano](Mini-finestra)

# Mini window

The mini window is a small square that stays in front of your other windows and shows only the
character and the time left. It is meant for keeping an eye on the timer while you work in
another app.

![The mini window: the cat, 17:47 and the word Focus](images/mini.webp)

## Opening it

- On the Timer page, press the button **Apri la mini finestra** (open the mini window), the icon at
  the end of the row with **Reset** and **Salta**, or press **M**.
- The button and the shortcut appear only where a mini window can be opened (see below).

## What it shows and what it does

- The character, the countdown with a progress line along the edge of the square, and the phase name.
- Two small buttons appear when you hover the window with the mouse or move the keyboard onto it:
  one starts, pauses or resumes the timer (**Avvia**, **Metti in pausa**, **Riprendi**), the other,
  **Torna alla finestra principale** (back to the main window), closes the mini window.
- Going back to the main window: the button above, a double click on the window, or the Esc key.
- Space starts, pauses or resumes the timer.

## On the desktop app (Windows, macOS, Linux)

It is a second native window, 180 × 180 pixels, with no border, with a transparent background and,
unless you turn it off (see below), always on top, absent from the task bar and present on every
virtual desktop.

- You can drag the window anywhere by holding the character or the time.
- Only one of the two windows is on screen at a time: showing the mini window hides the main one,
  and the other way round. Closing the mini window brings the main one back.
- Starting the app again while it is running brings the visible window to the front instead of
  opening a second copy.
- The app remembers where you left the mini window and puts it back there, as long as that place is
  still on a connected screen. The first time it appears in the bottom-right corner.
- On Linux with Wayland the compositor may ignore "always on top", so the window can end up
  behind others. This depends on the system, not on the app.
- In **Impostazioni → Mini finestra** (settings → mini window) you choose whether it stays
  **Sempre in primo piano** (always on top) and **Su tutte le scrivanie** (on every desktop; on
  macOS **Su tutte le scrivanie e, con «Sempre in primo piano», sopra le app a schermo intero**,
  also over full-screen apps when always on top is on too). Both apply from the next time you open
  the mini window.
- On macOS, with both options on, the mini window is meant to become a panel that does not bring
  the app to the front when you click it (opening it still does) and to sit above the menu bar
  too, and while it is open the app's icon is not in the Dock: all this is meant to keep it
  visible over an app in full screen as well. This has not been tried on a real screen yet, on
  any macOS version. Turning either option off makes it an ordinary window again.
- The square around the character can be made transparent: in **Personalizza → Sfondo →
  Trasparenza**, **Opacità del riquadro della mini finestra** (mini window panel opacity), from
  100 % (how it has always been) to 0 % (only the character and the time are left). The time and
  the phase sit on a plate that is at least 92 % solid, and the character never fades. It works on
  Windows, macOS and Linux; in the browser (the Picture-in-Picture window) and on a phone there is
  no slider. Details and limits in [Characters and backgrounds](Characters-and-Backgrounds).

## In the browser

The web version uses Document Picture-in-Picture, a browser feature that opens a small window
that stays on top. It is available in Chromium-based browsers (Chrome, Edge and similar). Where the
browser does not offer it, the button and the **M** shortcut are not shown. The Picture-in-Picture
window shows the same view; when you close it, nothing else changes.

## On a phone

There is no mini window on Android or iOS: the system does not let an ordinary app stay on top of
the others. The button is not shown. On a phone the app instead schedules a system notification for
the end of the phase (if you turned notifications on). On Android it has been tried only in an
emulator, where the notification arrives on time; not on a real phone, and not at all on iOS.
