<!-- The trim preview (docs/custom-sounds-plan.md, Phase 2): a sound that lasts more than 5 s even
     without its silences is not refused. Its waveform is shown with a 5 s window the user moves,
     with the pointer (on the waveform) or the keyboard (the slider below it: arrows by a tenth of
     a second, Page Up / Page Down by a second, Home / End); the start and end are announced.
     "Ascolta la selezione" plays what would be kept; "Taglia e aggiungi" keeps it.
     Built on the native <dialog>, like ConfirmDialog: the platform traps focus, makes the page
     inert, closes on Esc and gives the focus back. Controlled by the parent (`candidate`). -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { audio } from '@/audio';
import { matchGain, SOUND_RATE, type TrimCandidate } from '@/audio/process';
import { clampStartMs, endMs, maxStartMs, peaks, selection, startAfterKey, startAt, windowMs } from '@/audio/trim';
import { t } from '@/i18n';

const props = defineProps<{
  /** The sound to trim; null: closed. */
  candidate: TrimCandidate | null;
}>();

const emit = defineEmits<{ confirm: [startMs: number]; cancel: [] }>();

const c = t.settings.sound.custom;
const uid = useId();
const titleId = `${uid}-title`;
const messageId = `${uid}-message`;
const sliderId = `${uid}-slider`;
const keysId = `${uid}-keys`;

const dialog = ref<HTMLDialogElement | null>(null);
const slider = ref<HTMLInputElement | null>(null);
const startMs = ref(0);
const dragging = ref(false);

const total = computed(() => props.candidate?.samples.length ?? 0);
const totalMs = computed(() => (total.value * 1000) / SOUND_RATE);
const bars = computed(() => (props.candidate ? peaks(props.candidate.samples) : []));
const maxStart = computed(() => maxStartMs(total.value));
const end = computed(() => endMs(startMs.value, total.value));
const valueText = computed(() => c.trimRange(startMs.value, end.value));
/** The window over the waveform, in the SVG's units (one per bar). */
const windowX = computed(() => (totalMs.value ? (startMs.value / totalMs.value) * bars.value.length : 0));
const windowWidth = computed(() => (totalMs.value ? (windowMs(total.value) / totalMs.value) * bars.value.length : 0));

function setStart(ms: number): void {
  startMs.value = clampStartMs(ms, total.value);
}

function onInput(event: Event): void {
  setStart(Number((event.target as HTMLInputElement).value));
}

/** The slider's own steps would be 10 ms: the keys move by tenths and by seconds instead. */
function onKeydown(event: KeyboardEvent): void {
  const next = startAfterKey(event.key, startMs.value, total.value);
  if (next === null) return;
  event.preventDefault();
  setStart(next);
}

// --- the pointer on the waveform ----------------------------------------------------------

