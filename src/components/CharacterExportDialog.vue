<!-- "Esporta personaggio": saves a character as <id>.pkc.json, either as it was drawn or with the
     user's colours and shapes as its defaults. A customised copy of a bundled character needs an id
     of its own (suggested: "<id>-mio", editable, checked as it is typed) so it can be added again
     next to the original. Author and licence always stay those of the original.
     Native <dialog>, like the other dialogs; in the page only while open. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { t } from '@/i18n';
import {
  PKC_BUNDLE_MAX_BYTES,
  bundleFileName,
  bundleText,
  byteLength,
  customizedCharacter,
  idProblem,
  MAX_ID_LENGTH,
  MAX_TEXT_LENGTH,
  type CheckResult,
} from '@/characters/transfer';
import type { CharacterAsset } from '@/characters/registry';
import type { CharacterConfig } from '@/types';

const props = defineProps<{
  open: boolean;
  /** The character to export, as the registry has it. */
  asset: CharacterAsset;
  /** How the user customised it. */
  config: CharacterConfig;
  /** It ships with the app: a customised copy needs another id. */
  bundled: boolean;
  /** Save the text; resolves false when the user cancelled the save dialog. */
  save: (fileName: string, text: string) => Promise<boolean>;
}>();

const emit = defineEmits<{ close: []; exported: [fileName: string] }>();

const d = t.customize.transfer.exportDialog;
const errors = t.customize.transfer.errors;

const uid = useId();
const titleId = `${uid}-title`;
const modeName = `${uid}-mode`;
const nameId = `${uid}-name`;
const idId = `${uid}-id`;
const idHintId = `${uid}-id-hint`;
const idErrorId = `${uid}-id-error`;
const nameErrorId = `${uid}-name-error`;

const dialog = ref<HTMLDialogElement | null>(null);
const cancelButton = ref<HTMLButtonElement | null>(null);
const mode = ref<'original' | 'custom'>('original');
const name = ref('');
const id = ref('');
const busy = ref(false);
const failure = ref<string[]>([]);

const manifest = computed(() => props.asset.manifest);
const custom = computed(() => mode.value === 'custom');
/** The id field is there only for a customised copy of a bundled character. */
const editId = computed(() => custom.value && props.bundled);
const exportId = computed(() => (editId.value ? id.value.trim() : manifest.value.id));
const idError = computed(() => (editId.value ? idProblem(exportId.value) : null));
const nameError = computed(() => (custom.value && name.value.trim() === '' ? errors.nameRequired : null));
const fileName = computed(() => bundleFileName(exportId.value || manifest.value.id));
const canExport = computed(() => !busy.value && idError.value === null && nameError.value === null);

function reset(): void {
  mode.value = 'original';
  name.value = props.bundled ? d.customName(manifest.value.name) : manifest.value.name;
  id.value = d.customId(manifest.value.id);
  failure.value = [];
  busy.value = false;
}

async function show(): Promise<void> {
  await nextTick();
  const el = dialog.value;
  if (!el || el.open) return;
  el.showModal();
  cancelButton.value?.focus();
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      reset();
      void show();
    } else if (dialog.value?.open) {
      dialog.value.close();
    }
  },
  { immediate: true },
);

watch(mode, () => {
  failure.value = [];
});

onBeforeUnmount(() => {
  if (dialog.value?.open) dialog.value.close();
});

function build(): CheckResult {
  if (!custom.value) return { ok: true, character: { manifest: manifest.value, svg: props.asset.svg } };
  return customizedCharacter(props.asset, props.config, { id: exportId.value, name: name.value.trim() });
}

async function confirm(): Promise<void> {
  if (!canExport.value) return;
  failure.value = [];
  const built = build();
  if (!built.ok) {
    failure.value = built.errors;
    return;
  }
  const text = bundleText(built.character);
  if (byteLength(text) > PKC_BUNDLE_MAX_BYTES) {
    failure.value = [errors.exportTooLarge(PKC_BUNDLE_MAX_BYTES / 1024)];
    return;
  }
  busy.value = true;
  try {
    const name = fileName.value;
    if (await props.save(name, text)) {
      emit('exported', name);
      emit('close');
    }
  } catch (error) {
    failure.value = [error instanceof Error && error.message ? error.message : errors.exportFailed];
  } finally {
    busy.value = false;
  }
}

function cancel(): void {
  if (!busy.value) emit('close');
}

function onClose(): void {
  if (props.open) emit('close');
}

function onClick(event: MouseEvent): void {
  if (event.target === dialog.value) cancel();
}
</script>

