<!-- The Timer page: phase, character, countdown, cycle, task, controls and today's goal. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { emptyStateFor } from '@/companion';
import CharacterView from '@/components/CharacterView.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import CycleDots from '@/components/CycleDots.vue';
import GoalProgress from '@/components/GoalProgress.vue';
import GoalPrompt from '@/components/GoalPrompt.vue';
import PhaseTabs from '@/components/PhaseTabs.vue';
import SessionDoneBanner from '@/components/SessionDoneBanner.vue';
import TaskInput from '@/components/TaskInput.vue';
import TimerControls from '@/components/TimerControls.vue';
import TimerDial from '@/components/TimerDial.vue';
import UpdateNotice from '@/components/UpdateNotice.vue';
import { t } from '@/i18n';
import { miniSupported, openMini } from '@/mini';
import {
  app, call, goalAskedOn, markGoalAsked, onEvent, pause, progress, reset, resume, savePrefs, selectPhase, setTask,
  setTodayGoal, skip, skipDiscardsWork, start,
} from '@/stores/app';
import { toast } from '@/toast';
import type { CharacterState, Phase, Prefs } from '@/types';
import { updates } from '@/updates';

/** How long the character celebrates after a phase ends. */
const DONE_MS = 5000;
/** localStorage key prefix: the daily goal question was answered (or declined) on that date. */
const GOAL_ASKED_PREFIX = 'pk.goalPrompt.';
const SUGGESTIONS = 8;

/** Run a store action; on failure tell the user and carry on. Resolves to whether it worked. */
async function attempt(action: () => Promise<void>, message: string = t.timer.shell.actionFailed): Promise<boolean> {
  try {
    await action();
    return true;
  } catch (error) {
    console.error('[pk] action failed', error);
    toast(message, 'error');
    return false;
  }
}

// --- Character --------------------------------------------------------------

const justDone = ref(false);
let doneTimer: ReturnType<typeof setTimeout> | undefined;
/** The phase that follows was proposed, not started: the celebration lasts until it is started. */
let celebratingProposal = false;

function endCelebration(): void {
  clearTimeout(doneTimer);
  justDone.value = false;
  celebratingProposal = false;
}

const characterState = computed<CharacterState>(() => {
  if (justDone.value) return 'done';
  if (app.timer.status !== 'running') return 'idle';
  return app.timer.phase === 'focus' ? 'focus' : 'break';
});

/** The largest the character gets. The stylesheet below makes it smaller where the window is
 *  short, from the height that is really available, so the whole card stays in view. */
const CHARACTER_SIZE = 200;

// --- Phase completed: celebrate and propose the next step --------------------

const banner = ref<{ completed: Phase; next: Phase } | null>(null);

const nextMinutes = computed(() => {
  const next = banner.value?.next ?? app.timer.phase;
  if (next === 'focus') return app.settings.focus_min;
  return next === 'short_break' ? app.settings.short_break_min : app.settings.long_break_min;
});

const stopEvents = onEvent((event) => {
  if (event.type !== 'phase_completed') return;
  justDone.value = true;
  celebratingProposal = !event.auto_started;
  clearTimeout(doneTimer);
  doneTimer = setTimeout(endCelebration, DONE_MS);
  // When the next phase started on its own the shell shows a toast instead.
  banner.value = event.auto_started ? null : { completed: event.phase, next: event.next_phase };
});

// The proposal is over as soon as the timer moves on, however that happened.
watch(() => [app.timer.status, app.timer.phase] as const, ([status, phase]) => {
  if (banner.value && (status !== 'idle' || phase !== banner.value.next)) banner.value = null;
  // Started by the user: the character is on a break (or at work) at once, not still cheering
  // for the seconds that are left of the celebration. A phase that started on its own keeps it.
  if (status === 'running' && celebratingProposal) endCelebration();
});

const controls = ref<{ focusPrimary(): void } | null>(null);
const pageEl = ref<HTMLElement | null>(null);

/** True when the keyboard is nowhere: on the page itself, or on something that has just gone
 *  (removed from the page, or inside a dialog that has closed). */
function focusIsLost(): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body || !active.isConnected) return true;
  return active.closest('dialog:not([open])') !== null;
}

async function dismissBanner(): Promise<void> {
  const inside = pageEl.value?.querySelector('[data-test="done-banner"]')?.contains(document.activeElement) ?? false;
  banner.value = null;
  // The close button goes away with the banner: the keyboard moves to the next step, Start.
  if (!inside) return;
  await nextTick();
  controls.value?.focusPrimary();
}

