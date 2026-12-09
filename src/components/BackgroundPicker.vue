<!-- Swatch grid of the built-in backgrounds, plus an optional tint override. -->
<script setup lang="ts">
import { computed, useId } from 'vue';
import { BACKGROUNDS, getBackground } from '@/backgrounds';
import { t } from '@/i18n';
import type { BackgroundPrefs } from '@/types';

const props = withDefaults(defineProps<{
  modelValue: BackgroundPrefs;
  /** Render the swatches for the dark theme. */
  dark?: boolean;
}>(), { dark: false });

const emit = defineEmits<{ 'update:modelValue': [value: BackgroundPrefs] }>();

const name = useId();
const tintId = `${name}-tint`;

const active = computed(() => getBackground(props.modelValue.id));
const tint = computed(() => props.modelValue.color ?? active.value.color);

function swatchStyle(id: string): Record<string, string> {
  const bg = getBackground(id);
  // The custom tint follows the user from one background to the next.
  const paint = bg.preview ?? bg.css;
  return paint(props.modelValue.color ?? bg.color, props.dark);
}

function selectBackground(id: string) {
  if (id !== props.modelValue.id) emit('update:modelValue', { id, color: props.modelValue.color });
}

function setTint(color: string | null) {
  if (color !== props.modelValue.color) emit('update:modelValue', { id: props.modelValue.id, color });
}
</script>

<template>
  <div class="backgrounds">
    <fieldset class="group">
      <legend class="legend">{{ t.customize.background.choose }}</legend>
      <div class="grid">
        <label v-for="bg in BACKGROUNDS" :key="bg.id" class="option">
          <input
            class="vh"
            type="radio"
            :name="name"
            :value="bg.id"
            :checked="active.id === bg.id"
            @change="selectBackground(bg.id)"
          />
          <span class="face">
            <span class="swatch" :style="swatchStyle(bg.id)" aria-hidden="true" />
            <span class="name">{{ bg.label }}</span>
          </span>
        </label>
      </div>
    </fieldset>

    <div class="tint">
      <label class="tint-label" :for="tintId">{{ t.customize.background.tint }}</label>
      <input
        :id="tintId"
        class="tint-input"
        type="color"
        :value="tint"
        @change="setTint(($event.target as HTMLInputElement).value.toLowerCase())"
      />
      <button type="button" class="btn btn-ghost" :disabled="modelValue.color === null" @click="setTint(null)">
        {{ t.customize.background.resetTint }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.backgrounds {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.group {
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
  grid-template-columns: repeat(auto-fill, minmax(min(6rem, 100%), 1fr));
  gap: var(--sp-2);
}
.option {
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
.face {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  padding: var(--sp-2);
  border: 2px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text);
  font-size: var(--fs-sm);
  text-align: center;
  transition: border-color var(--dur-fast) var(--ease);
}
.option:hover .face {
  border-color: var(--accent);
}
.vh:checked + .face {
  border-color: var(--accent);
  background: var(--accent-soft);
  font-weight: 600;
}
.vh:focus-visible + .face {
  box-shadow: var(--focus-ring);
}
.swatch {
  display: block;
  height: 3.5rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.tint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-3);
}
.tint-label {
  font-weight: 600;
  color: var(--text);
}
.tint-input {
  width: var(--tap);
  height: var(--tap);
  padding: 2px;
  border: 2px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--surface);
  cursor: pointer;
}
.tint-input:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

/* Windows contrast themes: the thumbnails are the content and keep their colours; the selected
   card is marked with system colours, the focused one with an outline (shadows are dropped). */
@media (forced-colors: active) {
  .swatch {
    forced-color-adjust: none;
    border-color: CanvasText;
  }
  .face { border-color: CanvasText; }
  .vh:checked + .face {
    forced-color-adjust: none;
    border-color: Highlight;
    background: Highlight;
    color: HighlightText;
  }
  .vh:focus-visible + .face,
  .tint-input:focus-visible {
    outline: 2px solid CanvasText;
    outline-offset: 2px;
  }
}
</style>
