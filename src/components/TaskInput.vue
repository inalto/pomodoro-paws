<!-- "Cosa farai in questa sessione?": optional, at most 120 characters, with the recent tasks as
     suggestions. While a focus session is under way (`locked`) the task is shown as plain text
     with a button to edit it. The text is always rendered as text, never as markup. -->
<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { LIMITS } from '@/config';
import { t } from '@/i18n';

const props = withDefaults(defineProps<{
  /** The task stored by the core. */
  task: string;
  /** Show the task as text with an edit button (a focus session is running or paused). */
  locked?: boolean;
  /** Recent tasks, most recent first. */
  suggestions?: string[];
  /** The field is shown during a break: the task is for the focus that comes next. */
  forNext?: boolean;
}>(), { locked: false, suggestions: () => [], forNext: false });

const emit = defineEmits<{
  save: [task: string];
  /** Enter was pressed with a keyboard in an unlocked field: the parent decides where the focus goes next. */
  committed: [];
}>();

/** A phone or tablet: Enter there means "close the on-screen keyboard". */
function isTouch(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

const uid = useId();
const inputId = `${uid}-input`;
const listId = `${uid}-list`;

const input = ref<HTMLInputElement | null>(null);
const editButton = ref<HTMLButtonElement | null>(null);
const draft = ref(props.task);
const editing = ref(false);
const focused = ref(false);
/** The last value handed to the parent, so `change` followed by `blur` saves once. */
let lastSaved = props.task;

const showText = computed(() => props.locked && !editing.value);
const options = computed(() => props.suggestions.filter((s) => s !== draft.value));

watch(() => props.task, (task) => {
  lastSaved = task;
  if (!focused.value) draft.value = task;
});

function commit(): void {
  const value = draft.value.trim().slice(0, LIMITS.maxTaskChars);
  draft.value = value;
  if (value === lastSaved) return;
  lastSaved = value;
  emit('save', value);
}

function onBlur(): void {
  focused.value = false;
  commit();
  editing.value = false;
}

async function onEnter(): Promise<void> {
  commit();
  if (!props.locked) {
    // Touch: closing the on-screen keyboard is the point. With a real keyboard a blur would drop
    // the focus on the page: the parent moves it on instead (to Start).
    if (isTouch()) input.value?.blur();
    else emit('committed');
    return;
  }
  // Back to the text view: keep the keyboard where the user was.
  editing.value = false;
  await nextTick();
  editButton.value?.focus();
}

async function onEscape(): Promise<void> {
  if (!props.locked) return;
  draft.value = props.task;
  editing.value = false;
  await nextTick();
  editButton.value?.focus();
}

async function startEditing(): Promise<void> {
  draft.value = props.task;
  editing.value = true;
  await nextTick();
  input.value?.focus();
  input.value?.select();
}
</script>

<template>
  <div class="task">
    <div v-if="showText" class="view" data-test="task-view">
      <p class="text" :class="{ 'is-empty': task === '' }">
        <span class="sr-only">{{ t.timer.task.current }}: </span>
        <span data-test="task-text">{{ task === '' ? t.timer.task.none : task }}</span>
      </p>
      <button
        ref="editButton"
        type="button"
        class="btn btn-icon btn-ghost"
        data-test="task-edit"
        :aria-label="task === '' ? t.timer.task.add : t.timer.task.edit"
        :title="task === '' ? t.timer.task.add : t.timer.task.edit"
        @click="startEditing"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            d="M4.5 19.5l1-4L16 5a2.1 2.1 0 0 1 3 3L8.5 18.5zM14 7l3 3"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>

    <div v-else class="field">
      <label class="label" :for="inputId">
        {{ forNext ? t.timer.task.labelNext : t.timer.task.label }}
        <span class="optional">({{ t.timer.task.optional }})</span>
      </label>
      <input
        :id="inputId"
        ref="input"
        v-model="draft"
        class="input"
        type="text"
        autocomplete="off"
        autocapitalize="sentences"
        enterkeyhint="done"
        data-test="task-input"
        :maxlength="LIMITS.maxTaskChars"
        :placeholder="t.timer.task.placeholder"
        :list="options.length > 0 ? listId : undefined"
        @focus="focused = true"
        @change="commit"
        @blur="onBlur"
        @keydown.enter.prevent="onEnter"
        @keydown.esc="onEscape"
      />
      <datalist :id="listId">
        <option v-for="option in options" :key="option" :value="option" />
      </datalist>
    </div>
  </div>
</template>

<style scoped>
.task { min-width: 0; }

.view {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--sp-1);
  min-height: var(--tap);
}
.text {
  min-width: 0;
  margin: 0;
  padding-inline-start: var(--tap);
  font-weight: 700;
  line-height: 1.35;
  text-align: center;
  overflow-wrap: anywhere;
}
.text.is-empty {
  color: var(--text-muted);
  font-weight: 500;
}

.optional {
  color: var(--text-muted);
  font-weight: 500;
}
</style>
