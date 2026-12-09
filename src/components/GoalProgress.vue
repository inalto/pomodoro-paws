<!-- Today's pomodoros against the goal: little tomatoes for small goals, a slim bar for large
     ones. The whole strip is one button that opens the goal editor. -->
<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/i18n';

const props = withDefaults(defineProps<{
  pomodoros: number;
  goal: number | null;
  /** A slimmer strip (smaller tomatoes, tighter padding) for places where height is short. */
  compact?: boolean;
}>(), { compact: false });

const emit = defineEmits<{ edit: [] }>();

/** Above this many, tomatoes would wrap over several rows: a bar reads better. */
const MAX_TOMATOES = 12;

const reached = computed(() => props.goal !== null && props.pomodoros >= props.goal);
const text = computed(() =>
  (props.goal === null ? t.timer.goal.noGoal(props.pomodoros) : t.timer.goal.progress(props.pomodoros, props.goal)));
const action = computed(() => (props.goal === null ? t.timer.goal.setGoal : t.timer.goal.change));
const ratio = computed(() =>
  (props.goal === null || props.goal <= 0 ? 0 : Math.min(1, Math.max(0, props.pomodoros / props.goal))));
</script>

<template>
  <button
    type="button"
    class="goal"
    :class="{ 'is-reached': reached, 'is-compact': compact }"
    data-test="goal-progress"
    @click="emit('edit')"
  >
    <span v-if="goal !== null && goal <= MAX_TOMATOES" class="tomatoes" aria-hidden="true" data-test="goal-tomatoes">
      <svg
        v-for="n in goal"
        :key="n"
        class="tomato"
        :class="{ 'is-done': n <= pomodoros }"
        viewBox="0 0 24 24"
        focusable="false"
      >
        <circle class="body" cx="12" cy="14" r="7.5" />
        <path class="leaf" d="M12 7.2 8.6 5.4M12 7.2l3.4-1.8M12 7.2V3.6" />
      </svg>
    </span>
    <span v-else-if="goal !== null" class="bar" aria-hidden="true" data-test="goal-bar">
      <span class="bar-fill" :style="{ width: `${ratio * 100}%` }" />
    </span>

    <span class="line">
      <span class="text" data-test="goal-text">
        <template v-if="reached">
          <svg class="check" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5.5 12.5 4.2 4.2 8.8-9.2" /></svg>
          {{ t.timer.goal.reached }} ·
        </template>
        {{ text }}
      </span>
      <span class="action">{{ action }}</span>
    </span>
  </button>
</template>

<style scoped>
.goal {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-2);
  width: 100%;
  min-height: var(--tap);
  margin: 0;
  padding: var(--sp-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  text-align: center;
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease), transform var(--dur-fast) var(--ease);
}
.goal:hover { border-color: var(--border-strong); }
.goal:active { transform: scale(0.99); }
:root[data-motion='reduced'] .goal:active { transform: none; }

.tomatoes {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.15rem;
}
.tomato {
  width: 1.5rem;
  height: 1.5rem;
  fill: none;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.tomato .body { stroke: var(--border-strong); }
.tomato .leaf { stroke: var(--border-strong); }
.tomato.is-done .body {
  fill: var(--tomato);
  stroke: var(--tomato);
}
.tomato.is-done .leaf { stroke: var(--tomato-leaf); }

.bar {
  display: block;
  width: min(100%, 16rem);
  height: 0.5rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: var(--surface);
  overflow: hidden;
}
.bar-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--tomato);
  transition: width var(--dur) var(--ease);
}

.line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: var(--sp-1) var(--sp-3);
  font-size: var(--fs-sm);
  line-height: 1.35;
}
.text { font-weight: 700; }
.action {
  color: var(--text-muted);
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 0.18em;
}
.goal.is-compact {
  gap: 0.125rem;
  padding: var(--sp-1) var(--sp-3);
}
.is-compact .tomatoes { gap: 0.1rem; }
.is-compact .tomato {
  width: 1.125rem;
  height: 1.125rem;
}
.is-compact .bar { height: 0.375rem; }
/* On the narrowest phones the two texts would take a line each: the hint to tap goes out of
   sight there (the strip is still a button, and still named in full for a screen reader). */
@media (max-width: 21.9375rem) {
  .is-compact .action {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}

.check {
  width: 1em;
  height: 1em;
  vertical-align: -0.12em;
  fill: none;
  stroke: var(--success);
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Windows contrast themes: done and to-do must still differ, so the fills use system colours. */
@media (forced-colors: active) {
  .tomato .body,
  .tomato .leaf { stroke: CanvasText; }
  .tomato.is-done .body {
    fill: Highlight;
    stroke: Highlight;
  }
  .tomato.is-done .leaf { stroke: CanvasText; }
  .bar {
    forced-color-adjust: none;
    border-color: CanvasText;
    background: Canvas;
  }
  .bar-fill { background: Highlight; }
  .check { stroke: CanvasText; }
}
</style>