// --- Hint under the character -------------------------------------------------

// The greeting names the companion on screen: "Il gatto è pronto", "La volpe è pronta"…
const hint = computed(() => {
  if (app.timer.status === 'paused') return t.timer.pausedHint;
  if (
    app.timer.status === 'idle' && app.timer.phase === 'focus' && app.today.pomodoros === 0 && banner.value === null
  ) {
    return emptyStateFor(app.prefs.character.id);
  }
  return '';
});

// --- Controls ---------------------------------------------------------------

const locked = computed(() => app.timer.status !== 'idle');
const confirmReset = ref(false);
/** Bumped to redraw the phase radios when the core refuses a change. */
const tabsKey = ref(0);

async function onSelectPhase(phase: Phase): Promise<void> {
  if (phase === app.timer.phase) return;
  if (!(await attempt(() => selectPhase(phase)))) tabsKey.value += 1;
}

function onReset(): void {
  if (app.timer.status === 'idle') void attempt(reset);
  else confirmReset.value = true;
}

function onResetConfirmed(): void {
  confirmReset.value = false;
  void attempt(reset);
}

// Skipping a focus that is well under way throws it away (it is recorded as interrupted and does
// not count): like Reset, it asks first. A break, a phase that has not started, or a focus that
// began a moment ago is skipped at once.
const confirmSkip = ref(false);

function onSkip(): void {
  if (skipDiscardsWork()) confirmSkip.value = true;
  else void attempt(skip);
}

function onSkipConfirmed(): void {
  confirmSkip.value = false;
  void attempt(skip);
}

const miniAvailable = miniSupported();
function onMini(): void {
  void attempt(openMini, t.timer.shell.miniFailed);
}

// --- Task -------------------------------------------------------------------

const suggestions = ref<string[]>([]);

async function loadSuggestions(): Promise<void> {
  try {
    suggestions.value = (await call({ type: 'recent_tasks', limit: SUGGESTIONS }, 'tasks')).tasks;
  } catch (error) {
    console.warn('[pk] could not load the recent tasks', error); // suggestions are a nicety
  }
}

watch(() => app.dataVersion, () => void loadSuggestions());

function onSaveTask(task: string): void {
  void attempt(() => setTask(task));
}

/** Enter in the task field: the natural next step is Start. */
function onTaskCommitted(): void {
  controls.value?.focusPrimary();
}

// --- Daily goal ---------------------------------------------------------------

const goalDialog = ref<'daily' | 'edit' | null>(null);

// The answer is remembered in two places: in the store for this visit (it outlives this page,
// which is created anew every time the user comes back to the Timer), and in localStorage for
// the next visits of the day, where the browser allows it.
function wasAsked(date: string): boolean {
  if (goalAskedOn(date)) return true;
  try {
    return window.localStorage.getItem(GOAL_ASKED_PREFIX + date) !== null;
  } catch {
    return false;
  }
}

function markAsked(date: string): void {
  if (date === '') return;
  markGoalAsked(date);
  try {
    const storage = window.localStorage;
    // Only today's mark is useful: drop the older ones.
    for (let i = storage.length - 1; i >= 0; i -= 1) {
      const key = storage.key(i);
      if (key !== null && key.startsWith(GOAL_ASKED_PREFIX)) storage.removeItem(key);
    }
    storage.setItem(GOAL_ASKED_PREFIX + date, '1');
  } catch {
    // Private mode or storage disabled: the mark in the store still covers this visit.
  }
}

/** The question opened by itself, so closing it gives the focus back to nothing: put it on Start. */
async function settleFocusAfterGoal(): Promise<void> {
  await nextTick();
  if (focusIsLost()) controls.value?.focusPrimary();
}

const goalInitial = computed(() =>
  (goalDialog.value === 'edit' && app.today.goal !== null ? app.today.goal : app.prefs.defaultGoal));

// Ask once per local day, on a quiet moment: never on top of a running session.
watch(
  () => [app.ready, app.today.date, app.today.goal, app.prefs.askDailyGoal, app.timer.status] as const,
  ([ready, date, goal, ask, status]) => {
    if (!ready || date === '' || goalDialog.value !== null) return;
    if (ask && goal === null && status === 'idle' && !wasAsked(date)) goalDialog.value = 'daily';
  },
  { immediate: true },
);

