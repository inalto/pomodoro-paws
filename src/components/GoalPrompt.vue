<!-- "Quanti pomodori vuoi chiudere oggi?": a gentle modal with a stepper.
     `daily` is the once-a-day question (with "Non oggi" and "Non chiedermelo più");
     `edit` is the same stepper opened from the goal strip, where the goal can also be removed.
     The component only reports the answer: the page stores it. -->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { LIMITS } from '@/config';
import { t } from '@/i18n';

const props = withDefaults(defineProps<{
  open: boolean;
  mode?: 'daily' | 'edit';
  /** The number the stepper starts from. */
  initial: number;
  /** A goal is set today (shows "Togli l'obiettivo" in `edit` mode). */
  hasGoal?: boolean;
}>(), { mode: 'daily', hasGoal: false });

const emit = defineEmits<{
  submit: [value: number, dontAskAgain: boolean];
  dismiss: [dontAskAgain: boolean];
  remove: [];
}>();

const MIN = 1;
const MAX = LIMITS.maxGoal;

const dialog = ref<HTMLDialogElement | null>(null);
const submitButton = ref<HTMLButtonElement | null>(null);
const value = ref(clamp(props.initial));
const dontAsk = ref(false);

const uid = useId();
const titleId = `${uid}-title`;
const hintId = `${uid}-hint`;

const daily = computed(() => props.mode === 'daily');

function clamp(n: number): number {
  const rounded = Math.round(Number(n));
  if (!Number.isFinite(rounded)) return clamp(props.initial || MIN);
  return Math.min(MAX, Math.max(MIN, rounded));
}

function step(delta: number): void {
  value.value = clamp(value.value + delta);
}

function onInput(event: Event): void {
  const el = event.target as HTMLInputElement;
  value.value = el.value.trim() === '' ? clamp(props.initial) : clamp(Number(el.value));
  // An out-of-range entry is corrected in the field too, not only in the state.
  el.value = String(value.value);
}

function show(): void {
  const el = dialog.value;
  if (!el || el.open) return;
  value.value = clamp(props.initial);
  dontAsk.value = false;
  el.showModal();
  // Not the number field: on a phone that would pop the keyboard over a one-tap question.
  submitButton.value?.focus();
}

function hide(): void {
  const el = dialog.value;
  if (el?.open) el.close();
}

function onSubmit(): void {
  emit('submit', value.value, daily.value && dontAsk.value);
}

function onDismiss(): void {
  emit('dismiss', daily.value && dontAsk.value);
}

function onClose(): void {
  if (props.open) onDismiss();
}

function onClick(event: MouseEvent): void {
  if (event.target === dialog.value) onDismiss();
}

watch(() => props.open, (open) => {
  if (open) show();
  else hide();
});

onMounted(() => {
  if (props.open) show();
});

onBeforeUnmount(hide);
</script>

<template>
  <dialog
    ref="dialog"
    class="dialog goal-prompt"
    :aria-labelledby="titleId"
    :aria-describedby="daily ? hintId : undefined"
    data-test="goal-prompt"
    @cancel.prevent="onDismiss"
    @close="onClose"
    @click="onClick"
  >
    <form class="dialog-body" novalidate @submit.prevent="onSubmit">
      <h2 :id="titleId" class="dialog-title">{{ daily ? t.timer.goal.promptTitle : t.timer.goal.editTitle }}</h2>
      <p v-if="daily" :id="hintId" class="hint">{{ t.timer.goal.promptHint }}</p>

      <div class="stepper">
        <button
          type="button"
          class="btn btn-icon"
          data-test="goal-decrease"
          :aria-label="t.timer.goal.decrease"
          :title="t.timer.goal.decrease"
          :aria-disabled="value <= MIN"
          @click="step(-1)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6 12h12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
          </svg>
        </button>
        <input
          class="input number tnum"
          type="number"
          inputmode="numeric"
          step="1"
          data-test="goal-input"
          :min="MIN"
          :max="MAX"
          :value="value"
          :aria-label="t.timer.goal.stepper"
          @change="onInput"
        />
        <button
          type="button"
          class="btn btn-icon"
          data-test="goal-increase"
          :aria-label="t.timer.goal.increase"
          :title="t.timer.goal.increase"
          :aria-disabled="value >= MAX"
          @click="step(1)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6 12h12M12 6v12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
          </svg>
        </button>
      </div>

      <label v-if="daily" class="check">
        <input v-model="dontAsk" type="checkbox" data-test="goal-dont-ask" />
        <span>{{ t.timer.goal.dontAsk }}</span>
      </label>

      <div class="dialog-actions">
        <button
          v-if="!daily && hasGoal"
          type="button"
          class="btn btn-ghost remove"
          data-test="goal-remove"
          @click="emit('remove')"
        >
          {{ t.timer.goal.remove }}
        </button>
        <button type="button" class="btn btn-ghost" data-test="goal-dismiss" @click="onDismiss">
          {{ daily ? t.timer.goal.notToday : t.timer.goal.cancel }}
        </button>
        <button ref="submitButton" type="submit" class="btn btn-primary" data-test="goal-submit">
          {{ t.timer.goal.set }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.hint {
  margin: 0;
  color: var(--text-muted);
}

.stepper {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--sp-3);
}
.number {
  width: 5.5rem;
  min-height: 3.25rem;
  font-size: var(--fs-xl);
  font-weight: 800;
  text-align: center;
  appearance: textfield;
  -moz-appearance: textfield;
}
/* The − and + buttons do the stepping: the tiny native spinner is redundant. */
.number::-webkit-outer-spin-button,
.number::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.check {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  min-height: var(--tap);
  cursor: pointer;
}

.remove { color: var(--danger); }
@media (min-width: 26.01em) {
  .remove { margin-inline-end: auto; }
}
</style>
