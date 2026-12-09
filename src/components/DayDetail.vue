<!-- Everything about one day: goal vs done, focus time, time per task, and the sessions timeline. -->
<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import type { DayDetail, Session } from '@/types';
import { t } from '@/i18n';
import { LIMITS } from '@/config';
import { formatDateLong, formatDuration, formatTime } from '@/format';
import { call, setTodayGoal } from '@/stores/app';
import { toast } from '@/toast';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import SessionRow from '@/components/SessionRow.vue';
import TaskBreakdown from '@/components/TaskBreakdown.vue';

const props = withDefaults(defineProps<{
  day: DayDetail;
  /** Today's goal can be changed here. */
  isToday?: boolean;
  /** What an empty today says: it names the companion on the timer, which the owner knows. */
  emptyToday?: string;
}>(), { isToday: false, emptyToday: t.history.emptyToday });

/** Fired after a session or the goal changed, so the owner can reload. */
const emit = defineEmits<{ changed: [] }>();

const headingId = useId();
const goalId = useId();
const goalHintId = useId();

const sessions = computed(() => props.day.sessions.filter((s) => !s.deleted));
const goalReached = computed(() => props.day.goal !== null && props.day.pomodoros >= props.day.goal);

// --- goal (today only) ---
const goalDraft = ref('');
watch(() => props.day.goal, (goal) => { goalDraft.value = goal === null ? '' : String(goal); }, { immediate: true });

async function saveGoal(): Promise<void> {
  const raw = String(goalDraft.value ?? '').trim();
  const parsed = Math.round(Number(raw));
  const target = raw === '' || !Number.isFinite(parsed) || parsed < 1 ? null : Math.min(parsed, LIMITS.maxGoal);
  try {
    await setTodayGoal(target);
    goalDraft.value = target === null ? '' : String(target);
    toast(t.history.goalSaved, 'success');
    emit('changed');
  } catch {
    toast(t.history.goalError, 'error');
  }
}

// --- sessions ---
async function updateTask(session: Session, task: string): Promise<void> {
  try {
    await call({ type: 'update_session_task', id: session.id, task }, 'session');
    toast(t.history.taskSaved, 'success');
    emit('changed');
  } catch {
    toast(t.history.taskError, 'error');
  }
}

const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);

const deleteButtons = () => Array.from(root.value?.querySelectorAll<HTMLElement>('[data-test="session-delete"]') ?? []);

/** Position, among the delete buttons, of the one whose session is being deleted. */
let refocusAt: number | null = null;

// The deleted row takes the keyboard focus away with it (the dialog had given it back to that
// row's button). Once the list is drawn again the focus goes to the row that took its place,
// or the one before, or the heading of the day when the list is empty: never to nowhere.
watch(
  () => sessions.value.map((s) => s.id).join(' '),
  async () => {
    if (refocusAt === null) return;
    const index = refocusAt;
    refocusAt = null;
    await nextTick();
    const active = document.activeElement;
    if (active !== null && active !== document.body && active.isConnected) return;
    const buttons = deleteButtons();
    (buttons[index] ?? buttons[buttons.length - 1] ?? heading.value)?.focus();
  },
  { flush: 'post' },
);

const pendingDelete = ref<Session | null>(null);
const deleteMessage = computed(() =>
  pendingDelete.value ? t.history.deleteMessage(formatTime(pendingDelete.value.started_at_ms)) : '',
);

async function confirmDelete(): Promise<void> {
  const session = pendingDelete.value;
  pendingDelete.value = null;
  if (!session) return;
  const focusRows = sessions.value.filter((s) => s.phase === 'focus');
  const index = focusRows.findIndex((s) => s.id === session.id);
  try {
    await call({ type: 'delete_session', id: session.id }, 'ok');
    refocusAt = index < 0 ? 0 : index;
    toast(t.history.deleted, 'success');
    emit('changed');
  } catch {
    refocusAt = null;
    toast(t.history.deleteError, 'error');
  }
}
</script>

