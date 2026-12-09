<!-- The built-in presets as radio cards. Nothing is selected (and "Personalizzato" is shown) for other values. -->
<script setup lang="ts">
import { computed, useId } from 'vue';
import { PRESETS, type Preset } from '@/config';
import { t } from '@/i18n';

const props = defineProps<{
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
}>();

const emit = defineEmits<{ select: [preset: Preset] }>();

const name = useId();
const customId = `${name}-custom`;

const activeId = computed(
  () =>
    PRESETS.find(
      (p) =>
        p.focus_min === props.focusMin &&
        p.short_break_min === props.shortBreakMin &&
        p.long_break_min === props.longBreakMin,
    )?.id ?? null,
);
</script>

<template>
  <fieldset class="presets" :aria-describedby="activeId === null ? customId : undefined">
    <legend class="legend">{{ t.settings.timer.presets }}</legend>
    <div class="grid">
      <label v-for="preset in PRESETS" :key="preset.id" class="preset">
        <input
          class="vh"
          type="radio"
          :name="name"
          :value="preset.id"
          :checked="activeId === preset.id"
          :aria-label="`${preset.label}: ${t.settings.timer.presetDescription(preset.focus_min, preset.short_break_min, preset.long_break_min)}`"
          @change="emit('select', preset)"
        />
        <span class="card-face" aria-hidden="true">
          <span class="preset-name">{{ preset.label }}</span>
          <span class="preset-values">{{
            t.settings.timer.presetDurations(preset.focus_min, preset.short_break_min, preset.long_break_min)
          }}</span>
        </span>
      </label>
    </div>
    <p v-if="activeId === null" :id="customId" class="custom" data-testid="preset-custom">
      <strong class="custom-chip">{{ t.settings.timer.custom }}</strong>
      <span>{{ t.settings.timer.customHint }}</span>
    </p>
  </fieldset>
</template>

<style scoped>
.presets {
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
}
.legend {
  padding: 0;
  margin-bottom: var(--sp-2);
  font-weight: 600;
  color: var(--text);
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(9.5rem, 100%), 1fr));
  gap: var(--sp-3);
}
.preset {
  position: relative;
  display: block;
  cursor: pointer;
}
.vh {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.card-face {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  min-height: var(--tap);
  padding: var(--sp-3) var(--sp-4);
  border: 2px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  transition: border-color var(--dur-fast) var(--ease), background var(--dur-fast) var(--ease);
}
.preset:hover .card-face {
  border-color: var(--accent);
}
.vh:checked + .card-face {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.vh:focus-visible + .card-face {
  box-shadow: var(--focus-ring);
}
.preset-name {
  font-weight: 600;
  color: var(--text);
}
.preset-values {
  font-size: var(--fs-lg);
  font-variant-numeric: tabular-nums;
  color: var(--text);
}
.custom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  margin: var(--sp-3) 0 0;
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.custom-chip {
  padding: var(--sp-1) var(--sp-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  color: var(--text);
}

/* Windows contrast themes: the selected card is marked with system colours, the focused one with
   an outline (backgrounds are replaced and shadows dropped there). */
@media (forced-colors: active) {
  .card-face { border-color: CanvasText; }
  .vh:checked + .card-face {
    forced-color-adjust: none;
    border-color: Highlight;
    background: Highlight;
    color: HighlightText;
  }
  /* The two lines of the card set their own colour: on the selection they take the system one. */
  .vh:checked + .card-face .preset-name,
  .vh:checked + .card-face .preset-values { color: HighlightText; }
  .vh:focus-visible + .card-face {
    outline: 2px solid CanvasText;
    outline-offset: 2px;
  }
}
</style>
