<!-- Choose and customize the character and the background. Everything saves at once.
     Characters can also be added from a file, exported to one, and (the added ones) removed. -->
<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { getBackground } from '@/backgrounds';
import { isBundledId } from '@/characters/bundled';
import { pickCharacterFiles, saveCharacterFile } from '@/characters/files';
import {
  FALLBACK_CHARACTER_ID,
  defaultConfig,
  ensureCharacter,
  getCharacter,
  getManifest,
  listBundledCharacters,
  listImportedCharacters,
  resolveConfig,
} from '@/characters/registry';
import {
  CHARACTER_GUIDE_URL,
  CHARACTERS_REPO_URL,
  MAX_IMPORTED_CHARACTERS,
  collisionOf,
  readCharacterFiles,
  withImported,
  withoutImported,
  type CheckResult,
  type CleanCharacter,
} from '@/characters/transfer';
import BackgroundPicker from '@/components/BackgroundPicker.vue';
import CharacterExportDialog from '@/components/CharacterExportDialog.vue';
import CharacterImportDialog from '@/components/CharacterImportDialog.vue';
import CharacterPicker from '@/components/CharacterPicker.vue';
import CharacterView from '@/components/CharacterView.vue';
import ColorSwatches from '@/components/ColorSwatches.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import TranslucencyControls from '@/components/TranslucencyControls.vue';
import { ACCENT_SLOTS, DEFAULT_ACCENTS, accentPref, accentPresets, type AccentKey } from '@/accent';
import { defaultAppearancePrefs } from '@/prefs';
import VariantPicker from '@/components/VariantPicker.vue';
import { t } from '@/i18n';
import { commitPrefs } from '@/commit';
import { app } from '@/stores/app';
import { toast } from '@/toast';
import type { BackgroundPrefs, CharacterConfig, CharacterState, Phase, Prefs } from '@/types';

const c = t.customize;
const tr = t.customize.transfer;

/** A plain, detached copy (the store hands out read-only objects). */
const copy = (config: CharacterConfig): CharacterConfig => ({
  id: config.id,
  colors: { ...config.colors },
  variants: { ...config.variants },
});

const characters = listBundledCharacters();
/** The characters the user added (reactive: follows the preferences). */
const added = computed(() => listImportedCharacters());
/** The active character with every slot and group filled in. */
const config = computed(() => resolveConfig(copy(app.prefs.character)));
const manifest = computed(() => getManifest(config.value.id));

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

