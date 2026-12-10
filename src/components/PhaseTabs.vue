<!-- Focus / Pausa breve / Pausa lunga as a radio group. The phase can only be changed while the
     timer is idle: otherwise the group is disabled and says why. The explanation is always there
     for assistive technology; on screen it appears as a bubble when the locked tabs are pressed
     or hovered, so nothing moves when a session starts. -->
<script setup lang="ts">
import { onBeforeUnmount, ref, useId, watch } from 'vue';
import { t } from '@/i18n';
import type { Phase } from '@/types';

const props = defineProps<{
  phase: Phase;
  /** A session is running or paused. */
  disabled?: boolean;
}>();

const emit = defineEmits<{ select: [phase: Phase] }>();

const PHASES: Phase[] = ['focus', 'short_break', 'long_break'];
/** How long the explanation stays after a press on the locked tabs. */
const NUDGE_MS = 4000;

const uid = useId();
const hintId = `${uid}-hint`;

const nudged = ref(false);
let nudgeTimer: ReturnType<typeof setTimeout> | undefined;

/** A press on the locked tabs: show why nothing happens. */
function onPress(): void {
  if (!props.disabled) return;
  nudged.value = true;
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => {
    nudged.value = false;
  }, NUDGE_MS);
}

watch(() => props.disabled, () => {
  clearTimeout(nudgeTimer);
  nudged.value = false;
});

onBeforeUnmount(() => clearTimeout(nudgeTimer));
</script>

<template>
  <fieldset
    class="phases"
    role="radiogroup"
    :disabled="disabled"
    :aria-describedby="disabled ? hintId : undefined"
    data-test="phase-tabs"
  >
    <legend class="sr-only">{{ t.timer.phases.legend }}</legend>
    <div class="segments" @click="onPress">
      <label
        v-for="option in PHASES"
        :key="option"
        class="segment"
        :class="{ 'is-selected': option === phase }"
        :data-phase="option"
      >
        <input
          class="sr-only"
          type="radio"
          :name="uid"
          :value="option"
          :checked="option === phase"
          :data-test="`phase-${option}`"
          @change="emit('select', option)"
        />
        <span class="face">{{ t.common.phase[option] }}</span>
      </label>
    </div>
    <p
      v-if="disabled"
      :id="hintId"
      class="hint"
      :class="{ 'is-visible': nudged }"
      data-test="phase-hint"
    >
      {{ t.timer.phases.locked }}
    </p>
  </fieldset>
</template>

<style scoped>
.phases {
  position: relative;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

/* One row of three; with very large text the segments wrap onto rows of their own instead of
   breaking words. */
.segments {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1);
  padding: var(--sp-1);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
}

.segment {
  position: relative;
  display: flex;
  flex: 1 1 4.75rem;
  min-width: 0;
  cursor: pointer;
}
.segment[data-phase='focus'] { --segment: var(--focus-accent); --segment-fill: var(--focus-fill); --on-segment: var(--on-focus-fill); }
.segment[data-phase='short_break'] { --segment: var(--short-accent); --segment-fill: var(--short-fill); --on-segment: var(--on-short-fill); }
.segment[data-phase='long_break'] { --segment: var(--long-accent); --segment-fill: var(--long-fill); --on-segment: var(--on-long-fill); }

.face {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: var(--tap);
  padding: var(--sp-1) var(--sp-1);
  border-radius: calc(var(--radius-md) - var(--sp-1));
  color: var(--text-muted);
  font-size: var(--fs-sm);
  font-weight: 700;
  line-height: 1.15;
  text-align: center;
  overflow-wrap: break-word;
  transition: background-color var(--dur) var(--ease), color var(--dur) var(--ease);
}
.segment:hover .face { color: var(--text); }
.segment.is-selected .face {
  background: var(--segment-fill);
  color: var(--on-segment);
  box-shadow: var(--shadow-sm);
}
.segment input:focus-visible + .face {
  outline: 2px solid transparent;
  box-shadow: 0 0 0 3px var(--surface), 0 0 0 6px var(--segment);
}

.phases:disabled .segment { cursor: not-allowed; }
.phases:disabled .segment:not(.is-selected) .face {
  color: var(--text-muted);
  opacity: 0.6;
}

/* A bubble under the tabs, out of the flow: showing it never moves the page. */
.hint {
  position: absolute;
  z-index: 5;
  top: calc(100% + var(--sp-2));
  left: 0;
  right: 0;
  width: fit-content;
  max-width: 100%;
  margin: 0 auto;
  padding: var(--sp-2) var(--sp-3);
  border-radius: var(--radius-sm);
  background: var(--text);
  color: var(--surface);
  box-shadow: var(--shadow-md);
  font-size: var(--fs-sm);
  font-weight: 600;
  line-height: 1.35;
  text-align: center;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity var(--dur) var(--ease), visibility 0s linear var(--dur);
}
.hint.is-visible {
  opacity: 1;
  visibility: visible;
  transition: opacity var(--dur) var(--ease), visibility 0s;
}
/* With a mouse it also works as a tooltip, after a short rest on the tabs. */
@media (hover: hover) {
  .phases:hover .hint {
    opacity: 1;
    visibility: visible;
    transition: opacity var(--dur) var(--ease) 400ms, visibility 0s linear 400ms;
  }
}

/* Windows contrast themes: the selected phase is marked with system colours. */
@media (forced-colors: active) {
  .segment.is-selected .face {
    forced-color-adjust: none;
    background: Highlight;
    color: HighlightText;
  }
  .segment input:focus-visible + .face {
    outline: 2px solid CanvasText;
    outline-offset: 2px;
  }
}
</style>
