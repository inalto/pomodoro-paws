<!-- Shown when a phase has just ended and the next one is waiting. It only says so: the next step
     is taken with the timer buttons right below (Start, Salta), which are always the same. -->
<script setup lang="ts">
import { t } from '@/i18n';
import type { Phase } from '@/types';

defineProps<{
  /** The phase that has just ended. */
  completed: Phase;
  /** Length of the phase that comes next, in minutes. */
  nextMinutes: number;
}>();

const emit = defineEmits<{ dismiss: [] }>();
</script>

<template>
  <section class="done" :aria-label="t.timer.done.region" data-test="done-banner">
    <p class="message" role="status" data-test="done-message">
      {{ completed === 'focus' ? t.timer.done.afterFocus(nextMinutes) : t.timer.done.afterBreak }}
    </p>
    <button
      type="button"
      class="btn btn-icon btn-ghost close"
      data-test="done-dismiss"
      :aria-label="t.timer.done.dismiss"
      :title="t.timer.done.dismiss"
      @click="emit('dismiss')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M7 7l10 10M17 7 7 17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
      </svg>
    </button>
  </section>
</template>

<style scoped>
.done {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--sp-1);
  padding: 0 var(--sp-1) 0 var(--sp-3);
  border: 1px solid var(--accent);
  border-radius: var(--radius-md);
  background: var(--accent-soft);
  color: var(--text);
  animation: done-in var(--dur) var(--ease);
}

.message {
  margin: 0;
  padding-block: var(--sp-1);
  font-weight: 700;
  line-height: 1.3;
}

@keyframes done-in {
  from { opacity: 0; transform: translateY(0.4rem); }
  to { opacity: 1; transform: none; }
}
</style>
