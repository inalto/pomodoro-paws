<!-- A 0..1 volume as a native range input (0–100 %). -->
<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/i18n';

const props = withDefaults(defineProps<{
  /** 0..1 */
  modelValue: number;
  label: string;
  disabled?: boolean;
}>(), { disabled: false });

const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

const percent = computed(() => Math.round(Math.min(1, Math.max(0, props.modelValue)) * 100));
const valueText = computed(() => t.settings.sound.volumeValue(percent.value));

function onInput(event: Event) {
  const value = Number((event.target as HTMLInputElement).value);
  if (Number.isFinite(value)) emit('update:modelValue', Math.min(100, Math.max(0, value)) / 100);
}
</script>

<template>
  <div class="volume" :style="{ '--fill': `${percent}%` }">
    <input
      class="range"
      type="range"
      min="0"
      max="100"
      step="5"
      :value="percent"
      :disabled="disabled"
      :aria-label="label"
      :aria-valuetext="valueText"
      @input="onInput"
    />
    <output class="readout" aria-hidden="true">{{ valueText }}</output>
  </div>
</template>

<style scoped>
.volume {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  min-width: 0;
  max-width: 100%;
  min-height: var(--tap);
}
.range {
  -webkit-appearance: none;
  appearance: none;
  /* Shrinks before it would stick out of a narrow card (large text on a small phone). */
  flex: 0 1 auto;
  min-width: 2.5rem;
  width: min(11rem, 42vw);
  height: var(--tap);
  margin: 0;
  background: transparent;
  cursor: pointer;
}
.range::-webkit-slider-runnable-track {
  height: 8px;
  border-radius: var(--radius-pill);
  background: linear-gradient(to right, var(--accent) var(--fill), var(--border) var(--fill));
}
.range::-moz-range-track {
  height: 8px;
  border-radius: var(--radius-pill);
  background: var(--border);
}
.range::-moz-range-progress {
  height: 8px;
  border-radius: var(--radius-pill);
  background: var(--accent);
}
.range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 24px;
  height: 24px;
  margin-top: -8px;
  border: 2px solid var(--accent);
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}
.range::-moz-range-thumb {
  width: 20px;
  height: 20px;
  border: 2px solid var(--accent);
  border-radius: 50%;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}
.range:focus-visible {
  outline: none;
  border-radius: var(--radius-pill);
  box-shadow: var(--focus-ring);
}
.range:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.readout {
  min-width: 3.5rem;
  font-size: var(--fs-sm);
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}
</style>
