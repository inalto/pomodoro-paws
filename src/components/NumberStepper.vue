<!-- Whole-number input with large − / + buttons. Emits a clamped value on every change. -->
<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/i18n';

const props = withDefaults(defineProps<{
  modelValue: number;
  min: number;
  max: number;
  step?: number;
  /** Accessible name of the value being edited. */
  label: string;
  /** Id of an element that already labels the field (used instead of `label` for the input). */
  labelledby?: string;
  /** Short unit shown after the field, e.g. "minuti". */
  unit?: string;
}>(), { step: 1, labelledby: undefined, unit: undefined });

const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

const clamp = (n: number) => Math.min(props.max, Math.max(props.min, Math.round(n)));
const canDecrease = computed(() => props.modelValue > props.min);
const canIncrease = computed(() => props.modelValue < props.max);

function commit(value: number) {
  const next = clamp(value);
  if (next !== props.modelValue) emit('update:modelValue', next);
}

function onChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const parsed = Number(input.value);
  const next = input.value.trim() === '' || !Number.isFinite(parsed) ? props.modelValue : clamp(parsed);
  // Show the clamped value even when it equals the current one (no re-render would fix the field).
  input.value = String(next);
  commit(next);
}
</script>

<template>
  <div class="stepper">
    <button
      type="button"
      class="step"
      :aria-label="t.settings.decrease(label)"
      :disabled="!canDecrease"
      @click="commit(modelValue - step)"
    >
      <span aria-hidden="true">−</span>
    </button>
    <input
      class="value"
      type="number"
      inputmode="numeric"
      :min="min"
      :max="max"
      :step="step"
      :value="modelValue"
      :aria-label="labelledby ? undefined : label"
      :aria-labelledby="labelledby"
      @change="onChange"
    />
    <button
      type="button"
      class="step"
      :aria-label="t.settings.increase(label)"
      :disabled="!canIncrease"
      @click="commit(modelValue + step)"
    >
      <span aria-hidden="true">+</span>
    </button>
    <span v-if="unit" class="unit" aria-hidden="true">{{ unit }}</span>
  </div>
</template>

<style scoped>
.stepper {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-1);
  max-width: 100%;
}
.step {
  width: var(--tap);
  height: var(--tap);
  display: inline-grid;
  place-items: center;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  font-size: var(--fs-lg);
  line-height: 1;
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease);
}
.step:hover:not(:disabled) {
  background: var(--accent-soft);
}
.step:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.value {
  width: 4.25rem;
  height: var(--tap);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  text-align: center;
  -moz-appearance: textfield;
  appearance: textfield;
}
.value::-webkit-outer-spin-button,
.value::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.step:focus-visible,
.value:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.unit {
  margin-inline-start: var(--sp-1);
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
</style>
