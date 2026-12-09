**English** · [Italiano](Obiettivi-e-task)

# Goals and tasks

Two small features sit around the timer: a goal for each day, and an optional task for each
session. There are no points, levels or rankings.

## The daily goal

The goal is the number of pomodoros you want to finish on a given day. A pomodoro is a focus
session that ran to zero; skipped and reset sessions do not count.

### Setting it

On the first opening of a day, if you have no goal for that day and the timer is idle, the app asks
**Quanti pomodori vuoi chiudere oggi?** (how many pomodoros do you want to finish today?).

![The goal dialog](images/goal-prompt.webp)

- Use the **−** and **+** buttons to choose a number from 1 to 48. The number shown at first is
  your **Obiettivo proposto** (suggested goal), 8 until you change it. If you choose a different
  number, the app remembers it as the new suggestion.
- **Imposta** (set) saves the goal for today.
- **Non oggi** (not today) sets nothing, and the question is not asked again that day.
- The box **Non chiedermelo più** (don't ask me again) turns the question off for good.

### Changing it later

- Under the cycle dots on the Timer page, the line "3 di 8 pomodori oggi" has a link
  **Cambia obiettivo** (change goal). If there is no goal the link reads **Imposta un obiettivo**
  (set a goal). The dialog that opens has **Togli l'obiettivo** (remove the goal).
- On the **Storico** page, the goal of the current day can also be edited from the day's detail.
  Goals of past days are shown but not edited.
- In **Impostazioni → Obiettivo** you can turn the daily question on and off
  (**Chiedimi l'obiettivo ogni giorno**) and change the suggested number.

When the number of pomodoros reaches the goal, a short message says **Obiettivo di oggi
raggiunto. Ben fatto!** (today's goal reached, well done). Without a goal the page just counts:
"2 pomodori oggi".

## Tasks

The field on the Timer page asks **Cosa farai in questa sessione?** (what will you do in this
session?). During a break it asks **Cosa farai nel prossimo focus?** (what will you do in the next
focus?), because the task you write there is for the focus that follows.

- It is optional, and limited to 120 characters. Extra spaces and line breaks are collapsed into
  single spaces, and characters that show nothing are dropped.
- The field suggests tasks you used recently (the last eight different ones), so a recurring
  task takes one click.
- The task you wrote stays in the field from one phase to the next until you change it.
- A session is saved with the task that is in the field when the session ends, so you can fix the
  wording while it runs. Breaks carry no task.
- Tasks that differ only by capital letters are the same task: "Tesi" and "tesi" are added
  together.

You can correct a task afterwards, or delete a session, from the **Storico** page: open the day
and use the edit button next to the session. Deleting a session removes it from the history and the
statistics, and cannot be undone.

Time per task shows up in two places. In **Storico**, each day lists the time spent on every task.
In **Statistiche**, **Task principali** (top tasks) ranks the ten tasks with the most focus time.
Sessions without a task are grouped as **Senza task** (no task). The rules are on
[History and statistics](History-and-Statistics).
