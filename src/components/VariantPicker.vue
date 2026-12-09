<!-- One shape group as radio chips, each with a mini preview of the character wearing that variant. -->
<script setup lang="ts">
import { useId } from 'vue';
import CharacterView from '@/components/CharacterView.vue';
import PacedSlot from '@/components/PacedSlot.vue';
import type { CharacterConfig } from '@/types';

const props = defineProps<{
  /** Group id from the manifest, e.g. "ears". */
  group: string;
  label: string;
  options: { id: string; label: string }[];
  /** Selected variant id. */
  modelValue: string;
  /** Current customization; when given, each option shows a small preview. */
  config?: CharacterConfig;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const name = useId();

function previewConfig(optionId: string): CharacterConfig | null {
  if (!props.config) return null;
  return {
    id: props.config.id,
    colors: { ...props.config.colors },
    variants: { ...props.config.variants, [props.group]: optionId },
  };
}
</script>

<template>
  <fieldset class="variants">
    <legend class="legend">{{ label }}</legend>
    <div class="chips">
      <label v-for="option in options" :key="option.id" class="variant">
        <input
          class="vh"
          type="radio"
          :name="name"
          :value="option.id"
          :checked="modelValue === option.id"
          @change="emit('update:modelValue', option.id)"
        />
        <span class="face">
          <span v-if="config" class="mini" aria-hidden="true">
            <PacedSlot>
              <CharacterView :config="previewConfig(option.id)!" state="idle" :size="48" :interactive="false" still />
            </PacedSlot>
          </span>
          <span class="name">{{ option.label }}</span>
        </span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.variants {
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
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.variant {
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
  align-items: center;
  justify-content: center;
  gap: var(--sp-1);
  min-width: 4.5rem;
  min-height: var(--tap);
  padding: var(--sp-2) var(--sp-3);
  border: 2px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text);
  font-size: var(--fs-sm);
  transition: border-color var(--dur-fast) var(--ease), background var(--dur-fast) var(--ease);
}
.variant:hover .face {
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
.mini {
  display: block;
  width: 48px;
  height: 48px;
  pointer-events: none;
}

/* Windows contrast themes: the selected card is marked with system colours, the focused one with
   an outline (backgrounds are replaced and shadows dropped there). */
@media (forced-colors: active) {
  .face { border-color: CanvasText; }
  .vh:checked + .face {
    forced-color-adjust: none;
    border-color: Highlight;
    background: Highlight;
    color: HighlightText;
  }
  .vh:focus-visible + .face {
    outline: 2px solid CanvasText;
    outline-offset: 2px;
  }
}
</style>
