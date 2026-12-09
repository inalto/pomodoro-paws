<!-- Grid of every character, grouped Animali / Piante. One radio group across both. -->
<script setup lang="ts">
import { computed, useId } from 'vue';
import CharacterView from '@/components/CharacterView.vue';
import PacedSlot from '@/components/PacedSlot.vue';
import { t } from '@/i18n';
import type { CharacterConfig, CharacterManifest } from '@/types';

const props = defineProps<{
  characters: CharacterManifest[];
  /** Id of the active character. */
  modelValue: string;
  /** How each character currently looks (active, remembered or default). */
  configFor: (id: string) => CharacterConfig;
}>();

const emit = defineEmits<{ 'update:modelValue': [id: string] }>();

const name = useId();

const groups = computed(() =>
  [
    { kind: 'animal', label: t.customize.character.animals },
    { kind: 'plant', label: t.customize.character.plants },
  ]
    .map((g) => ({ ...g, items: props.characters.filter((c) => c.kind === g.kind) }))
    .filter((g) => g.items.length > 0),
);
</script>

<template>
  <div class="picker" role="radiogroup" :aria-label="t.customize.character.title">
    <section v-for="group in groups" :key="group.kind" class="group" :data-kind="group.kind">
      <h3 class="group-title">{{ group.label }}</h3>
      <div class="grid">
        <label v-for="character in group.items" :key="character.id" class="option">
          <input
            class="vh"
            type="radio"
            :name="name"
            :value="character.id"
            :checked="modelValue === character.id"
            @change="emit('update:modelValue', character.id)"
          />
          <span class="face">
            <span class="thumb" aria-hidden="true">
              <!-- The names and the choice are there at once; the pictures come a few per frame. -->
              <PacedSlot :first="character.id === modelValue">
                <CharacterView :config="configFor(character.id)" state="idle" :size="64" :interactive="false" still />
              </PacedSlot>
            </span>
            <span class="name">{{ character.name }}</span>
          </span>
        </label>
      </div>
    </section>
  </div>
</template>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.group-title {
  margin: 0 0 var(--sp-2);
  font-size: var(--fs-sm);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-muted);
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(5.5rem, 100%), 1fr));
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
  align-items: center;
  gap: var(--sp-1);
  padding: var(--sp-2);
  border: 2px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text);
  font-size: var(--fs-sm);
  text-align: center;
  transition: border-color var(--dur-fast) var(--ease), background var(--dur-fast) var(--ease);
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
.thumb {
  display: block;
  width: 64px;
  height: 64px;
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