async function onGoalSubmit(value: number, dontAskAgain: boolean): Promise<void> {
  goalDialog.value = null;
  markAsked(app.today.date);
  void settleFocusAfterGoal();
  await attempt(async () => {
    await setTodayGoal(value);
    // The choice becomes tomorrow's suggestion.
    const patch: Partial<Prefs> = {};
    if (value !== app.prefs.defaultGoal) patch.defaultGoal = value;
    if (dontAskAgain) patch.askDailyGoal = false;
    if (Object.keys(patch).length > 0) await savePrefs(patch);
  });
}

function onGoalDismiss(dontAskAgain: boolean): void {
  const mode = goalDialog.value;
  goalDialog.value = null;
  void settleFocusAfterGoal();
  if (mode !== 'daily') return;
  markAsked(app.today.date);
  if (dontAskAgain) void attempt(() => savePrefs({ askDailyGoal: false }));
}

function onGoalRemove(): void {
  goalDialog.value = null;
  void settleFocusAfterGoal();
  // Removing the goal is an answer too: do not ask again today.
  markAsked(app.today.date);
  void attempt(() => setTodayGoal(null));
}

// --- A newer version (desktop app) ---------------------------------------------

/** The quiet banner above the timer; nothing where the app does not look for updates. */
const showUpdate = computed(() => updates.bannerVisible());

/** "Più tardi" or "Salta" took the banner away with the keyboard in it: on to Start. */
async function onUpdateDismissed(): Promise<void> {
  await nextTick();
  if (focusIsLost()) controls.value?.focusPrimary();
}

// --- Lifecycle --------------------------------------------------------------

onMounted(() => {
  void loadSuggestions();
});

onBeforeUnmount(() => {
  stopEvents();
  clearTimeout(doneTimer);
});
</script>

<template>
  <main ref="pageEl" class="page page-narrow timer-page" :class="{ 'has-proposal': banner !== null }">
    <h1 class="sr-only">{{ t.timer.title }}</h1>

    <UpdateNotice v-if="showUpdate" banner @dismissed="onUpdateDismissed" />

    <div class="card timer-card">
      <PhaseTabs :key="tabsKey" :phase="app.timer.phase" :disabled="locked" @select="onSelectPhase" />

      <!-- Character and countdown: one above the other, side by side where the window is short.
           What the page has to say (the greeting, or the proposal after a phase) sits with them. -->
      <div class="stage">
        <div class="character" data-test="timer-character">
          <CharacterView :config="app.prefs.character" :state="characterState" :size="CHARACTER_SIZE" interactive />
        </div>

        <!-- Always in the page (it is a live region); it takes room only while it says something. -->
        <p class="hint" :class="{ 'is-empty': hint === '' }" role="status" data-test="timer-hint">{{ hint }}</p>

        <SessionDoneBanner
          v-if="banner"
          class="proposal"
          :completed="banner.completed"
          :next-minutes="nextMinutes"
          @dismiss="dismissBanner"
        />

        <TimerDial
          class="dial-slot"
          :remaining-ms="app.remainingMs"
          :progress="progress"
          :phase="app.timer.phase"
          :status="app.timer.status"
        />
      </div>

      <CycleDots :done="app.timer.cycle_index" :total="app.settings.cycles_before_long" />

      <!-- Today's goal sits with the cycle, above the buttons: the buttons are the last thing in
           the card, so they are the last thing to leave the window when it is short. -->
      <GoalProgress compact :pomodoros="app.today.pomodoros" :goal="app.today.goal" @edit="goalDialog = 'edit'" />

      <TaskInput
        :task="app.timer.task"
        :locked="app.timer.phase === 'focus' && locked"
        :for-next="app.timer.phase !== 'focus'"
        :suggestions="suggestions"
        @save="onSaveTask"
        @committed="onTaskCommitted"
      />

      <TimerControls
        ref="controls"
        :status="app.timer.status"
        :phase="app.timer.phase"
        :mini="miniAvailable"
        @start="attempt(start)"
        @pause="attempt(pause)"
        @resume="attempt(resume)"
        @reset="onReset"
        @skip="onSkip"
        @mini="onMini"
      />
    </div>

    <GoalPrompt
      :open="goalDialog !== null"
      :mode="goalDialog ?? 'daily'"
      :initial="goalInitial"
      :has-goal="app.today.goal !== null"
      @submit="onGoalSubmit"
      @dismiss="onGoalDismiss"
      @remove="onGoalRemove"
    />

    <ConfirmDialog
      :open="confirmReset"
      :title="t.timer.reset.title"
      :message="t.timer.reset.message"
      :confirm-label="t.timer.reset.confirm"
      :cancel-label="t.timer.reset.cancel"
      danger
      @confirm="onResetConfirmed"
      @cancel="confirmReset = false"
    />

    <ConfirmDialog
      :open="confirmSkip"
      :title="t.timer.skipFocus.title"
      :message="t.timer.skipFocus.message"
      :confirm-label="t.timer.skipFocus.confirm"
      :cancel-label="t.timer.skipFocus.cancel"
      danger
      data-test="skip-confirm"
      @confirm="onSkipConfirmed"
      @cancel="confirmSkip = false"
    />
  </main>
