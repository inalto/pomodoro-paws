<!-- The countdown: a large tabular mm:ss inside a progress ring in the colour of the phase.
     The visible time changes every second, so it is not a live region; a separate polite one
     speaks only when the phase changes and near the end of a running phase: when five minutes
     are left, and when one is. (Once a minute, for 25 minutes, was an interruption to the very
     work the timer is there to protect.) -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { formatClock } from '@/format';
import { t } from '@/i18n';
import type { Phase, TimerStatus } from '@/types';

const props = defineProps<{
  remainingMs: number;
  /** 0..1 of the phase that has elapsed. */
  progress: number;
  phase: Phase;
  status: TimerStatus;
}>();

const clock = computed(() => formatClock(props.remainingMs));
const fraction = computed(() => Math.min(1, Math.max(0, Number.isFinite(props.progress) ? props.progress : 0)));
const dash = computed(() => `${Number(fraction.value.toFixed(4))} 1`);
const phaseLabel = computed(() => t.common.phase[props.phase]);
const caption = computed(() => (props.status === 'paused' ? t.timer.dial.paused : phaseLabel.value));

/** Minutes shown by the clock, rounded up: it drops exactly when the display reaches mm:00. */
const wholeMinutes = computed(() => Math.ceil(Math.max(0, Math.ceil(props.remainingMs / 1000)) / 60));

const announcement = ref('');

/** The minutes at which a running countdown speaks. */
const ANNOUNCE_AT = [5, 1] as const;

/** True when the countdown has just reached, or jumped past (a sleeping tab), one of those marks. */
function crossed(before: number, now: number): boolean {
  return ANNOUNCE_AT.some((mark) => before > mark && now <= mark);
}

watch(
  () => [props.phase, wholeMinutes.value, props.status] as const,
  ([phase, minutes, status], [oldPhase, oldMinutes, oldStatus]) => {
    if (phase !== oldPhase) {
      announcement.value = t.timer.dial.phaseChanged(t.common.phase[phase], minutes);
    } else if (status === 'idle' && oldStatus !== 'idle') {
      // After a reset the same minute can come round again: an unchanged text would not be spoken.
      announcement.value = '';
    } else if (status === 'running' && minutes >= 1 && crossed(oldMinutes, minutes)) {
      announcement.value = t.timer.dial.minutesLeft(minutes);
    }
  },
);
</script>

<template>
  <div class="dial-wrap">
    <div
      class="dial"
      role="timer"
      aria-live="off"
      :aria-label="t.timer.dial.label(phaseLabel)"
      :data-phase="phase"
      :data-status="status"
      :data-long="clock.length > 5 ? '' : undefined"
      data-test="timer-dial"
    >
      <svg class="ring" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
        <circle class="ring-track" cx="60" cy="60" r="54" />
        <circle
          v-if="fraction > 0"
          class="ring-value"
          cx="60"
          cy="60"
          r="54"
          pathLength="1"
          :stroke-dasharray="dash"
          transform="rotate(-90 60 60)"
          data-test="timer-ring"
        />
      </svg>
      <div class="readout chrome">
        <span class="time tnum" data-test="timer-time">{{ clock }}</span>
        <span class="caption" data-test="timer-caption">{{ caption }}</span>
      </div>
    </div>
    <p class="sr-only" aria-live="polite" aria-atomic="true" data-test="timer-announce">{{ announcement }}</p>
  </div>
</template>

<style scoped>
.dial-wrap {
  display: flex;
  justify-content: center;
  min-width: 0;
}

/* The dial is sized in rem (so it grows with the text), capped by the column and by the window
   height (so the Start button stays in view on a phone). The time is sized from the dial itself,
   so it can never spill out of the ring. */
.dial {
  position: relative;
  display: grid;
  place-items: center;
  /* --dial-max comes from the page that lays the dial out; alone, a quarter of the window. */
  width: min(100%, var(--dial-max, min(20rem, 26vh)));
  min-width: min(100%, 8.5rem);
  aspect-ratio: 1;
  container-type: inline-size;
  --dial: var(--focus-accent);
  --dial-soft: var(--focus-soft);
}
.dial[data-phase='short_break'] { --dial: var(--short-accent); --dial-soft: var(--short-soft); }
.dial[data-phase='long_break'] { --dial: var(--long-accent); --dial-soft: var(--long-soft); }

.ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  fill: none;
}
.ring-track {
  stroke: var(--dial-soft);
  stroke-width: 7;
}
.ring-value {
  stroke: var(--dial);
  stroke-width: 7;
  stroke-linecap: round;
  transition: stroke-dasharray var(--dur) linear, stroke var(--dur) var(--ease), stroke-opacity var(--dur) var(--ease);
}
.dial[data-status='paused'] .ring-value { stroke-opacity: 0.5; }

.readout {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.2em;
  max-width: 82%;
  text-align: center;
}

.time {
  color: var(--text);
  font-size: 3.5rem;
  font-size: min(var(--fs-timer), 25cqi);
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.01em;
  white-space: nowrap;
}
/* Sessions of 100 minutes or more need a sixth glyph. */
.dial[data-long] .time {
  font-size: 2.75rem;
  font-size: min(var(--fs-timer), 20cqi);
}

.caption {
  color: var(--dial);
  font-size: var(--fs-sm);
  font-size: clamp(0.75rem, 6cqi, 1.125rem);
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

@media (forced-colors: active) {
  .ring-track { stroke: GrayText; }
  .ring-value { stroke: Highlight; }
}
</style>
