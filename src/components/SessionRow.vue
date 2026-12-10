<!-- One session in the day timeline. Focus sessions can have their task edited inline and can be deleted. -->
<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue';
import type { Session } from '@/types';
import { t } from '@/i18n';
import { LIMITS } from '@/config';
import { formatDuration, formatTime } from '@/format';

const props = defineProps<{ session: Session }>();

const emit = defineEmits<{
  'update-task': [task: string];
  delete: [];
}>();

const inputId = useId();
const editing = ref(false);
const draft = ref('');
const input = ref<HTMLInputElement | null>(null);
const editButton = ref<HTMLButtonElement | null>(null);

const isFocus = computed(() => props.session.phase === 'focus');
const start = computed(() => formatTime(props.session.started_at_ms));
const end = computed(() => formatTime(props.session.ended_at_ms));
const task = computed(() => props.session.task.trim());

async function startEdit(): Promise<void> {
  draft.value = props.session.task;
  editing.value = true;
  await nextTick();
  input.value?.focus();
  input.value?.select();
}

async function stopEdit(): Promise<void> {
  editing.value = false;
  await nextTick();
  editButton.value?.focus();
}

function save(): void {
  const next = draft.value.trim().slice(0, LIMITS.maxTaskChars);
  if (next !== task.value) emit('update-task', next);
  void stopEdit();
}
</script>

<template>
  <li class="session" :data-phase="session.phase">
    <span class="head">
      <span class="time">
        <span aria-hidden="true">{{ t.history.timeRange(start, end) }}</span>
        <span class="sr-only">{{ t.history.timeRangeLabel(start, end) }}</span>
      </span>
      <span class="chip phase">{{ t.common.phase[session.phase] }}</span>
    </span>

    <form v-if="editing" class="edit" @submit.prevent="save" @keydown.esc.stop.prevent="stopEdit">
      <label class="sr-only" :for="inputId">{{ t.history.taskFieldLabel }}</label>
      <input
        :id="inputId"
        ref="input"
        v-model="draft"
        class="input"
        type="text"
        autocomplete="off"
        :maxlength="LIMITS.maxTaskChars"
        :placeholder="t.history.taskPlaceholder"
      />
      <button type="submit" class="btn btn-primary">{{ t.common.save }}</button>
      <button type="button" class="btn btn-ghost" @click="stopEdit">{{ t.common.cancel }}</button>
    </form>

    <template v-else>
      <span v-if="isFocus" class="task" :class="{ none: !task }">{{ task || t.common.noTask }}</span>
      <span v-else class="task" aria-hidden="true" />
      <span class="meta">
        <span class="duration">{{ formatDuration(session.actual_ms) }}</span>
        <span class="status" :class="{ interrupted: !session.completed }">
          {{ session.completed ? t.history.completed : t.history.interrupted }}
        </span>
      </span>
      <span v-if="isFocus" class="actions">
        <button
          ref="editButton"
          type="button"
          class="btn btn-icon btn-ghost"
          :aria-label="t.history.editTask(start)"
          :title="t.history.editTask(start)"
          @click="startEdit"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path
              d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3zM14 8l3 3"
              fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
            />
          </svg>
        </button>
        <button
          type="button"
          class="btn btn-icon btn-ghost delete"
          data-test="session-delete"
          :aria-label="t.history.deleteSession(start)"
          :title="t.history.deleteSession(start)"
          @click="emit('delete')"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path
              d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5"
              fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
            />
          </svg>
        </button>
      </span>
    </template>
  </li>
</template>

<style scoped>
.session {
  display: grid;
  /* A phone: time and phase share the first row, and the phase goes under the time when the two
     do not fit (large text); the two buttons sit beside the task and the figures under it, where
     the text can wrap to make room (on the first row they pushed a 320px page sideways). */
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    'head head'
    'task actions'
    'meta actions';
  align-items: center;
  gap: var(--sp-1) var(--sp-3);
  padding: var(--sp-3) 0;
  border-top: 1px solid var(--border);
  --phase-accent: var(--focus-accent);
  --phase-soft: var(--focus-soft);
}
.session:first-child { border-top: 0; }
.session[data-phase='short_break'] { --phase-accent: var(--short-accent); --phase-soft: var(--short-soft); }
.session[data-phase='long_break'] { --phase-accent: var(--long-accent); --phase-soft: var(--long-soft); }

.head {
  grid-area: head;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-1) var(--sp-3);
  min-width: 0;
}
.time {
  grid-area: time;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  white-space: nowrap;
}
.phase {
  grid-area: phase;
  justify-self: start;
  max-width: 100%;
  background: var(--phase-soft);
  color: var(--phase-accent);
  border-color: transparent;
}
.task {
  grid-area: task;
  overflow-wrap: anywhere;
  min-width: 0;
}
.task.none {
  color: var(--text-muted);
  font-style: italic;
}
.meta {
  grid-area: meta;
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
  font-size: var(--fs-sm);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}
.status::before { content: '· '; }
.status.interrupted { font-style: italic; }
.actions {
  grid-area: actions;
  display: flex;
  gap: var(--sp-1);
}
.actions .btn {
  min-width: var(--tap);
  min-height: var(--tap);
}
.actions .btn:focus-visible { box-shadow: var(--focus-ring); outline: none; }
/* Muted at rest so the list does not read as a column of red; the warning colour on hover and focus. */
.delete { color: var(--text-muted); }
.delete:hover,
.delete:focus-visible { color: var(--danger); }

.edit {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
  align-items: center;
}
.edit .input {
  flex: 1 1 12rem;
  min-width: 0;
  min-height: var(--tap);
}
.edit .btn { min-height: var(--tap); }

@media (min-width: 640px) {
  .session {
    grid-template-columns: 7.5rem auto minmax(0, 1fr) auto auto;
    grid-template-areas: 'time phase task meta actions';
    gap: var(--sp-3);
  }
  /* Time and phase are columns of the row again. */
  .head { display: contents; }
  .meta { justify-content: flex-end; }
}
</style>
