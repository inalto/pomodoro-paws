<!-- Choose and customize the character and the background. Everything saves at once. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { getBackground } from '@/backgrounds';
import { defaultConfig, getCharacter, listCharacters, resolveConfig } from '@/characters/registry';
import BackgroundPicker from '@/components/BackgroundPicker.vue';
import CharacterPicker from '@/components/CharacterPicker.vue';
import CharacterView from '@/components/CharacterView.vue';
import ColorSwatches from '@/components/ColorSwatches.vue';
import VariantPicker from '@/components/VariantPicker.vue';
import { t } from '@/i18n';
import { commitPrefs } from '@/commit';
import { app } from '@/stores/app';
import { toast } from '@/toast';
import type { BackgroundPrefs, CharacterConfig, CharacterState } from '@/types';

const c = t.customize;

/** A plain, detached copy (the store hands out read-only objects). */
const copy = (config: CharacterConfig): CharacterConfig => ({
  id: config.id,
  colors: { ...config.colors },
  variants: { ...config.variants },
});

const characters = listCharacters();
/** The active character with every slot and group filled in. */
const config = computed(() => resolveConfig(copy(app.prefs.character)));
const manifest = computed(() => getCharacter(config.value.id).manifest);

// --- Preview ---------------------------------------------------------------

const states: CharacterState[] = ['idle', 'focus', 'break', 'done'];
const previewState = ref<CharacterState>('idle');

const dark = computed(() => {
  if (app.prefs.theme !== 'system') return app.prefs.theme === 'dark';
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
});

const stageStyle = computed(() => {
  const bg = getBackground(app.prefs.background.id);
  return bg.css(app.prefs.background.color ?? bg.color, dark.value);
});

// --- Character -------------------------------------------------------------

// A save that fails rolls the choice back in the store (the preview follows) and says so in a toast.
function saveCharacter(next: CharacterConfig) {
  void commitPrefs({ character: next });
}

function configFor(id: string): CharacterConfig {
  if (id === config.value.id) return config.value;
  const remembered = app.prefs.characterMemory[id];
  return remembered ? resolveConfig(copy(remembered)) : defaultConfig(id);
}

function selectCharacter(id: string) {
  const current = config.value;
  if (id === current.id) return;
  const next = configFor(id);
  // Remember how the outgoing character looked; the incoming one leaves the memory.
  const memory: Record<string, CharacterConfig> = {};
  for (const [key, value] of Object.entries(app.prefs.characterMemory)) {
    if (key !== id) memory[key] = copy(value);
  }
  memory[current.id] = copy(current);
  void commitPrefs({ character: copy(next), characterMemory: memory });
}

function setColor(slot: string, color: string) {
  const next = copy(config.value);
  next.colors[slot] = color;
  saveCharacter(next);
}

function setVariant(group: string, variant: string) {
  const next = copy(config.value);
  next.variants[group] = variant;
  saveCharacter(next);
}

function resetCharacter() {
  saveCharacter(defaultConfig(config.value.id));
  toast(c.resetDone(manifest.value.name), 'info');
}

const pickOne = <T,>(items: T[]): T => items[Math.floor(Math.random() * items.length)];
const randomHex = () => `#${Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0')}`;

function surprise() {
  const next = copy(config.value);
  for (const slot of manifest.value.colors) {
    const choices = [...new Set([slot.default, ...(slot.presets ?? [])])];
    next.colors[slot.slot] = choices.length > 1 ? pickOne(choices) : randomHex();
  }
  for (const group of manifest.value.variants) {
    if (group.options.length > 0) next.variants[group.group] = pickOne(group.options).id;
  }
  saveCharacter(next);
}

// --- Background ------------------------------------------------------------

function saveBackground(background: BackgroundPrefs) {
  void commitPrefs({ background: { id: background.id, color: background.color } });
}
</script>

