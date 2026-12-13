**English** · [Italiano](Backup-importa-esporta)

# Backup, import and export

Your history lives on one device. Export and import are how you keep a copy, move to another
device, or merge two histories. Everything is in **Impostazioni → Dati e privacy** (settings,
data and privacy).

## Exporting

**Esporta storico** (export history) saves a file named `pomodoro-paws-YYYY-MM-DD.json`, with
today's date. In the browser it is downloaded; in the desktop app you choose where to save it.

The box **Includi impostazioni** (include settings) decides whether the file also carries your
settings and appearance preferences: durations, sounds, theme, the chosen character and
background, and the characters you added. Without it the file has only sessions and goals.

Your own meows are not in this file (only which meows play, with the settings): they travel in a
separate sound pack, from **Impostazioni → Suoni** (see [Sounds](Sounds#sound-pack)).

The file is plain JSON, readable in any text editor:

- `format` is `"pomodoro-paws"` and `version` is `1`, which is how the app recognises its own files;
- `sessions`: one entry per recorded session, with an identifier, the phase, the task, planned and
  actual duration, start and end times, whether it was completed, the time zone offset, the time
  of the last change and the device identifier;
- `goals`: one entry per date with the target;
- `settings` and `prefs` only if you included settings.

Deleted sessions travel as markers with no task text (see below).

## Importing

**Importa storico** (import history) opens a file picker (files up to 50 MB). The app reads and
checks the file first, and **writes nothing yet**: it shows a preview such as "12 nuove, 3
aggiornate, 40 già presenti, 1 duplicate ignorate, 0 eliminate" (new, updated, already present,
duplicates ignored, deleted), and the same for goals. You then press **Importa** to apply it, or
cancel and nothing has changed.

If the file contains settings, the box **Applica anche le impostazioni contenute nel file** (also
apply the settings in the file) lets you choose whether to use them.

![The settings page; the import and export controls are in the data section further down](images/settings.webp)

### How collisions are resolved

Every session has a stable identifier and the time of its last change. When a file is merged:

| Situation | Result |
| --- | --- |
| A session in the file is not on this device. | It is added. |
| The same session (same identifier) is on both sides. | The more recent change wins. If the times are equal, the copy on this device stays. |
| A deletion in the file is more recent than the session here. | The session is deleted. |
| A session has a different identifier but the same phase and the same start time as a session here. | It is the same pomodoro exported twice: it is ignored as a duplicate. |
| The file has a deletion marker for a session this device never had. | The marker is kept so the deletion keeps travelling, but it counts nowhere. |
| A goal in the file is for a date that has one here. | Same rule as sessions: the more recent change wins. |

Importing the same file twice changes nothing the second time. Tasks in the file are tidied like
tasks typed in the app (spaces collapsed, 120 characters at most).

### When a file is refused

A file is accepted whole or refused whole: if any row is invalid, nothing is imported and nothing
is modified. The app says why and lists the first rows at fault. A file is refused when:

- it is not valid JSON;
- it is not an export of this app (**Il file non è un'esportazione di questa app**);
- it comes from a newer version of the format;
- it is incomplete or damaged;
- a row has impossible values: a date outside the calendar, a negative duration, an end before the
  start, a time zone offset that does not exist, or a phase longer than 180 minutes.

If the preferences in an otherwise valid file are damaged, the sessions are imported anyway and
the app's appearance stays as it was. Characters added from files that arrive with an import are
checked again like any new file, and they are added to the ones already on the device (24 at most).

## Clearing the history

**Cancella tutto lo storico** (delete the whole history) asks **Cancellare tutto lo storico?**
for confirmation. It deletes every session and every goal from this device, for real, and it
cannot be undone. Your settings, the character and the added characters stay.

Because no markers are left either, importing an older export file afterwards brings the
cleared sessions back. If you want them gone for good, delete the export files too.

## Deleting a single session

From the day detail in **Storico** you can delete one session. The app erases its task text and
keeps an anonymous marker with the identifier, the phase and the times, so that importing an older
file does not make it reappear. The marker is not counted in any statistic.

## Moving between web and desktop

The web version and the desktop app keep separate histories. To move from one to the other, export
on the first and import on the second. There is no automatic sync.
