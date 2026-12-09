// The tab title: the countdown first ("24:59 · Focus — …" while a session is running,
// "⏸ 12:00 · Focus — …" while paused), then the page the user is on ("Impostazioni — <app name>").
// The Timer page is the app itself: there the title ends with the plain app name.
import { computed, getCurrentScope, hasInjectionContext, inject, onScopeDispose, watch } from 'vue';
import type { ComputedRef } from 'vue';
import { routeLocationKey } from 'vue-router';
import { APP_NAME } from '@/config';
import { formatClock } from '@/format';
import { t } from '@/i18n';
import { app } from '@/stores/app';

export const PAUSED_PREFIX = '⏸ ';

/** The name of a page for the title, from the name of its route; nothing for the Timer (the
 *  home page) and for the mini window, whose title is the countdown alone. */
export function pageTitle(routeName: unknown): string | undefined {
  if (typeof routeName !== 'string' || routeName === 'timer' || routeName === 'mini') return undefined;
  const names: Record<string, string | undefined> = t.common.nav;
  return Object.hasOwn(names, routeName) && routeName !== 'label' ? names[routeName] : undefined;
}

/** The title for the current timer state, on the page with the given name (none: the Timer). */
export function currentTitle(page?: string): string {
  const { status, phase } = app.timer;
  const place = page ? `${page} — ${APP_NAME}` : APP_NAME;
  if (status === 'idle') return place;
  const title = `${formatClock(app.remainingMs)} · ${t.common.phase[phase]} — ${place}`;
  return status === 'paused' ? PAUSED_PREFIX + title : title;
}

/** Keep `document.title` in sync with the timer and the page. Call once, from the app shell. */
export function useDocumentTitle(): ComputedRef<string> {
  // Outside a component, or in an app without a router, there is no page to name.
  const route = hasInjectionContext() ? inject(routeLocationKey, null) : null;
  const title = computed(() => currentTitle(pageTitle(route?.name)));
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