<template>
  <dialog
    v-if="open"
    ref="dialog"
    class="dialog character-export"
    :aria-labelledby="titleId"
    data-testid="character-export-dialog"
    @cancel.prevent="cancel"
    @close="onClose"
    @click="onClick"
  >
    <form class="dialog-body" novalidate @submit.prevent="confirm">
      <h2 :id="titleId" class="dialog-title">{{ d.title(manifest.name) }}</h2>

      <fieldset class="modes">
        <legend class="label">{{ d.which }}</legend>
        <label class="mode">
          <input v-model="mode" type="radio" :name="modeName" value="original" data-testid="export-original" />
          <span class="mode-text">
            <span class="mode-title">{{ d.original }}</span>
            <span class="mode-hint">{{ d.originalHint }}</span>
          </span>
        </label>
        <label class="mode">
          <input v-model="mode" type="radio" :name="modeName" value="custom" data-testid="export-custom" />
          <span class="mode-text">
            <span class="mode-title">{{ d.custom }}</span>
            <span class="mode-hint">{{ d.customHint }}</span>
          </span>
        </label>
      </fieldset>

      <template v-if="custom">
        <div class="field">
          <label class="label" :for="nameId">{{ d.name }}</label>
          <input
            :id="nameId"
            v-model="name"
            class="input"
            type="text"
            autocomplete="off"
            :maxlength="MAX_TEXT_LENGTH"
            :aria-invalid="nameError ? 'true' : undefined"
            :aria-describedby="nameError ? nameErrorId : undefined"
            data-testid="export-name"
          />
          <p v-if="nameError" :id="nameErrorId" class="error">{{ nameError }}</p>
        </div>
        <div v-if="editId" class="field">
          <label class="label" :for="idId">{{ d.id }}</label>
          <input
            :id="idId"
            v-model="id"
            class="input mono"
            type="text"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            :maxlength="MAX_ID_LENGTH"
            :aria-invalid="idError ? 'true' : undefined"
            :aria-describedby="idError ? `${idErrorId} ${idHintId}` : idHintId"
            data-testid="export-id"
          />
          <p :id="idHintId" class="hint">{{ d.idHint }}</p>
          <p v-if="idError" :id="idErrorId" class="error" data-testid="export-id-error">{{ idError }}</p>
        </div>
      </template>

      <p class="hint">{{ d.credits(manifest.author, manifest.license) }}</p>
      <p class="hint file" data-testid="export-file-name">{{ d.fileName(fileName) }}</p>

      <div v-if="failure.length > 0" class="rejected" role="alert">
        <ul class="errors">
          <li v-for="(problem, index) in failure" :key="index">{{ problem }}</li>
        </ul>
      </div>

      <div class="dialog-actions">
        <button
          ref="cancelButton"
          type="button"
          class="btn btn-ghost"
          data-testid="export-cancel"
          :disabled="busy"
          @click="cancel"
        >
          {{ t.common.cancel }}
        </button>
        <button type="submit" class="btn btn-primary" data-testid="export-confirm" :disabled="!canExport">
          {{ busy ? d.exporting : d.confirm }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.character-export {
  width: min(30rem, calc(100vw - 2 * var(--sp-4)));
}
.modes {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.modes legend {
  margin-bottom: var(--sp-2);
  padding: 0;
}
.mode {
  display: flex;
  align-items: flex-start;
  gap: var(--sp-3);
  min-height: var(--tap);
  padding: var(--sp-3);
  border: 2px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease), background var(--dur-fast) var(--ease);
}
.mode:hover {
  border-color: var(--accent);
}
.mode:has(input:checked) {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.mode input {
  flex: none;
  width: 1.25rem;
  height: 1.25rem;
  margin: 0.1rem 0 0;
  accent-color: var(--accent);
}
.mode input:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.mode-text {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  min-width: 0;
}
.mode-title {
  font-weight: 700;
}
.mode-hint,
.hint {
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.hint {
  margin: 0;
}
.file {
  overflow-wrap: anywhere;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}
.error {
  margin: 0;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--danger);
}
.rejected {
  padding: var(--sp-3);
  border: 1px solid var(--danger);
  border-radius: var(--radius-sm);
}
.errors {
  margin: 0;
  padding-inline-start: var(--sp-5);
  overflow-wrap: anywhere;
  font-size: var(--fs-sm);
}

@media (forced-colors: active) {
  .mode { border-color: CanvasText; }
  .mode:has(input:checked) { border-color: Highlight; }
}
</style>