<template>
  <main class="page page-wide customize">
    <h1 class="page-title">{{ c.title }}</h1>
    <p class="muted intro">{{ c.intro }}</p>

    <div class="layout">
      <section class="card preview" aria-labelledby="cus-preview">
        <h2 id="cus-preview" class="section-title">{{ c.preview.title }}</h2>
        <div class="stage" :style="stageStyle" data-testid="stage">
          <CharacterView
            :config="config"
            :state="previewState"
            :size="220"
            :label="c.preview.characterLabel(manifest.name)"
          />
        </div>
        <div class="states" role="radiogroup" :aria-label="c.preview.states">
          <label v-for="state in states" :key="state" class="state">
            <input
              v-model="previewState"
              class="vh"
              type="radio"
              name="pk-preview-state"
              :value="state"
              :data-testid="`state-${state}`"
            />
            <span class="state-face">{{ c.preview.state[state] }}</span>
          </label>
        </div>
      </section>

      <div class="options">
        <!-- On a phone the large preview scrolls away as soon as the options begin: this small
             copy stays in view, so every choice shows its effect at once. It repeats the preview
             above, so it is hidden from assistive technology; wide windows, where the large
             preview is sticky beside the options, do not show it. -->
        <div class="mini-preview" :style="stageStyle" aria-hidden="true" data-testid="mini-preview">
          <CharacterView :config="config" :state="previewState" :size="88" label="" still />
        </div>

        <section class="card section" aria-labelledby="cus-character">
          <h2 id="cus-character" class="section-title">{{ c.character.title }}</h2>
          <CharacterPicker
            :characters="characters"
            :model-value="config.id"
            :config-for="configFor"
            @update:model-value="selectCharacter"
          />
        </section>

        <section class="card section" aria-labelledby="cus-look">
          <h2 id="cus-look" class="section-title">{{ manifest.name }}</h2>

          <p v-if="manifest.colors.length === 0 && manifest.variants.length === 0" class="muted">
            {{ c.noOptions }}
          </p>

          <ColorSwatches
            v-for="slot in manifest.colors"
            :key="`${manifest.id}-${slot.slot}`"
            :data-testid="`color-${slot.slot}`"
            :label="slot.label"
            :model-value="config.colors[slot.slot] ?? slot.default"
            :presets="[slot.default, ...(slot.presets ?? [])]"
            @update:model-value="setColor(slot.slot, $event)"
          />

          <VariantPicker
            v-for="group in manifest.variants"
            :key="`${manifest.id}-${group.group}`"
            :data-testid="`variant-${group.group}`"
            :group="group.group"
            :label="group.label"
            :options="group.options"
            :model-value="config.variants[group.group] ?? group.default"
            :config="config"
            @update:model-value="setVariant(group.group, $event)"
          />

          <div class="actions">
            <button type="button" class="btn btn-primary" data-testid="surprise" @click="surprise">
              {{ c.surprise }}
            </button>
            <button type="button" class="btn btn-ghost" data-testid="reset-character" @click="resetCharacter">
              {{ c.reset }}
            </button>
          </div>
        </section>

        <section class="card section" aria-labelledby="cus-background">
          <h2 id="cus-background" class="section-title">{{ c.background.title }}</h2>
          <BackgroundPicker :model-value="app.prefs.background" :dark="dark" @update:model-value="saveBackground" />
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
.intro {
  margin-top: 0;
}
.layout {
  display: grid;
  gap: var(--sp-5);
}
.options {
  display: flex;
  flex-direction: column;
  gap: var(--sp-5);
  min-width: 0;
}
.section,
.preview {
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.section > *,
.preview > * {
  margin-block: 0;
}
.stage {
  display: grid;
  place-items: center;
  min-height: 16rem;
  padding: var(--sp-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.mini-preview {
  position: sticky;
  top: var(--sp-2);
  z-index: 5;
  display: grid;
  place-items: center;
  height: 6.5rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
  overflow: hidden;
}
/* A very short window (a phone on its side): a pinned strip would take a third of it. */
@media (max-height: 480px) {
  .mini-preview { position: static; }
}
.states {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.state {
  position: relative;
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
.state-face {
  display: inline-flex;
  align-items: center;
  min-height: var(--tap);
  padding: 0 var(--sp-4);
  border: 2px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text);
  font-size: var(--fs-sm);
  transition: border-color var(--dur-fast) var(--ease), background var(--dur-fast) var(--ease);
}
.vh:checked + .state-face {
  border-color: var(--accent);
  background: var(--accent-soft);
  font-weight: 600;
}
.vh:focus-visible + .state-face {
  box-shadow: var(--focus-ring);
}

/* Windows contrast themes: selection and focus drawn with system colours. */
@media (forced-colors: active) {
  .state-face { border-color: CanvasText; }
  .vh:checked + .state-face {
    forced-color-adjust: none;
    border-color: Highlight;
    background: Highlight;
    color: HighlightText;
  }
  .vh:focus-visible + .state-face {
    outline: 2px solid CanvasText;
    outline-offset: 2px;
  }
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
}

@media (min-width: 900px) {
  .layout {
    grid-template-columns: minmax(18rem, 22rem) 1fr;
    align-items: start;
  }
  .preview {
    position: sticky;
    top: var(--sp-4);
  }
  .mini-preview { display: none; }
}
</style>
