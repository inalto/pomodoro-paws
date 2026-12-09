**English** · [Italiano](Privacy-it)

# Privacy

Short version: no account, no advertising, no tracking, and your data stays on your device unless
you decide to export it.

## What the app stores

- Your **sessions** (phase, task text, planned and actual duration, start and end time, the time
  zone offset, whether it was completed), your **daily goals**, your **settings** and appearance
  preferences, the **timer state** (so a running session survives closing the app), the characters
  you **added** from files, and a random identifier for the device that is written into exports.
- Nothing else. There is no profile, no email, no name, no location.

## Where it is stored

| Version | Where |
| --- | --- |
| Desktop app | A SQLite database file named `pomodoro-paws.sqlite3` in the app's data folder of your system (for the identifier `com.inalto.pomodoropaws`). |
| Web version | The browser's `localStorage`, under the key `pk.state.v1`, plus a few small flags (for example that today's goal question was answered). It belongs to the site's address, so another browser or another address has its own. |
| Android and iOS | The app's private folder. Uninstalling the app deletes the data: export first. |

## What is never sent

The app makes no network requests while you use it: no telemetry, no analytics, no crash
reports, no update check. The font (Nunito), the sounds and the drawings are included in the app or
generated on your device, so nothing is loaded from a CDN. The desktop app also carries a content
security policy that blocks every remote address.

Two honest limits:

- **Loading the web version is an ordinary request** to whoever serves the page (for the project's
  site, GitHub Pages), which, like any web server, sees that a page was asked for. After the page
  is loaded the app does not talk to the network. The desktop app does not need the network at all.
- **Links** to the repository or to the community characters open in your own browser, only when
  you click them.

## Characters from files

A character you add is untrusted input. It must pass the format's rules (no scripts, no event
handlers, no external references, no CSS functions that fetch something), and only the cleaned
drawing is saved. Added characters are checked again every time they are loaded, even when they
come with an import, and they cannot make network requests.

## Your control

- **Export** (**Esporta storico**) writes a plain JSON file that stays where you save it.
- **Cancella tutto lo storico** deletes every session and goal from the device, for real. In the
  desktop app the database file is also compacted so the deleted rows do not linger in it. See
  [Backup, import and export](Backup-Import-Export).
- **Deleting one session** erases its task text and keeps only an anonymous marker (identifier,
  phase and times) so that importing an older file does not bring it back.
- In the browser, clearing the site's data in the browser settings removes everything the web
  version stored.
- If the saved data in the browser turns out to be unreadable, the app recovers what it can, says
  so, and keeps a copy of the original under `pk.state.v1.corrupt` instead of overwriting it.

## Notifications

If you turn them on, notifications are shown by your system or browser, locally. The app asks for
the permission when you switch them on; see [Troubleshooting and FAQ](Troubleshooting-and-FAQ) if
they do not appear.