</template>

<style scoped>
/* The whole card is meant to be in view, with Start as its last large thing: character and
   countdown take the height that everything else leaves free.

   --avail  the height the page really has: the window, less the tab bar at the bottom of a phone
            (--nav-h is 0 where the navigation is a side rail) and the safe areas;
   --chrome what the card holds besides character and countdown (tabs, greeting, cycle, goal,
            task, buttons, paddings), in rem so that it follows the text size;
   --stage  what is left for the two of them.

   Where that is too little even for their smallest sizes (a very small phone, very large text)
   the page simply scrolls, and the tab bar never covers the last button (see .shell-main). */
.timer-page {
  margin-block: auto;
  padding-block: var(--sp-3);
  --avail: calc(100vh - var(--nav-h) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  --avail: calc(100dvh - var(--nav-h) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  --gap: var(--sp-2);
  --chrome: 27.5rem;
  --stage: calc(var(--avail) - var(--chrome));
  /* One above the other: the character takes two fifths of the room, the countdown the rest. */
  --character: clamp(5.5rem, calc(var(--stage) * 0.38), 12.5rem);
  --dial: clamp(9rem, calc(var(--stage) * 0.62 - var(--gap)), 20rem);
}

/* A grid, so every block takes the full width of the card and centres its own content. */
.timer-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--gap);
  padding-block: var(--sp-4);
}

.stage {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  justify-items: center;
  gap: var(--gap);
  min-width: 0;
}

.character {
  width: var(--character);
  max-width: 100%;
  min-width: 0;
  line-height: 0;
}
/* The view is as large as its box here, whatever size it was given in pixels. */
.character :deep(.character-view) { width: 100% !important; }

/* The dial takes its size from here (TimerDial reads --dial-max). */
.dial-slot {
  --dial-max: var(--dial);
  width: 100%;
}

.hint {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  line-height: 1.35;
  text-align: center;
  text-wrap: balance;
}
/* With nothing to say it leaves the layout (no row, no gap) but stays in the page, so what it
   says next is announced. */
.hint.is-empty {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.proposal { justify-self: stretch; }

/* A window that is not tall (most phones in a browser, a laptop, the desktop window at its
   first size): character and countdown share a row, the countdown the larger of the two, and
   what the page says goes under them. */
@media (max-height: 49.9375rem) {
  .timer-page {
    padding-block: var(--sp-2);
    --gap: 0.375rem;
    --chrome: 25.75rem;
    --dial: clamp(8.5rem, var(--stage), 15rem);
  }
  .timer-card { padding-block: var(--sp-3); }
  .stage {
    grid-template-columns: minmax(0, 3fr) minmax(0, 4fr);
    align-items: center;
    justify-items: stretch;
    column-gap: var(--sp-3);
    width: min(100%, calc(var(--dial) * 1.75 + var(--sp-3)));
    margin-inline: auto;
  }
  .character {
    width: 100%;
    justify-self: end;
  }
  .dial-slot { order: 1; }
  .hint,
  .proposal {
    order: 2;
    grid-column: 1 / -1;
  }
}

/* A very short window (a small phone, 568 px and under): the greeting under the character gives
   way (it stays in the page for screen readers, and the proposal after a phase still shows), and
   the paddings tighten, so that time, Start, Reset and Skip are all in view without scrolling. */
@media (max-height: 36rem) {
  .timer-page {
    padding-block: var(--sp-1);
    --gap: 0.25rem;
    --chrome: 22rem;
  }
  .timer-card { padding-block: var(--sp-2); }
  /* The proposal takes a row of its own: the countdown gives it the room, down to a smaller dial. */
  .timer-page.has-proposal {
    --chrome: 25.5rem;
    --dial: clamp(7rem, var(--stage), 15rem);
  }
  .hint:not(.is-empty) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}
</style>
