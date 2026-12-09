<!-- A modal question with two answers, built on the native <dialog>: the platform traps focus,
     makes the rest of the page inert, closes on Esc and gives focus back to where it was.
     Controlled: the parent sets `open` and reacts to `confirm` / `cancel`. -->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { t } from '@/i18n';

const props = withDefaults(defineProps<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** The confirm action destroys something: red button, and Cancel gets the initial focus. */
  danger?: boolean;
}>(), { confirmLabel: undefined, cancelLabel: undefined, danger: false });

const emit = defineEmits<{ confirm: []; cancel: [] }>();

const dialog = ref<HTMLDialogElement | null>(null);
const confirmButton = ref<HTMLButtonElement | null>(null);
const cancelButton = ref<HTMLButtonElement | null>(null);

const uid = useId();
const titleId = `${uid}-title`;
const messageId = `${uid}-message`;

const confirmText = computed(() => props.confirmLabel ?? t.common.confirm);
const cancelText = computed(() => props.cancelLabel ?? t.common.cancel);

function show(): void {
  const el = dialog.value;
  if (!el || el.open) return;
  el.showModal();
  // The safe answer gets the focus: Cancel for destructive questions, Confirm otherwise.
  (props.danger ? cancelButton.value : confirmButton.value)?.focus();
}

function hide(): void {
  const el = dialog.value;
  if (el?.open) el.close();
}

/** Esc (or the Android back gesture): the platform fires `cancel` before closing. */
function onCancel(): void {
  emit('cancel');
}

/** The platform closed the dialog on its own while the parent still wants it open. */
function onClose(): void {
  if (props.open) emit('cancel');
}

/** A click on the scrim lands on the <dialog> itself, never on its padded content. */
function onClick(event: MouseEvent): void {
  if (event.target === dialog.value) emit('cancel');
}

watch(() => props.open, (open) => {
  if (open) show();
  else hide();
});

onMounted(() => {
  if (props.open) show();
});

onBeforeUnmount(hide);
</script>

<template>
  <dialog
    ref="dialog"
    class="dialog confirm"
    :aria-labelledby="titleId"
    :aria-describedby="messageId"
    @cancel.prevent="onCancel"
    @close="onClose"
    @click="onClick"
  >
    <div class="dialog-body">
      <h2 :id="titleId" class="dialog-title">{{ title }}</h2>
      <p :id="messageId" class="confirm-message">{{ message }}</p>
      <div class="dialog-actions">
        <button ref="cancelButton" type="button" class="btn btn-ghost" data-test="confirm-cancel" @click="emit('cancel')">
          {{ cancelText }}
        </button>
        <button
          ref="confirmButton"
          type="button"
          class="btn"
          :class="danger ? 'btn-danger' : 'btn-primary'"
          data-test="confirm-ok"
          @click="emit('confirm')"
        >
          {{ confirmText }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.confirm-message {
  margin: 0;
  color: var(--text-muted);
}
</style>
