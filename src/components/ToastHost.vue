<!-- Renders the toast queue of src/toast.ts. The live region is always in the page, so screen
     readers announce what is added to it. -->
<script setup lang="ts">
import { t } from '@/i18n';
import { dismissToast, toasts } from '@/toast';
</script>

<template>
  <div class="toasts" role="region" :aria-label="t.timer.toast.region">
    <ul class="list" role="list" aria-live="polite" aria-relevant="additions text" data-test="toast-list">
      <li v-for="item in toasts" :key="item.id" class="toast" :class="`is-${item.kind}`" data-test="toast">
        <svg class="mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="9" />
          <path v-if="item.kind === 'success'" d="m8 12.3 2.7 2.7L16 9.6" />
          <path v-else-if="item.kind === 'error'" d="M12 7.5v5.5M12 16.3v.2" />
          <path v-else d="M12 11v5.5M12 7.7v.2" />
        </svg>
        <p class="message">{{ item.message }}</p>
        <button
          type="button"
          class="btn btn-icon btn-ghost close"
          :aria-label="t.timer.toast.dismiss"
          :title="t.timer.toast.dismiss"
          @click="dismissToast(item.id)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M7 7l10 10M17 7 7 17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
/* Phones: at the top, away from the timer buttons and the tab bar. Wide screens: bottom right. */
.toasts {
  position: fixed;
  z-index: 60;
  left: 0;
  right: 0;
  top: calc(env(safe-area-inset-top) + var(--sp-3));
  display: flex;
  justify-content: center;
  padding: 0 max(var(--sp-3), env(safe-area-inset-right)) 0 max(var(--sp-3), env(safe-area-inset-left));
  pointer-events: none;
}

.list {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  width: min(100%, 26rem);
  margin: 0;
  padding: 0;
  list-style: none;
}

.toast {
  display: flex;
  align-items: center;
  gap: var(--sp-2);
  padding: var(--sp-1) var(--sp-1) var(--sp-1) var(--sp-3);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow-md);
  pointer-events: auto;
  animation: toast-in var(--dur) var(--ease);
}

.mark {
  width: 1.5rem;
  height: 1.5rem;
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.is-success .mark { stroke: var(--success); }
.is-error .mark { stroke: var(--danger); }
.is-error { border-color: var(--danger); }

.message {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding-block: var(--sp-2);
  font-size: var(--fs-sm);
  font-weight: 600;
  line-height: 1.35;
}

.close { color: var(--text-muted); }

@media (min-width: 56em) {
  .toasts {
    top: auto;
    bottom: var(--sp-5);
    justify-content: flex-end;
    padding-right: var(--sp-5);
  }
  .toast { animation-name: toast-up; }
}

@keyframes toast-in {
  from { opacity: 0; transform: translateY(-0.5rem); }
  to { opacity: 1; transform: none; }
}
@keyframes toast-up {
  from { opacity: 0; transform: translateY(0.5rem); }
  to { opacity: 1; transform: none; }
}
</style>
