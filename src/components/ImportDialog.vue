<!-- Shows what an import would do (dry run) and writes only after the user confirms.
     Built on the native <dialog>, like ConfirmDialog: the platform traps focus, makes the rest of
     the page inert, closes on Esc and gives the focus back. It is in the page only while open. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { t } from '@/i18n';
import { app, refresh } from '@/stores/app';
import { toast } from '@/toast';
import { fileHasSettings, previewImport, runImport } from '@/transfer';
import type { ImportReport } from '@/types';

const props = defineProps<{
  open: boolean;
  /** Text of the chosen export file. */
  text: string;
}>();

const emit = defineEmits<{
  /** The dialog should close (cancelled, rejected file acknowledged, or import finished). */
  close: [];
  imported: [report: ImportReport];
}>();

const uid = useId();
const titleId = `${uid}-title`;
const bodyId = `${uid}-body`;

const dialog = ref<HTMLDialogElement | null>(null);
const cancelButton = ref<HTMLButtonElement | null>(null);
const preview = ref<ImportReport | null>(null);
const errors = ref<string[]>([]);
const loading = ref(false);
const importing = ref(false);
const applySettings = ref(true);
/** Guards against a slow preview of a previous file landing on a newer one. */
let run = 0;

const hasSettings = computed(() => fileHasSettings(props.text));
const rejected = computed(() => errors.value.length > 0);
const canImport = computed(() => !loading.value && !rejected.value && preview.value !== null);

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function load() {
  const current = ++run;
  preview.value = null;
  errors.value = [];
  applySettings.value = true;
  loading.value = true;
  try {
    const report = await previewImport(props.text);
    if (current !== run) return;
    if (report.errors.length > 0) errors.value = [...report.errors];
    else preview.value = report;
  } catch (error) {
    if (current !== run) return;
    errors.value = [message(error)];
  } finally {
    if (current === run) loading.value = false;
  }
}

async function show(): Promise<void> {
  await nextTick();
  const el = dialog.value;
  if (!el || el.open) return;
  el.showModal();
  // Nothing is written by cancelling: the safe answer gets the focus.
  cancelButton.value?.focus();
}

watch(
  () => [props.open, props.text] as const,
  ([open]) => {
    if (!open) {
      run++;
      // Closed here, before the element leaves the page, so the platform gives the focus back.
      if (dialog.value?.open) dialog.value.close();
      return;
    }
    void load();
    void show();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (dialog.value?.open) dialog.value.close();
});

async function confirm() {
  if (!canImport.value || importing.value) return;
  importing.value = true;
  try {
    // Applying the file's settings replaces the preferences: the characters added here are kept,
    // and so is this device's choice about the update check.
    const report = hasSettings.value && applySettings.value
      ? await runImport(props.text, true, app.prefs?.importedCharacters, app.prefs?.updates)
      : await runImport(props.text, false);
    if (report.errors.length > 0) {
      preview.value = null;
      errors.value = [...report.errors];
      return;
    }
    await refresh();
    toast(t.settings.importDialog.done(report), 'success');
    emit('imported', report);
    emit('close');
  } catch (error) {
    preview.value = null;
    errors.value = [message(error)];
  } finally {
    importing.value = false;
  }
}

function cancel() {
  if (!importing.value) emit('close');
}

/** The platform closed the dialog on its own while the parent still wants it open. */
function onClose() {
  if (props.open) emit('close');
}

/** A click on the scrim lands on the <dialog> itself, never on its padded content. */
function onClick(event: MouseEvent) {
  if (event.target === dialog.value) cancel();
}
</script>

<template>
  <!-- Esc fires `cancel` first: it is always prevented, and ignored while the import is running. -->
  <dialog
    v-if="open"
    ref="dialog"
    class="dialog import-dialog"
    role="dialog"
    aria-modal="true"
    :aria-labelledby="titleId"
    :aria-describedby="bodyId"
    @cancel.prevent="cancel"
    @close="onClose"
    @click="onClick"
  >
    <div class="dialog-body">
      <h2 :id="titleId" class="dialog-title">{{ t.settings.importDialog.title }}</h2>

      <div :id="bodyId" class="body">
        <p v-if="loading" role="status">{{ t.settings.importDialog.reading }}</p>

        <div v-else-if="rejected" class="rejected" role="alert">
          <p class="rejected-title">{{ t.settings.importDialog.rejectedTitle }}</p>
          <ul class="errors">
            <li v-for="(error, index) in errors" :key="index">{{ error }}</li>
          </ul>
          <p class="note">{{ t.settings.importDialog.rejectedHint }}</p>
        </div>

        <template v-else-if="preview">
          <p class="summary" data-testid="import-summary">
            {{ t.settings.importDialog.sessions(preview) }} · {{ t.settings.importDialog.goals(preview) }}
          </p>
          <p class="note">{{ t.settings.importDialog.rule }}</p>
          <p class="note">{{ t.settings.importDialog.nothingWritten }}</p>
          <label v-if="hasSettings" class="check">
            <input v-model="applySettings" type="checkbox" />
            <span>{{ t.settings.importDialog.applySettings }}</span>
          </label>
        </template>
      </div>

      <div class="dialog-actions">
        <button
          ref="cancelButton"
          type="button"
          class="btn btn-ghost"
          data-testid="import-cancel"
          :disabled="importing"
          @click="cancel"
        >
          {{ rejected ? t.common.close : t.common.cancel }}
        </button>
        <button
          v-if="canImport"
          type="button"
          class="btn btn-primary"
          data-testid="import-confirm"
          :disabled="importing"
          @click="confirm"
        >
          {{ importing ? t.settings.importDialog.importing : t.settings.importDialog.confirm }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.import-dialog {
  width: min(32rem, calc(100vw - 2 * var(--sp-4)));
}
.body {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.body p {
  margin: 0;
}
.summary {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.note {
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.rejected {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding: var(--sp-3);
  border: 1px solid var(--danger);
  border-radius: var(--radius-sm);
}
.rejected-title {
  font-weight: 600;
  color: var(--danger);
}
.errors {
  margin: 0;
  padding-inline-start: var(--sp-5);
  overflow-wrap: anywhere;
}
.check {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  min-height: var(--tap);
  cursor: pointer;
}
.check input {
  width: 1.25rem;
  height: 1.25rem;
  accent-color: var(--accent);
}
.check input:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
</style>
