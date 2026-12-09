<!-- The timer buttons: one large primary action that follows the state (Start / Pausa / Riprendi),
     then Reset, Salta and, where it exists, the mini view. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { t } from '@/i18n';
import type { Phase, TimerStatus } from '@/types';

const props = withDefaults(defineProps<{
  status: TimerStatus;
  phase: Phase;
  /** Show the button that opens the mini view. */
  mini?: boolean;
}>(), { mini: false });

const emit = defineEmits<{ start: []; pause: []; resume: []; reset: []; skip: []; mini: [] }>();

const primaryLabel = computed(() => {
  if (props.status === 'running') return t.timer.controls.pause;
  return props.status === 'paused' ? t.timer.controls.resume : t.timer.controls.start;
});

// The button always reads "Salta", so the row keeps its width (and fits a phone) in every phase;
// on a break its full name, "Salta la pausa", is the accessible name and the tooltip.
const skipName = computed(() => (props.phase === 'focus' ? undefined : t.timer.controls.skipBreak));

const primary = ref<HTMLButtonElement | null>(null);

/** Put the keyboard on the main button (after a dialog or a field that was in the way has gone). */
function focusPrimary(): void {
  primary.value?.focus();
}

defineExpose({ focusPrimary });

function onPrimary(): void {
  if (props.status === 'running') emit('pause');
  else if (props.status === 'paused') emit('resume');
  else emit('start');
}
</script>

<template>
  <div class="controls" role="group" :aria-label="t.timer.controls.group">
    <button ref="primary" type="button" class="btn btn-primary primary" data-test="timer-primary" @click="onPrimary">
      <svg v-if="status === 'running'" class="glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <rect x="6" y="5" width="4.5" height="14" rx="1.5" />
        <rect x="13.5" y="5" width="4.5" height="14" rx="1.5" />
      </svg>
      <svg v-else class="glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M8.5 5.6v12.8a1 1 0 0 0 1.52.86l10.3-6.4a1 1 0 0 0 0-1.72L10.02 4.74A1 1 0 0 0 8.5 5.6z" />
      </svg>
      <span>{{ primaryLabel }}</span>
    </button>

    <div class="secondary">
      <button type="button" class="btn btn-ghost" data-test="timer-reset" @click="emit('reset')">
        <svg class="line" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M5 12a7 7 0 1 0 2.2-5.1M5 4.5v3.2h3.2" />
        </svg>
        <span>{{ t.timer.controls.reset }}</span>
      </button>
      <button
        type="button"
        class="btn btn-ghost"
        data-test="timer-skip"
        :aria-label="skipName"
        :title="skipName"
        @click="emit('skip')"
      >
        <svg class="line" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M6 6l8 6-8 6zM18 6v12" />
        </svg>
        <span>{{ t.timer.controls.skip }}</span>
      </button>
      <button
        v-if="mini"
        type="button"
        class="btn btn-icon btn-ghost"
        data-test="timer-mini"
        :aria-label="t.timer.controls.mini"
        :title="t.timer.controls.mini"
        @click="emit('mini')"
      >
        <svg class="line" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
          <rect class="solid" x="12" y="11.5" width="6" height="5" rx="1.2" />
        </svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.controls {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-2);
  min-width: 0;
}

.primary {
  width: min(100%, 18rem);
  min-height: 3.5rem;
  font-size: var(--fs-lg);
  box-shadow: var(--shadow-sm);
}

.secondary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: var(--sp-1) var(--sp-2);
  max-width: 100%;
}
.secondary .btn:not(.btn-icon) { padding-inline: var(--sp-4); }

/* A narrow phone: Reset, Skip and the mini window button stay on one row. */
@media (max-width: 24rem) {
  .secondary { flex-wrap: nowrap; }
  .secondary .btn:not(.btn-icon) { padding-inline: var(--sp-3); }
}

/* A short window: every pixel counts for keeping the whole card in view. */
@media (max-height: 43.75rem) {
  .controls { gap: var(--sp-1); }
  .primary { min-height: 3rem; }
}

.glyph {
  width: 1.5rem;
  height: 1.5rem;
  fill: currentColor;
}
.line {
  width: 1.25rem;
  height: 1.25rem;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.line .solid {
  fill: currentColor;
  stroke: none;
}
</style>
