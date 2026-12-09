<!-- One colour slot: preset swatches (radio group) plus a native colour input for a free choice. -->
<script setup lang="ts">
import { computed, useId } from 'vue';
import { t } from '@/i18n';
import { colorNames } from '@/lib/colorName';

const props = withDefaults(defineProps<{
  /** Name of what is being coloured, e.g. "Pelo". */
  label: string;
  /** Current colour, #rrggbb. */
  modelValue: string;
  /** Suggested colours, #rrggbb. */
  presets?: string[];
}>(), { presets: () => [] });

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const name = useId();
const current = computed(() => props.modelValue.toLowerCase());
const options = computed(() => [...new Set(props.presets.map((c) => c.toLowerCase()))]);
/** What each swatch is called: a colour in words, never its hex code. */
const names = computed(() => colorNames(options.value));
/** The native input only accepts #rrggbb. */
const pickerValue = computed(() => (/^#[0-9a-f]{6}$/.test(current.value) ? current.value : '#000000'));

function pick(color: string) {
  const next = color.toLowerCase();
  if (next !== current.value) emit('update:modelValue', next);
}
</script>

<template>
  <fieldset class="swatches">
    <legend class="legend">{{ label }}</legend>
    <div class="row-wrap">
      <label v-for="(color, index) in options" :key="color" class="swatch" :title="names[index]">
        <input
          class="vh"
          type="radio"
          :name="name"
          :value="color"
          :checked="current === color"
          :aria-label="t.customize.colors.preset(label, names[index])"
          @change="pick(color)"
        />
        <span class="dot" :style="{ background: color }" aria-hidden="true" />
      </label>
      <label class="free">
        <input
          class="picker"
          type="color"
          :value="pickerValue"
          :aria-label="t.customize.colors.freeLabel(label)"
          @change="pick(($event.target as HTMLInputElement).value)"
        />
        <span class="free-text" aria-hidden="true">{{ t.customize.colors.free }}</span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.swatches {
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
.row-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
}
.swatch {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: var(--tap);
  height: var(--tap);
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
/* The edge is what tells a swatch from the card behind it (a cream swatch on a cream card):
   it uses the strong border, which keeps 3:1 against the surface in both themes. */
.dot {
  width: 34px;
  height: 34px;
  border: 2px solid var(--border-strong);
  border-radius: 50%;
  transition: transform var(--dur-fast) var(--ease);
}
.swatch:hover .dot {
  transform: scale(1.08);
}
.vh:checked + .dot {
  border-color: var(--surface);
  box-shadow: 0 0 0 3px var(--text);
}
.vh:focus-visible + .dot {
  box-shadow: var(--focus-ring);
}
/* Focused and selected at once: both rings show. */
.vh:checked:focus-visible + .dot {
  box-shadow: 0 0 0 3px var(--text), var(--focus-ring);
}
.free {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: var(--tap);
  padding-inline: var(--sp-2);
  font-size: var(--fs-sm);
  color: var(--text-muted);
  cursor: pointer;
}
.picker {
  width: var(--tap);
  height: var(--tap);
  padding: 2px;
  border: 2px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--surface);
  cursor: pointer;
}
.picker:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

/* Windows contrast themes: the swatch keeps its own colour (it is the content), and the marks
   that box-shadow drew (selected, focused) become outlines in system colours. */
@media (forced-colors: active) {
  .dot {
    forced-color-adjust: none;
    border-color: CanvasText;
  }
  .vh:checked + .dot {
    border-color: Canvas;
    outline: 3px solid Highlight;
    outline-offset: 2px;
  }
  .vh:focus-visible + .dot {
    outline: 2px solid CanvasText;
    outline-offset: 4px;
  }
  .vh:checked:focus-visible + .dot {
    outline: 3px solid Highlight;
    outline-offset: 2px;
    box-shadow: 0 0 0 7px CanvasText;
  }
  .picker:focus-visible {
    outline: 2px solid CanvasText;
    outline-offset: 2px;
  }
}
</style>
