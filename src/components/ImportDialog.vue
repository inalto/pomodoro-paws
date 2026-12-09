<!-- Shows what an import would do (dry run) and writes only after the user confirms. -->
<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue';
import { t } from '@/i18n';
import { refresh } from '@/stores/app';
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

const panel = ref<HTMLElement | null>(null);
const preview = ref<ImportReport | null>(null);
const errors = ref<string[]>([]);
const loading = ref(false);
const importing = ref(false);
const applySettings = ref(true);
let opener: HTMLElement | null = null;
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

watch(
  () => [props.open, props.text] as const,
  async ([open]) => {
    if (!open) {
      run++;
      opener?.focus?.();
      opener = null;
      return;
    }
    opener ??= document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void load();
    await nextTick();
    panel.value?.focus();
  },
  { immediate: true },
);

async function confirm() {
  if (!canImport.value || importing.value) return;
  importing.value = true;
  try {
    const report = await runImport(props.text, hasSettings.value && applySettings.value);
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

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    cancel();
    return;
  }
  if (event.key !== 'Tab' || !panel.value) return;
  // Keep keyboard focus inside the dialog.
  const focusable = [...panel.value.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];
  if (focusable.length === 0) {
    event.preventDefault();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === panel.value)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <div v-if="open" class="backdrop" @click.self="cancel">
    <div
      ref="panel"
      class="panel"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      :aria-describedby="bodyId"
      tabindex="-1"
      @keydown="onKeydown"
    >
      <h2 :id="titleId" class="title">{{ t.settings.importDialog.title }}</h2>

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

      <div class="actions">
        <button type="button" class="btn btn-ghost" data-testid="import-cancel" :disabled="importing" @click="cancel">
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
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  padding: var(--sp-4);
  background: color-mix(in srgb, var(--text) 45%, transparent);
}
.panel {
  width: min(32rem, 100%);
  max-height: 100%;
  overflow: auto;
  padding: var(--sp-5);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow-md);
}
.panel:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.title {
  margin: 0 0 var(--sp-3);
  font-size: var(--fs-lg);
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
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--sp-2);
  margin-top: var(--sp-5);
}
</style>
