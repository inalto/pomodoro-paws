<!-- Personalizza → Sfondo → Trasparenza: how much of the desktop shows through the main window's
     background and the mini window's panel. Only where it can work (src/translucency.ts): the
     desktop app; the app slider only where the main window is transparent (Windows). Applied
     at once, like every other choice of the page; the other window follows through the prefs. -->
<script setup lang="ts">
import { computed, useId } from 'vue';
import { commitPrefs } from '@/commit';
import { t } from '@/i18n';
import { APP_OPACITY, MINI_OPACITY, defaultAppearancePrefs } from '@/prefs';
import { app } from '@/stores/app';
import { translucencySupport, type TranslucencySupport } from '@/translucency';
import type { AppearancePrefs } from '@/types';

const props = defineProps<{
  /** Tests only: what the platform allows (default: detected). */
  support?: TranslucencySupport;
}>();

const c = t.customize.translucency;
const uid = useId();
const STEP = 5;

const support = computed(() => props.support ?? translucencySupport());
const appearance = computed<AppearancePrefs>(() => app.prefs.appearance ?? defaultAppearancePrefs());

const sliders = computed(() => [
  {
    key: 'appOpacity' as const,
    shown: support.value.app,
    label: c.app,
    hint: c.appHint,
    range: APP_OPACITY,
    value: appearance.value.appOpacity,
  },
  {
    key: 'miniOpacity' as const,
    shown: support.value.mini,
    label: c.mini,
    hint: c.miniHint,
    range: MINI_OPACITY,
    value: appearance.value.miniOpacity,
  },
].filter((slider) => slider.shown));

function set(key: keyof AppearancePrefs, event: Event, range: { min: number; max: number }): void {
  const value = Math.round(Number((event.target as HTMLInputElement).value));
  if (!Number.isFinite(value)) return;
  const next = Math.min(range.max, Math.max(range.min, value));
  if (next === appearance.value[key]) return;
  void commitPrefs({ appearance: { ...appearance.value, [key]: next } });
}
</script>

<template>
  <div v-if="sliders.length > 0" class="translucency" data-testid="translucency">
    <h3 :id="`${uid}-title`" class="sub-title">{{ c.title }}</h3>
    <p :id="`${uid}-hint`" class="muted hint">{{ c.hint }}</p>
    <div
      v-for="slider in sliders"
      :key="slider.key"
      class="slider"
      :style="{ '--fill': `${((slider.value - slider.range.min) / (slider.range.max - slider.range.min)) * 100}%` }"
    >
      <div class="slider-head">
        <label class="slider-label" :for="`${uid}-${slider.key}`">{{ slider.label }}</label>
        <output class="readout" :for="`${uid}-${slider.key}`" aria-hidden="true" :data-testid="`${slider.key}-value`">
          {{ c.value(slider.value) }}
        </output>
      </div>
      <input
        :id="`${uid}-${slider.key}`"
        type="range"
        :min="slider.range.min"
        :max="slider.range.max"
        :step="STEP"
        :value="slider.value"
        :aria-valuetext="c.value(slider.value)"
        :aria-describedby="`${uid}-${slider.key}-hint ${uid}-hint`"
        :data-testid="slider.key"
        @input="set(slider.key, $event, slider.range)"
      />
      <p :id="`${uid}-${slider.key}-hint`" class="muted slider-hint">{{ slider.hint }}</p>
    </div>
  </div>
</template>

<style scoped>
.translucency {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  padding-top: var(--sp-4);
  border-top: 1px solid var(--border);
}
.translucency > * {
  margin-block: 0;
}
.sub-title {
  font-size: var(--fs-md);
  font-weight: 700;
}
.hint,
.slider-hint {
  margin: 0;
  font-size: var(--fs-sm);
}
.slider {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  min-width: 0;
}
.slider-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 var(--sp-3);
}
.slider-label {
  font-weight: 600;
  color: var(--text);
}
.readout {
  /* Stays at the right edge, also when a long label pushes it to a line of its own. */
  margin-left: auto;
  font-size: var(--fs-sm);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}
/* The track fills up to the thumb (the shared range style draws an empty track). */
.slider input[type='range']::-webkit-slider-runnable-track {
  background: linear-gradient(to right, var(--accent) var(--fill), var(--surface-2) var(--fill));
}
</style>