async function selectCharacter(id: string) {
  // The artwork first (a few KB, usually already there from the thumbnail): the preview then
  // changes in one step, with no empty frame between two characters.
  await ensureCharacter(id);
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

// --- Characters in and out ---------------------------------------------------

const importOpen = ref(false);
const importResult = ref<CheckResult | null>(null);
const pickerSection = ref<HTMLElement | null>(null);

const message = (error: unknown) => (error instanceof Error && error.message ? error.message : tr.errors.readFailed);

async function addCharacter() {
  let files;
  try {
    files = await pickCharacterFiles();
  } catch (error) {
    importResult.value = { ok: false, errors: [message(error)] };
    importOpen.value = true;
    return;
  }
  if (!files) return;
  importResult.value = readCharacterFiles(files);
  importOpen.value = true;
}

async function storeCharacter(character: CleanCharacter) {
  const record = app.prefs.importedCharacters;
  const collision = collisionOf(character.manifest.id, record);
  // The dialog never offers these, and nothing is written for them.
  if (collision === 'bundled' || collision === 'full') return;
  importOpen.value = false;
  const saved = await commitPrefs({ importedCharacters: withImported(record, character) });
  if (!saved) return;
  const d = tr.importDialog;
  toast(collision === 'replace' ? d.replaced(character.manifest.name) : d.added(character.manifest.name), 'success');
}

/** The id waiting for "Rimuovere?", or null. */
const removing = ref<string | null>(null);
const removingName = computed(() => (removing.value ? getManifest(removing.value).name : ''));

async function removeCharacter() {
  const id = removing.value;
  removing.value = null;
  if (!id || !Object.hasOwn(app.prefs.importedCharacters, id)) return;
  const name = getManifest(id).name;
  const memory: Record<string, CharacterConfig> = {};
  for (const [key, value] of Object.entries(app.prefs.characterMemory)) if (key !== id) memory[key] = copy(value);
  const patch: Partial<Prefs> = { importedCharacters: withoutImported(app.prefs.importedCharacters, id), characterMemory: memory };
  if (config.value.id === id) {
    // The active one goes: back to the cat, as the user last left it.
    const remembered = memory[FALLBACK_CHARACTER_ID];
    patch.character = remembered ? copy(remembered) : defaultConfig(FALLBACK_CHARACTER_ID);
    delete memory[FALLBACK_CHARACTER_ID];
  }
  const saved = await commitPrefs(patch);
  if (saved) toast(tr.removeDialog.done(name), 'success');
  // Its button is gone with it: the focus goes to the character that is now chosen.
  await nextTick();
  pickerSection.value?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
}

const exportOpen = ref(false);
const exportAsset = computed(() => getCharacter(config.value.id));

async function openExport() {
  await ensureCharacter(config.value.id);
  exportOpen.value = true;
}

function exported(fileName: string) {
  toast(tr.exportDialog.done(fileName), 'success');
}

// --- Background ------------------------------------------------------------

function saveBackground(background: BackgroundPrefs) {
  void commitPrefs({ background: { id: background.id, color: background.color } });
}

// --- Accent ----------------------------------------------------------------

const accents = computed(() => ACCENT_SLOTS.map((slot) => ({
  ...slot,
  value: app.prefs.appearance?.[slot.key] ?? DEFAULT_ACCENTS[slot.phase],
  presets: accentPresets(slot.phase),
})));
const accentsChanged = computed(() => ACCENT_SLOTS.some((slot) => (app.prefs.appearance?.[slot.key] ?? null) !== null));

function saveAccent(key: AccentKey, phase: Phase, color: string) {
  const appearance = app.prefs.appearance ?? defaultAppearancePrefs();
  void commitPrefs({ appearance: { ...appearance, [key]: accentPref(color, DEFAULT_ACCENTS[phase]) } });
}

function resetAccents() {
  const appearance = app.prefs.appearance ?? defaultAppearancePrefs();
  void commitPrefs({ appearance: { ...appearance, accent: null, accentShort: null, accentLong: null } });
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

        <section ref="pickerSection" class="card section" aria-labelledby="cus-character">
          <h2 id="cus-character" class="section-title">{{ c.character.title }}</h2>
          <CharacterPicker
            :characters="characters"
            :added="added"
            :model-value="config.id"
            :config-for="configFor"
            @update:model-value="selectCharacter"
            @remove="removing = $event"
          />
          <div class="transfer" data-testid="character-transfer">
            <div class="actions">
              <button type="button" class="btn" data-testid="character-add" @click="addCharacter">
                <svg class="plus" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" /></svg>
                {{ tr.add }}
              </button>
              <p v-if="added.length > 0" class="muted count" data-testid="character-count">
                {{ tr.count(added.length, MAX_IMPORTED_CHARACTERS) }}
              </p>
            </div>
            <p class="muted help">{{ tr.help }}</p>
            <ul class="links">
              <li>
                <a class="link" :href="CHARACTERS_REPO_URL" target="_blank" rel="noopener noreferrer" data-testid="characters-repo-link">
                  {{ tr.communityLink }} <span class="sr-only">{{ tr.opensExternally }}</span>
                </a>
              </li>
              <li>
                <a class="link" :href="CHARACTER_GUIDE_URL" target="_blank" rel="noopener noreferrer" data-testid="character-guide-link">
                  {{ tr.guideLink }} <span class="sr-only">{{ tr.opensExternally }}</span>
                </a>
              </li>
            </ul>
          </div>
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
          <div class="transfer">
            <div class="actions">
              <button type="button" class="btn" data-testid="character-export" @click="openExport">
                <svg class="plus" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
                {{ tr.export }}
              </button>
            </div>
            <p class="muted help">{{ tr.exportHint(manifest.name) }}</p>
          </div>
        </section>

        <section class="card section" aria-labelledby="cus-background">
          <h2 id="cus-background" class="section-title">{{ c.background.title }}</h2>
          <BackgroundPicker :model-value="app.prefs.background" :dark="dark" @update:model-value="saveBackground" />
          <TranslucencyControls />
        </section>

        <section class="card section" aria-labelledby="cus-accent">
          <h2 id="cus-accent" class="section-title">{{ c.accent.title }}</h2>
          <p class="muted help">{{ c.accent.hint }}</p>
          <ColorSwatches
            v-for="slot in accents"
            :key="slot.key"
            :data-testid="`accent-${slot.key}`"
            :label="c.accent.slots[slot.key]"
            :model-value="slot.value"
            :presets="slot.presets"
            @update:model-value="saveAccent(slot.key, slot.phase, $event)"
          />
          <div class="actions">
            <button type="button" class="btn btn-ghost" data-testid="accent-reset" :disabled="!accentsChanged" @click="resetAccents">
              {{ c.accent.reset }}
            </button>
          </div>
        </section>
      </div>
    </div>

    <CharacterImportDialog
      :open="importOpen"
      :result="importResult"
      :added="app.prefs.importedCharacters"
      @add="storeCharacter"
      @close="importOpen = false"
    />
    <CharacterExportDialog
      :open="exportOpen"
      :asset="exportAsset"
      :config="config"
      :bundled="isBundledId(config.id)"
      :save="saveCharacterFile"
      @exported="exported"
      @close="exportOpen = false"
    />
    <ConfirmDialog
      :open="removing !== null"
      :title="tr.removeDialog.title(removingName)"
      :message="tr.removeDialog.message"
      :confirm-label="tr.removeDialog.confirm"
      danger
      @confirm="removeCharacter"
      @cancel="removing = null"
    />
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
  /* Below the status bar of a phone that draws the page under it (App.vue covers that strip). */
  top: calc(env(safe-area-inset-top, 0px) + var(--sp-2));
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
  align-items: center;
  gap: var(--sp-2);
}
.transfer {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding-top: var(--sp-4);
  border-top: 1px solid var(--border);
}
.transfer > * {
  margin-block: 0;
}
.plus {
  width: 1.125rem;
  height: 1.125rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.count {
  margin: 0;
  font-size: var(--fs-sm);
}
.help {
  font-size: var(--fs-sm);
}
.links {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--sp-4);
  margin: 0;
  padding: 0;
  list-style: none;
}
/* Positioned: the visually hidden "(si apre fuori dall’app)" must not escape the scrolling area. */
.link {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-height: var(--tap);
  color: var(--accent);
  font-size: var(--fs-sm);
  font-weight: 600;
  text-underline-offset: 0.2em;
}
.link:focus-visible {
  outline: none;
  border-radius: var(--radius-sm);
  box-shadow: var(--focus-ring);
}

@media (min-width: 900px) {
  .layout {
    grid-template-columns: minmax(18rem, 22rem) 1fr;
    align-items: start;
  }
  .preview {
    position: sticky;
    top: calc(env(safe-area-inset-top, 0px) + var(--sp-4));
  }
  .mini-preview { display: none; }
}
</style>
