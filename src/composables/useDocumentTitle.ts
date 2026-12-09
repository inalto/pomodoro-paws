// Countdown in the tab title: "24:59 · Focus — <app name>" while a session is running,
// "⏸ 12:00 · Focus — <app name>" while paused, the plain app name when idle.
import { computed, getCurrentScope, onScopeDispose, watch } from 'vue';
import type { ComputedRef } from 'vue';
import { APP_NAME } from '@/config';
import { formatClock } from '@/format';
import { t } from '@/i18n';
import { app } from '@/stores/app';

export const PAUSED_PREFIX = '⏸ ';

/** The title for the current timer state. */
export function currentTitle(): string {
  const { status, phase } = app.timer;
  if (status === 'idle') return APP_NAME;
  const title = `${formatClock(app.remainingMs)} · ${t.common.phase[phase]} — ${APP_NAME}`;
  return status === 'paused' ? PAUSED_PREFIX + title : title;
}

/** Keep `document.title` in sync with the timer. Call once, from the app shell. */
export function useDocumentTitle(): ComputedRef<string> {
  const title = computed(currentTitle);
  // Synchronous: the title matters most when the tab is in the background.
  watch(title, (value) => {
    document.title = value;
  }, { immediate: true, flush: 'sync' });
  if (getCurrentScope()) {
    onScopeDispose(() => {
      document.title = APP_NAME;
    });
  }
  return title;
}
