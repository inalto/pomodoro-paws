<!-- "Aggiungi personaggio": what the picked files hold, before anything is stored. Either the
     reasons the character is refused, or the character drawn as it will look, with its name,
     kind, author and licence, and Aggiungi / Annulla (Sostituisci when an added character already
     has its id). Built on the native <dialog>, like ImportDialog: the platform traps focus, makes
     the rest of the page inert, closes on Esc and gives the focus back. In the page only while open. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import CharacterView from '@/components/CharacterView.vue';
import { t } from '@/i18n';
import {
  MAX_IMPORTED_CHARACTERS,
  collisionOf,
  type CheckResult,
  type CleanCharacter,
} from '@/characters/transfer';
import type { CharacterConfig, ImportedCharacter } from '@/types';

const props = defineProps<{
  open: boolean;
  /** What reading the files gave; `null` while they are being read. */
  result: CheckResult | null;
  /** The characters added so far, by id: to tell a new one from a replacement, and the cap. */
  added: Readonly<Record<string, ImportedCharacter>>;
}>();

const emit = defineEmits<{
  /** Store this character (sanitized, checked). */
  add: [character: CleanCharacter];
  close: [];
}>();

const d = t.customize.transfer.importDialog;
const errors = t.customize.transfer.errors;

const uid = useId();
const titleId = `${uid}-title`;
const bodyId = `${uid}-body`;

const dialog = ref<HTMLDialogElement | null>(null);
const cancelButton = ref<HTMLButtonElement | null>(null);

const character = computed(() => (props.result?.ok ? props.result.character : null));
const collision = computed(() => (character.value ? collisionOf(character.value.manifest.id, props.added) : null));

/** Why it cannot be added: the file's problems, or a clash with what is already there. */
const problems = computed<string[]>(() => {
  const result = props.result;
  if (!result) return [];
  if (!result.ok) return result.errors;
  if (collision.value === 'bundled') return [errors.bundled(result.character.manifest.id)];
  if (collision.value === 'full') return [errors.full(MAX_IMPORTED_CHARACTERS)];
  return [];
});
const rejected = computed(() => problems.value.length > 0);
const replacing = computed(() => collision.value === 'replace');
const replacedName = computed(() => {
  const id = character.value?.manifest.id;
  return id && Object.hasOwn(props.added, id) ? props.added[id].manifest.name : '';
});

/** The preview shows the character as it comes, with its own defaults. */
const previewConfig = computed<CharacterConfig>(() => {
  const m = character.value?.manifest;
  return {
    id: m?.id ?? '',
    colors: Object.fromEntries((m?.colors ?? []).map((c) => [c.slot, c.default])),
    variants: Object.fromEntries((m?.variants ?? []).map((v) => [v.group, v.default])),
  };
});
const previewAsset = computed(() => (character.value ? { manifest: character.value.manifest, svg: character.value.svg } : undefined));

async function show(): Promise<void> {
  await nextTick();
  const el = dialog.value;
  if (!el || el.open) return;
  el.showModal();
  // Nothing is written by cancelling: the safe answer gets the focus.
  cancelButton.value?.focus();
}

watch(
  () => props.open,
  (open) => {
    if (open) void show();
    // Closed here, before the element leaves the page, so the platform gives the focus back.
    else if (dialog.value?.open) dialog.value.close();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (dialog.value?.open) dialog.value.close();
});

function confirm(): void {
  if (character.value && !rejected.value) emit('add', character.value);
}

/** The platform closed the dialog on its own while the parent still wants it open. */
function onClose(): void {
  if (props.open) emit('close');
}

/** A click on the scrim lands on the <dialog> itself, never on its padded content. */
function onClick(event: MouseEvent): void {
  if (event.target === dialog.value) emit('close');
}
</script>

<template>
  <dialog
    v-if="open"
    ref="dialog"
    class="dialog character-import"
    :aria-labelledby="titleId"
    :aria-describedby="bodyId"
    data-testid="character-import-dialog"
    @cancel.prevent="emit('close')"
    @close="onClose"
    @click="onClick"
  >
    <div class="dialog-body">
      <h2 :id="titleId" class="dialog-title">{{ d.title }}</h2>

      <div :id="bodyId" class="body">
        <p v-if="!result" role="status">{{ t.customize.transfer.reading }}</p>

        <div v-else-if="rejected" class="rejected" role="alert" data-testid="character-import-errors">
          <p class="rejected-title">{{ d.rejectedTitle }}</p>
          <ul class="errors">
            <li v-for="(problem, index) in problems" :key="index">{{ problem }}</li>
          </ul>
          <p class="note">{{ d.rejectedHint }}</p>
        </div>

        <div v-else-if="character" class="preview">
          <div class="stage">
            <CharacterView
              :config="previewConfig"
              :asset="previewAsset"
              :size="144"
              :label="d.previewLabel(character.manifest.name)"
            />
          </div>
          <dl class="facts" data-testid="character-import-facts">
            <div>
              <dt>{{ d.name }}</dt>
              <dd>{{ character.manifest.name }}</dd>
            </div>
            <div>
              <dt>{{ d.kind }}</dt>
              <dd>{{ d.kinds[character.manifest.kind] }}</dd>
            </div>
            <div>
              <dt>{{ d.author }}</dt>
              <dd>{{ character.manifest.author }}</dd>
            </div>
            <div>
              <dt>{{ d.license }}</dt>
              <dd>{{ character.manifest.license }}</dd>
            </div>
          </dl>
        </div>
        <p v-if="replacing && character" class="replace" data-testid="character-import-replace">
          {{ d.replaceQuestion(replacedName, character.manifest.id) }}
        </p>
      </div>

      <div class="dialog-actions">
        <button
          ref="cancelButton"
          type="button"
          class="btn btn-ghost"
          data-testid="character-import-cancel"
          @click="emit('close')"
        >
          {{ rejected ? t.common.close : t.common.cancel }}
        </button>
        <button
          v-if="character && !rejected"
          type="button"
          class="btn btn-primary"
          data-testid="character-import-confirm"
          @click="confirm"
        >
          {{ replacing ? d.replace : d.confirm }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.character-import {
  width: min(30rem, calc(100vw - 2 * var(--sp-4)));
}
.body {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.body p {
  margin: 0;
}
.preview {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-4);
}
.stage {
  display: grid;
  flex: none;
  place-items: center;
  width: 10rem;
  height: 10rem;
  margin-inline: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
}
.facts {
  display: grid;
  flex: 1 1 12rem;
  gap: var(--sp-2);
  min-width: 0;
  margin: 0;
}
.facts div {
  display: grid;
  grid-template-columns: 6.5rem 1fr;
  gap: var(--sp-2);
  align-items: baseline;
}
.facts dt {
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.facts dd {
  margin: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.replace {
  padding: var(--sp-3);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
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
  font-size: var(--fs-sm);
}
</style>
