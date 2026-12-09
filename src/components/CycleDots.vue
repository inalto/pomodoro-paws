<!-- Focus sessions completed in the current cycle, out of the number that leads to a long break. -->
<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/i18n';

const props = defineProps<{
  /** Focus sessions completed in this cycle. */
  done: number;
  /** Focus sessions before a long break. */
  total: number;
}>();

const total = computed(() => Math.max(1, Math.round(props.total) || 1));
const done = computed(() => Math.min(total.value, Math.max(0, Math.round(props.done) || 0)));
</script>

<template>
  <div class="cycle" role="img" :aria-label="t.timer.cycle.label(done, total)" data-test="cycle-dots">
    <span v-for="n in total" :key="n" class="dot" :class="{ 'is-done': n <= done }" />
  </div>
</template>

<style scoped>
.cycle {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--sp-2);
}
/* Done and to-do differ by fill, not only by colour. */
.dot {
  width: 0.75rem;
  height: 0.75rem;
  border: 2px solid var(--border-strong);
  border-radius: 50%;
  background: transparent;
  transition: background-color var(--dur) var(--ease), border-color var(--dur) var(--ease);
}
.dot.is-done {
  border-color: var(--focus-accent);
  background: var(--focus-accent);
}

/* Windows contrast themes: backgrounds are replaced there, so the fill is drawn with a system colour. */
@media (forced-colors: active) {
  .dot {
    forced-color-adjust: none;
    border-color: CanvasText;
    background: Canvas;
  }
  .dot.is-done {
    border-color: CanvasText;
    background: CanvasText;
  }
}
</style>