<template>
  <section ref="root" class="day stack" :aria-labelledby="headingId">
    <h2 :id="headingId" ref="heading" class="section-title date" tabindex="-1">{{ formatDateLong(day.date) }}</h2>

    <dl class="summary">
      <div class="figure">
        <dt>{{ t.history.pomodorosLabel }}</dt>
        <dd class="number">{{ day.pomodoros }}</dd>
      </div>
      <div class="figure">
        <dt>{{ t.history.goalLabel }}</dt>
        <dd v-if="day.goal !== null" class="number">{{ t.history.goalDone(day.pomodoros, day.goal) }}</dd>
        <dd v-else class="number none">{{ t.history.goalNone }}</dd>
      </div>
      <div class="figure">
        <dt>{{ t.history.focusLabel }}</dt>
        <dd class="number">{{ formatDuration(day.focus_ms) }}</dd>
      </div>
    </dl>

    <div v-if="day.goal !== null" class="goal-progress">
      <progress
        class="goal-bar"
        :max="day.goal"
        :value="Math.min(day.pomodoros, day.goal)"
        :aria-label="t.history.goalProgressLabel(day.pomodoros, day.goal)"
      />
      <span v-if="goalReached" class="reached">{{ t.history.goalReached }}</span>
    </div>

    <form v-if="isToday" class="goal-form" @submit.prevent="saveGoal">
      <label class="label" :for="goalId">{{ t.history.goalEdit }}</label>
      <div class="goal-row">
        <input
          :id="goalId"
          v-model="goalDraft"
          class="input goal-input"
          type="number"
          inputmode="numeric"
          min="1"
          :max="LIMITS.maxGoal"
          step="1"
          :aria-describedby="goalHintId"
        />
        <button type="submit" class="btn btn-ghost">{{ t.common.save }}</button>
      </div>
      <p :id="goalHintId" class="muted hint">{{ t.history.goalEditHint }}</p>
    </form>

    <p v-if="sessions.length === 0" class="empty muted">
      {{ isToday ? emptyToday : t.history.emptyDay }}
    </p>

    <template v-else>
      <section class="block">
        <h3 class="block-title">{{ t.history.byTaskTitle }}</h3>
        <TaskBreakdown :items="day.by_task" :empty-text="t.history.byTaskEmpty" />
      </section>

      <section class="block">
        <h3 class="block-title">{{ t.history.timelineTitle }}</h3>
        <ol class="timeline">
          <SessionRow
            v-for="session in sessions"
            :key="session.id"
            :session="session"
            @update-task="(task: string) => updateTask(session, task)"
            @delete="pendingDelete = session"
          />
        </ol>
      </section>
    </template>

    <ConfirmDialog
      :open="pendingDelete !== null"
      :title="t.history.deleteTitle"
      :message="deleteMessage"
      :confirm-label="t.common.delete"
      :cancel-label="t.common.cancel"
      danger
      @confirm="confirmDelete"
      @cancel="pendingDelete = null"
    />
  </section>
</template>

<style scoped>
.day { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-4); min-width: 0; }
.date { margin: 0; }
.date:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; border-radius: 4px; }
.date::first-letter { text-transform: uppercase; }

.summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(7.5rem, 100%), 1fr));
  gap: var(--sp-3);
  margin: 0;
}
.figure {
  padding: var(--sp-3);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  min-width: 0;
}
.figure dt {
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.number {
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--text);
}
.number.none {
  font-size: var(--fs-md);
  font-weight: 400;
  color: var(--text-muted);
}

.goal-progress {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-3);
}
.goal-bar {
  flex: 1 1 10rem;
  height: 10px;
  border: 0;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  accent-color: var(--accent);
  overflow: hidden;
  appearance: none;
}
.goal-bar::-webkit-progress-bar { background: var(--surface-2); }
.goal-bar::-webkit-progress-value { background: var(--accent); border-radius: var(--radius-pill); }
.goal-bar::-moz-progress-bar { background: var(--accent); border-radius: var(--radius-pill); }
/* Windows contrast themes: an edge for the track, the system highlight for what is done. */
@media (forced-colors: active) {
  .goal-bar { border: 1px solid CanvasText; background: Canvas; }
  .goal-bar::-webkit-progress-bar { background: Canvas; }
  .goal-bar::-webkit-progress-value { background: Highlight; }
  .goal-bar::-moz-progress-bar { background: Highlight; }
}
.reached {
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--accent);
}

.goal-form { display: grid; gap: var(--sp-2); }
.goal-row { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
.goal-input {
  width: 6rem;
  max-width: 100%;
  min-height: var(--tap);
  font-variant-numeric: tabular-nums;
}
.goal-row .btn { min-height: var(--tap); }
.hint { margin: 0; font-size: var(--fs-sm); }

.empty {
  margin: 0;
  padding: var(--sp-5) var(--sp-3);
  text-align: center;
  border: 1px dashed var(--border);
  border-radius: var(--radius-md);
}

.block { display: grid; gap: var(--sp-3); min-width: 0; }
.block-title {
  margin: 0;
  font-size: var(--fs-md);
  font-weight: 700;
  color: var(--text);
}
.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
}
</style>
