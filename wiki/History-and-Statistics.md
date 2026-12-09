**English** · [Italiano](Storico-e-statistiche)

# History and statistics

Two pages show what you have done: **Storico** (history), a day-by-day view, and **Statistiche**
(statistics), the totals. This page explains exactly what they count, so the numbers can be
checked.

## The rules behind every number

- **A pomodoro** is a focus session whose countdown reached zero. Sessions you skipped or reset are
  not pomodoros.
- **Focus time** is the time actually spent counting down in *every* focus session, interrupted
  ones included. Paused time is not counted.
- **Breaks** are never counted, anywhere.
- **Deleted sessions** are ignored.
- **Which day a session belongs to:** the local day on which it *started*, using the time zone
  offset saved with the session. A session that crosses midnight stays on the day it started, and
  a session recorded in another time zone stays on its original day.
- **The week** starts on Monday.
- Only sessions that were really started are recorded, and an interrupted session shorter than
  5 seconds is not recorded at all.

## Storico (history)

![The history page with the heatmap and the detail of one day](images/history.webp)

### The heatmap

The grid has one square for each day of the last 53 weeks. Each column is a week, from Monday to
Sunday, and the squares after today only fill out the last week. The colour depends on that day's
pomodoros:

| Level | Pomodoros that day |
| --- | --- |
| 0 | none |
| 1 | 1 or 2 |
| 2 | 3 or 4 |
| 3 | 5, 6 or 7 |
| 4 | 8 or more |

The legend runs **Meno** (less) to **Di più** (more). The darker or stronger the green, the more
pomodoros; in the dark theme the fullest days are the lightest squares. Colour is never the only
information: each square has a text description for screen readers, such as the pomodoros and the
focus time of the day.

With the keyboard, the arrow keys move between days, Home and End go to the first and last day,
and Enter opens the day.

In the dark theme the same grid uses lighter squares for fuller days:

![The history page in the dark theme](images/history-dark.webp)

### The detail of a day

Choosing a day shows:

- **Obiettivo** (goal): the day's goal and how many pomodoros you did, with a bar. For the current
  day the goal can be edited here;
- **Pomodori** and **Tempo di focus**: the day's totals under the rules above;
- **Tempo per task** (time per task): focus time for each task, largest first. Tasks are grouped
  ignoring capital letters, and a group is shown with the spelling of its most recent session;
- **Sessioni del giorno** (the day's sessions): a timeline in start order with every session,
  breaks included, each marked **completata** (completed) or **interrotta** (interrupted). For
  focus sessions you can edit the task or delete the session.

You can move between days with the previous and next day buttons, and **Torna a oggi** (back to
today) returns to the present.

## Statistiche (statistics)

![The statistics page](images/stats.webp)

The summary has these figures. A *pomodoro day* below means a day with at least one pomodoro.

| Figure | How it is computed |
| --- | --- |
| **Oggi**, **Questa settimana**, **In totale** | Pomodoros and focus time for today, for the week from Monday, and for all recorded history. |
| **Serie attuale** (current streak) | Consecutive pomodoro days ending today. If you have not done a pomodoro yet today, the streak that reached yesterday is not broken: it is counted up to yesterday. |
| **Serie migliore** (best streak) | The longest run of consecutive pomodoro days ever. |
| **Media giornaliera** (daily average) | Total pomodoros divided by the number of pomodoro days, so days with nothing do not pull it down. |
| **Giorno migliore** (best day) | The day with the most pomodoros. On a tie, the earliest day. |
| **Sessioni completate** (completed sessions) | Pomodoros divided by all focus sessions started, as a percentage: the share of focus sessions that went to the end. |
| **Giorni attivi** (active days) | The number of pomodoro days. |

Below the summary:

- **Ultimi 30 giorni** (last 30 days): pomodoros for each of the last 30 days, ending today;
- **Per ora del giorno** (by hour of day): pomodoros by the hour in which they started;
- **Per giorno della settimana** (by day of the week): pomodoros by weekday, Monday first;
- **Task principali** (top tasks): up to ten tasks, ordered by focus time and then by number of
  pomodoros, with the same case-insensitive grouping as above. Sessions without a task are grouped
  as **Senza task**.

With no data yet the page says **Ancora niente da contare** (nothing to count yet).

## Fixing and deleting

You can change the task of a focus session, or delete it, from the day detail. Deleting removes
the session from the history and every statistic and cannot be undone. Behind the scenes the app
keeps an anonymous marker (identifier, phase and times, no task text) so that a later import of an
older file does not bring the session back; see [Backup, import and export](Backup-Import-Export).
