<!-- The Timer page: phase, character, countdown, cycle, task, controls and today's goal. -->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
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
import { t } from '@/i18n';
import { miniSupported, openMini } from '@/mini';
import {
  app, call, onEvent, pause, progress, reset, resume, savePrefs, selectPhase, setTask, setTodayGoal, skip, start,
} from '@/stores/app';
import { toast } from '@/toast';
import type { CharacterState, Phase, Prefs } from '@/types';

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

const characterState = computed<CharacterState>(() => {
  if (justDone.value) return 'done';
  if (app.timer.status !== 'running') return 'idle';
  return app.timer.phase === 'focus' ? 'focus' : 'break';
});

/** About 200 px, a little smaller on short screens so the Start button stays in view. */
const characterSize = ref(200);
function measure(): void {
  const height = window.innerHeight;
  characterSize.value = height >= 900 ? 200 : height >= 780 ? 168 : 136;
}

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
  clearTimeout(doneTimer);
  doneTimer = setTimeout(() => {
    justDone.value = false;
  }, DONE_MS);
  // When the next phase started on its own the shell shows a toast instead.
  banner.value = event.auto_started ? null : { completed: event.phase, next: event.next_phase };
});

// The proposal is over as soon as the timer moves on, however that happened.
watch(() => [app.timer.status, app.timer.phase] as const, ([status, phase]) => {
  if (banner.value && (status !== 'idle' || phase !== banner.value.next)) banner.value = null;
});

function onBannerStart(): void {
  banner.value = null;
  void attempt(start);
}

function onBannerSkip(): void {
  banner.value = null;
  void attempt(skip);
}

// --- Hint under the character -------------------------------------------------

const hint = computed(() => {
  if (app.timer.status === 'paused') return t.timer.pausedHint;
  if (app.timer.status === 'idle' && app.today.pomodoros === 0 && banner.value === null) return t.timer.emptyState;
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

// --- Daily goal ---------------------------------------------------------------

const goalDialog = ref<'daily' | 'edit' | null>(null);
/** Dates answered in this session, in case localStorage is not available. */
const askedDates = new Set<string>();

function wasAsked(date: string): boolean {
  if (askedDates.has(date)) return true;
  try {
    return window.localStorage.getItem(GOAL_ASKED_PREFIX + date) !== null;
  } catch {
    return false;
  }
}

function markAsked(date: string): void {
  if (date === '') return;
  askedDates.add(date);
  try {
    const storage = window.localStorage;
    // Only today's mark is useful: drop the older ones.
    for (let i = storage.length - 1; i >= 0; i -= 1) {
      const key = storage.key(i);
      if (key !== null && key.startsWith(GOAL_ASKED_PREFIX)) storage.removeItem(key);
    }
    storage.setItem(GOAL_ASKED_PREFIX + date, '1');
  } catch {
    // Private mode or storage disabled: the in-memory set still covers this visit.
  }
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
  if (mode !== 'daily') return;
  markAsked(app.today.date);
  if (dontAskAgain) void attempt(() => savePrefs({ askDailyGoal: false }));
}

function onGoalRemove(): void {
  goalDialog.value = null;
  // Removing the goal is an answer too: do not ask again today.
  markAsked(app.today.date);
  void attempt(() => setTodayGoal(null));
}

// --- Lifecycle --------------------------------------------------------------

onMounted(() => {
  measure();
  window.addEventListener('resize', measure);
  void loadSuggestions();
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', measure);
  stopEvents();
  clearTimeout(doneTimer);
});
</script>

<template>
  <main class="page page-narrow timer-page">
    <h1 class="sr-only">{{ t.timer.title }}</h1>

    <div class="card timer-card">
      <PhaseTabs :key="tabsKey" :phase="app.timer.phase" :disabled="locked" @select="onSelectPhase" />

      <div class="character" data-test="timer-character">
        <CharacterView :config="app.prefs.character" :state="characterState" :size="characterSize" interactive />
      </div>

      <p class="hint" role="status" data-test="timer-hint">{{ hint }}</p>

      <TimerDial
        :remaining-ms="app.remainingMs"
        :progress="progress"
        :phase="app.timer.phase"
        :status="app.timer.status"
      />

      <CycleDots :done="app.timer.cycle_index" :total="app.settings.cycles_before_long" />

      <SessionDoneBanner
        v-if="banner"
        :completed="banner.completed"
        :next-minutes="nextMinutes"
        @start="onBannerStart"
        @skip="onBannerSkip"
        @dismiss="banner = null"
      />

      <TaskInput
        :task="app.timer.task"
        :locked="app.timer.phase === 'focus' && locked"
        :suggestions="suggestions"
        @save="onSaveTask"
      />

      <TimerControls
        :status="app.timer.status"
        :phase="app.timer.phase"
        :mini="miniAvailable"
        @start="attempt(start)"
        @pause="attempt(pause)"
        @resume="attempt(resume)"
        @reset="onReset"
        @skip="attempt(skip)"
        @mini="onMini"
      />

      <GoalProgress :pomodoros="app.today.pomodoros" :goal="app.today.goal" @edit="goalDialog = 'edit'" />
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
  </main>
</template>

<style scoped>
/* Centred in the column when the window is taller than the card. */
.timer-page { margin-block: auto; }

/* A grid, so every block takes the full width of the card and centres its own content. */
.timer-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--sp-2);
}
@media (min-width: 30em) and (min-height: 50em) {
  .timer-card { gap: var(--sp-3); }
}

.character {
  display: grid;
  place-items: center;
  min-width: 0;
  line-height: 0;
}

/* Always present (it is a live region) and tall enough for two lines, so the dial below does
   not jump when the message comes and goes. */
.hint {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 2.7em;
  margin: 0;
  color: var(--text-muted);
  font-size: var(--fs-sm);
  line-height: 1.35;
  text-align: center;
  text-wrap: balance;
}
</style>
