<!-- Grid of every character, grouped Animali / Piante / Aggiunti. One radio group across all of
     them. An added character also has a small Remove button on its card (a sibling of the radio's
     label, not inside it: a control inside a label would be two controls in one). -->
<script setup lang="ts">
import { computed, useId } from 'vue';
import CharacterView from '@/components/CharacterView.vue';
import { t } from '@/i18n';
import type { CharacterConfig, CharacterManifest } from '@/types';

const props = withDefaults(defineProps<{
  /** The bundled characters. */
  characters: CharacterManifest[];
  /** The characters the user added: their own group, after the bundled ones, each removable. */
  added?: CharacterManifest[];
  /** Id of the active character. */
  modelValue: string;
  /** How each character currently looks (active, remembered or default). */
  configFor: (id: string) => CharacterConfig;
}>(), { added: () => [] });

const emit = defineEmits<{ 'update:modelValue': [id: string]; remove: [id: string] }>();

const name = useId();

const groups = computed(() =>
  [
    { kind: 'animal', label: t.customize.character.animals },
    { kind: 'plant', label: t.customize.character.plants },
  ]
    .map((g) => ({ ...g, items: props.characters.filter((c) => c.kind === g.kind), removable: false }))
    .concat([{ kind: 'added', label: t.customize.character.added, items: props.added, removable: true }])
    .filter((g) => g.items.length > 0),
);
</script>

<template>
  <div class="picker" role="radiogroup" :aria-label="t.customize.character.title">
    <section v-for="group in groups" :key="group.kind" class="group" :data-kind="group.kind">
      <h3 class="group-title">{{ group.label }}</h3>
      <div class="grid">
        <div v-for="character in group.items" :key="character.id" class="cell" :data-character-id="character.id">
          <label class="option">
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
                <!-- The names and the choice are there at once; a picture comes when it is near the
                     screen, a few per frame (the chosen one first, at once). -->
                <CharacterView
                  :config="configFor(character.id)"
                  state="idle"
                  :size="64"
                  :interactive="false"
                  still
                  :eager="character.id === modelValue"
                />
              </span>
              <span class="name">{{ character.name }}</span>
            </span>
          </label>
          <button
            v-if="group.removable"
            type="button"
            class="remove"
            :aria-label="t.customize.character.remove(character.name)"
            :title="t.customize.character.remove(character.name)"
            data-testid="remove-character"
            @click="emit('remove', character.id)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M7 7l10 10M17 7L7 17" />
            </svg>
          </button>
        </div>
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
.cell {
  position: relative;
  min-width: 0;
}
/* Cards of one row are as tall as the tallest (a long name may take two or three lines). */
.option {
  position: relative;
  display: block;
  height: 100%;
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
  box-sizing: border-box;
  height: 100%;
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
.name {
  max-width: 100%;
  overflow-wrap: break-word;
  hyphens: auto;
}
/* Remove an added character: a small round button on the card's corner, 32 px to hit. */
.remove {
  position: absolute;
  top: var(--sp-1);
  right: var(--sp-1);
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  border: 1px solid var(--border-strong);
  border-radius: 50%;
  background: var(--surface);
  color: var(--text-muted);
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease), border-color var(--dur-fast) var(--ease);
}
.remove svg {
  width: 1rem;
  height: 1rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.5;
  stroke-linecap: round;
}
.remove:hover {
  border-color: var(--danger);
  color: var(--danger);
}
.remove:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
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
  .remove { border-color: ButtonText; color: ButtonText; background: ButtonFace; }
  .remove:focus-visible { outline: 2px solid CanvasText; outline-offset: 2px; }
}
</style>