function fractionOf(event: PointerEvent): number {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return box.width > 0 ? (event.clientX - box.left) / box.width : 0;
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return;
  dragging.value = true;
  (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  setStart(startAt(fractionOf(event), total.value));
}

function onPointerMove(event: PointerEvent): void {
  if (dragging.value) setStart(startAt(fractionOf(event), total.value));
}

function onPointerUp(): void {
  dragging.value = false;
}

// --- answers ------------------------------------------------------------------------------

async function listen(): Promise<void> {
  const candidate = props.candidate;
  if (!candidate) return;
  const part = selection(candidate.samples, startMs.value);
  await audio.unlock();
  // Closed while the sound was waking up: nothing to play any more.
  if (props.candidate !== candidate) return;
  // A new press replaces the selection still playing (previewSamples stops it).
  previewed = true;
  await audio.previewSamples(part, SOUND_RATE, matchGain(part, SOUND_RATE));
}

/** True once Ascolta has played something that may still be sounding. */
let previewed = false;

function stopListening(): void {
  if (!previewed) return;
  previewed = false;
  audio.stopPreview();
}

function confirm(): void {
  emit('confirm', startMs.value);
}

/** The platform closed the dialog on its own while the parent still wants it open. */
function onClose(): void {
  if (props.candidate) emit('cancel');
}

async function show(): Promise<void> {
  await nextTick();
  const el = dialog.value;
  if (!el || el.open) return;
  el.showModal();
  slider.value?.focus();
}

watch(
  () => props.candidate,
  (candidate, before) => {
    // Taglia, Annulla, Esc or another file: the selection still playing stops.
    if (before) stopListening();
    if (candidate) {
      startMs.value = 0;
      dragging.value = false;
      void show();
    } else if (dialog.value?.open) {
      dialog.value.close();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  stopListening();
  if (dialog.value?.open) dialog.value.close();
});
</script>

<template>
  <dialog
    ref="dialog"
    class="dialog trim"
    :aria-labelledby="titleId"
    :aria-describedby="messageId"
    data-testid="trim-dialog"
    @cancel.prevent="emit('cancel')"
    @close="onClose"
  >
    <div v-if="candidate" class="dialog-body">
      <h2 :id="titleId" class="dialog-title">{{ c.trimTitle(candidate.name) }}</h2>
      <p :id="messageId" class="trim-message">{{ c.trimMessage(candidate.durationMs) }}</p>

      <!-- The keyboard's way is the slider below: the waveform is for the pointer and the eyes. -->
      <div
        class="trim-wave"
        :class="{ 'trim-dragging': dragging }"
        aria-hidden="true"
        data-testid="trim-wave"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
      >
        <svg :viewBox="`0 0 ${bars.length} 40`" preserveAspectRatio="none" focusable="false">
          <rect class="trim-window" :x="windowX" y="0" :width="windowWidth" height="40" />
          <rect
            v-for="(peak, i) in bars"
            :key="i"
            class="trim-bar"
            :class="{ 'trim-bar-in': i + 0.5 >= windowX && i + 0.5 <= windowX + windowWidth }"
            :x="i + 0.15"
            :y="20 - Math.max(0.5, peak * 19)"
            width="0.7"
            :height="Math.max(1, peak * 38)"
          />
          <rect class="trim-edge" :x="windowX" y="0" width="0.6" height="40" />
          <rect class="trim-edge" :x="Math.max(0, windowX + windowWidth - 0.6)" y="0" width="0.6" height="40" />
        </svg>
      </div>

      <div class="trim-control">
        <label :for="sliderId" class="trim-label">{{ c.trimSlider }}</label>
        <input
          :id="sliderId"
          ref="slider"
          class="trim-range"
          type="range"
          min="0"
          :max="maxStart"
          step="10"
          :value="startMs"
          :aria-valuetext="valueText"
          :aria-describedby="keysId"
          data-testid="trim-slider"
          @input="onInput"
          @keydown="onKeydown"
        />
        <p class="trim-shown" aria-hidden="true" data-testid="trim-shown">{{ c.trimShown(startMs, end) }}</p>
        <p :id="keysId" class="trim-keys">{{ c.trimKeys }}</p>
      </div>

      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost trim-listen" data-testid="trim-listen" @click="listen">{{ c.trimListen }}</button>
        <button type="button" class="btn btn-ghost" data-testid="trim-cancel" @click="emit('cancel')">{{ c.trimCancel }}</button>
        <button type="button" class="btn btn-primary" data-testid="trim-confirm" @click="confirm">{{ c.trimConfirm }}</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.trim {
  width: min(100% - 2rem, 32rem);
}
.trim-message,
.trim-keys {
  margin: 0;
  color: var(--text-muted);
}
.trim-keys {
  font-size: var(--fs-sm);
}
.trim-wave {
  position: relative;
  height: 5rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.trim-dragging {
  cursor: grabbing;
}
.trim-wave svg {
  display: block;
  width: 100%;
  height: 100%;
}
.trim-window {
  fill: var(--accent);
  fill-opacity: 0.18;
}
.trim-edge {
  fill: var(--accent);
}
.trim-bar {
  fill: var(--text-muted);
  opacity: 0.55;
}
.trim-bar-in {
  fill: var(--text);
  opacity: 1;
}
.trim-control {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
}
.trim-label {
  font-weight: 600;
}
.trim-range {
  width: 100%;
}
.trim-shown {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
/* Three buttons: on a narrow screen "Ascolta" takes its own row, the answers share the next. */
@media (max-width: 26em) {
  .trim-listen {
    flex-basis: 100%;
  }
}
</style>
