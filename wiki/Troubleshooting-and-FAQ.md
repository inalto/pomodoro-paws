**English** · [Italiano](Problemi-e-FAQ)

# Troubleshooting and FAQ

Contents: [Installing](#installing) · [Notifications and sounds](#notifications-and-sounds) ·
[The timer](#the-timer) · [Data and storage](#data-and-storage) · [The mini window](#the-mini-window) ·
[Questions](#questions)

## Installing

### Windows says "Windows protected your PC"

The installers are not signed yet, so SmartScreen shows this warning. Click **More info**, then
**Run anyway**. The `.msi` shows "Unknown publisher". If Smart App Control is on (Windows 11), an
unsigned installer may be blocked outright; in that case use the web version or build from source.

### macOS refuses to open the app

The app is not notarised. On the first launch macOS refuses: open *System Settings → Privacy &
Security* and press **Open Anyway** (or right-click the app and choose *Open*).

### Linux: the AppImage does not start

Make it executable first: `chmod +x Pomodoro-Paws*.AppImage`. There is no other warning. Packages
(`.deb`, `.rpm`) install the usual way.

### Android asks to allow unknown sources

The unsigned build is a debug `.apk`, with "DEBUG-unsigned-for-testing-only" in its file name. The
phone asks you to allow installs from unknown sources. It is experimental: it has been tried only in
an emulator, not on a real phone.

### No update appears

Only the desktop app updates itself (on a phone the store does it, and the web version is always
the latest). If you see no notice:

1. The check may be off: **Impostazioni → Aggiornamenti → Controlla aggiornamenti** (Settings →
   Updates → Check for updates). There, **Controlla ora** (check now) asks GitHub at once and says
   what it found.
2. Until a release is **published** there is nothing to find: **Controlla ora** says "Non ho
   trovato una versione pubblicata" (no published version found).
3. If you chose **Salta questa versione** (skip this version), that version is not offered again
   (a newer one is).
4. Without a network the background check stays silent; **Controlla ora** says it cannot reach
   GitHub.

Some installs cannot update themselves: an AppImage or a macOS app in a folder you cannot write to,
or an executable you built yourself. They show the notice with **Scarica dal sito** (download from
the site), which opens the latest release page. Installs from `.deb` and `.rpm` ask for the
administrator password, installs from `.msi` for Windows' approval.

## Notifications and sounds

### I get no notification when a session ends

1. Turn them on in **Impostazioni → Notifiche → Avvisami quando finisce una sessione** (notify me
   when a session ends). They are off by default.
2. If the app says **Le notifiche sono bloccate per questa app** (notifications are blocked for
   this app), allow them in the browser's or the system's settings, then come back and try again.
3. If it says **Le notifiche sono attive, ma qui manca ancora il permesso**, press **Consenti le
   notifiche** (allow notifications).
4. In the browser, the notification is shown only when the page is hidden or not focused: if you
   are looking at the timer, you do not need one.
5. If the page says **Questo dispositivo non supporta le notifiche**, the device or browser has no
   notifications for web apps.

A browser tab that has been closed cannot notify you: the notification comes from the open page.
Keep the tab open (it can be in the background), or use the desktop app.

### The sounds do not play

Browsers keep a page silent until you have clicked, touched or pressed a key on it. Press
**Start**, and sounds work from then on. Also check **Suoni attivi** and the volume in
**Impostazioni → Suoni**, and your device's volume. With several tabs open, only one plays. See
[Sounds](Sounds).

### On a phone, the meow is replaced by a system sound

When the app is in the background on a phone, the phase-end notification is scheduled with the
system, and the sound is the system's. This is not tried on a real phone yet (on Android, only in an
emulator).

## The timer

### I switched tab or locked the screen. Did I lose time?

No. The timer stores the moment the session ends and always computes what is left from that. See
[The timer](The-Timer).

### I closed the app (or the computer slept) and the next phase did not start

Automatic start only works if the end of the phase is noticed within two minutes. After a longer
gap the app proposes the next phase and waits for you. The session that ended is recorded with the
time it was supposed to end. A web tab that is closed does not run at all; on reopening it notices
the end and records it.

### My session was not recorded

A session interrupted before 5 seconds is treated as an accidental start and is not recorded.
Pauses are not recorded on their own either: the session is saved when it ends, or when you reset
or skip it.

### A skipped focus did not count as a pomodoro

That is how it works: only a focus that reached zero is a pomodoro. A skipped or reset focus of at
least 5 seconds is recorded as interrupted and adds to the focus time. See
[History and statistics](History-and-Statistics).

### Which day does the week start on?

Monday, throughout the app: the week in the statistics and the columns of the heatmap.

## Data and storage

### The web version warns me about storage

- **Il browser non permette di salvare i dati** (the browser does not allow saving data): the timer
  works, but history and settings are lost when the page is closed. This happens in private
  browsing or when the browser blocks site storage. Use a normal window or allow storage for the
  site.
- **Una parte dei dati salvati non era leggibile**, or **I dati salvati non erano leggibili**
  (some, or all, of the saved data was not readable): the app recovered what it could, or started
  from scratch, and kept a copy of the original data in the browser under `pk.state.v1.corrupt`.

### There is a limit on how much history the web version can hold

Yes. The browser gives each site about 5 MB of `localStorage`. That is a lot of pomodoros, but not
years of them. For a long history use the desktop app, or export from time to time. If a save fails
because there is no space, the app says **Non riesco a salvare i dati: lo spazio potrebbe essere
esaurito**.

### I cleared my browser data and lost everything

The web version keeps everything in the browser's storage, so clearing site data removes it. Export
regularly if the history matters to you: [Backup, import and export](Backup-Import-Export).

### How do I move my history to another device?

Export on the first one, import on the second. There is no automatic sync.

### An import file was refused

The message says why. The usual reasons are that the file is not an export of this app, comes from a
newer version, is damaged, or contains an impossible value. Nothing is changed when a file is
refused. See [Backup, import and export](Backup-Import-Export).

### I had an earlier version under another name

The app was renamed. An old native install of the first prototype (different identifier, different
data file) is not found by the new one. Export from the old one if you can, and import into the new.

## The mini window

### The mini window is not on top on Linux

On Linux with Wayland the system may ignore "always on top". This depends on the compositor, not on
the app.

### The "Trasparenza" slider is missing, or the window is not transparent

The **Personalizza → Sfondo → Trasparenza** block exists only in the desktop app, not in the browser
or on a phone. The **mini window** slider is there on Windows, macOS and Linux; the **app
background** slider (main window) is there **only on Windows**: on macOS and Linux the main window
stays opaque because it has not been tried there, and on macOS transparency uses a private Apple API
that the Mac App Store does not accept. On Linux a transparent window also needs a running
compositor. If the slider is there but you cannot see the desktop, check that it is not at 100 % (the
normal value, which shows nothing). The main window's minimum is 30 %, and the cards with text stay
nearly solid anyway (at least 92 %) so they remain readable. Details in
[Characters and backgrounds](Characters-and-Backgrounds).

### There is no mini window on my phone, or in my browser

Phones do not allow a floating window, so there is none. In the browser the mini window needs
Document Picture-in-Picture, which Chromium-based browsers (Chrome, Edge) offer. See
[Mini window](Mini-Window).

## Questions

### Can I use it in English?

Not yet: the interface is in Italian only. This wiki quotes the Italian labels with translations.

### Is there an account, or sync between devices?

No account and no sync. Use export and import to move data.

### Does it send anything anywhere?

No data of yours. The only request made on its own is the desktop app's update check, to GitHub,
with no data of yours; turn it off in **Impostazioni → Aggiornamenti**. See [Privacy](Privacy).

### How do I report a bug or ask for a feature?

Open an issue at <https://github.com/inalto/pomodoro-paws/issues>; you can write in Italian or
English, and please do not paste personal data. To suggest a character for someone to draw, use
the issue form in the community characters repository. See [Contributing](Contributing).
