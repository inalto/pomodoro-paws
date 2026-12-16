<!-- The app shell: starts the store, paints the background, lays out navigation and page, hosts
     toasts and the global keyboard shortcuts. A route with `meta.bare` (the mini window) gets
     none of that: only its own view, on a transparent page. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppNav from '@/components/AppNav.vue';
import BackgroundLayer from '@/components/BackgroundLayer.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import ToastHost from '@/components/ToastHost.vue';
import { connectAudio } from '@/audio';
import { useDocumentTitle } from '@/composables/useDocumentTitle';
import { useNotifications } from '@/composables/useNotifications';
import { useTheme } from '@/composables/useTheme';
import { getBackground } from '@/backgrounds';
import { t } from '@/i18n';
import { notifications as notices } from '@/i18n/it/notifications';
import { miniSupported, openMini } from '@/mini';
import { app, initApp, onEvent, pause, reset, resume, skip, skipDiscardsWork, start } from '@/stores/app';
import { toast } from '@/toast';
import { installUpdates } from '@/updates';
import { useTranslucency } from '@/translucency';
import { useAccent } from '@/accent';

const route = useRoute();
const router = useRouter();

const { isDark } = useTheme();
// The picked accent colour, in the main window and in the mini window alike.
useAccent();
useDocumentTitle();
useNotifications();

/** False until the router has resolved the first route: only then we know if this is the mini window. */
const routeReady = ref(false);
const bare = computed(() => route.meta.bare === true);

watchEffect(() => {
  if (!routeReady.value) return; // until then main.ts has made a first guess from the address
  if (bare.value) document.documentElement.dataset.bare = 'true';
  else delete document.documentElement.dataset.bare;
});

// See-through page background (desktop app on Windows, Personalizza → Sfondo → Trasparenza).
// The mini window fades its own panel instead (MiniPage).
useTranslucency(computed(() => routeReady.value && !bare.value));

/** The flat colour of the page background, for the cover under the status bar (phones). */
const pageBase = computed(() => {
  const background = getBackground(app.prefs.background.id);
  return background.css(app.prefs.background.color ?? background.color, isDark.value)['background-color'];
});

// --- Small helpers ------------------------------------------------------------

/** Run a store action; a failure becomes a toast instead of an unhandled rejection. */
function attempt(action: () => Promise<void>, message: string = t.timer.shell.actionFailed): void {
  action().catch((error: unknown) => {
    console.error('[pk] action failed', error);
    toast(message, 'error');
  });
}

function mainElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('main');
}

/** Move the keyboard to the page content (skip link, and after each navigation). */
function focusMain(): void {
  const main = mainElement();
  if (!main) return;
  main.setAttribute('tabindex', '-1');
  main.focus({ preventScroll: true });
}

function skipToMain(): void {
  focusMain();
  mainElement()?.scrollIntoView?.({ block: 'start' });
}

// --- Storage warning ----------------------------------------------------------

const warningDismissed = ref(false);
const warningText = computed(() => {
  if (warningDismissed.value || app.warning === null) return '';
  return notices.warning(app.warning);
});

// --- Reset (asks first when a session is under way) -----------------------------

const confirmReset = ref(false);

function requestReset(): void {
  if (app.timer.status === 'idle') attempt(reset);
  else confirmReset.value = true;
}

function onResetConfirmed(): void {
  confirmReset.value = false;
  attempt(reset);
}

// --- Skip (asks first only when it would throw away a focus that is well under way) ---

const confirmSkip = ref(false);

function requestSkip(): void {
  if (skipDiscardsWork()) confirmSkip.value = true;
  else attempt(skip);
}

function onSkipConfirmed(): void {
  confirmSkip.value = false;
  attempt(skip);
}

// --- Keyboard shortcuts -------------------------------------------------------

const miniAvailable = miniSupported();
const helpDialog = ref<HTMLDialogElement | null>(null);

function openHelp(): void {
  const el = helpDialog.value;
  if (el && !el.open) el.showModal();
}

function closeHelp(): void {
  const el = helpDialog.value;
  if (el?.open) el.close();
}

function onHelpClick(event: MouseEvent): void {
  if (event.target === helpDialog.value) closeHelp();
}

/** The user is writing or choosing a value: letters belong to the field. */
function isTyping(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image'].includes(el.type);
  }
  const role = el.getAttribute('role');
  return role === 'textbox' || role === 'combobox' || role === 'searchbox' || role === 'spinbutton';
}

/** Space already has a job on every control (press, tick, open…), and a letter typed with the
 *  keyboard on a control (a slider, a button, a link) is not a command for the timer: the
 *  shortcuts work only when the keyboard is on the page itself. */
function onPage(el: Element | null): boolean {
  return el === null || el === document.body || el === document.documentElement || el.tagName === 'MAIN';
}

/** A modal is open, native or not: the page behind it must not react. */
function modalOpen(): boolean {
  return document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]') !== null;
}

function toggleTimer(): void {
  if (app.timer.status === 'running') attempt(pause);
  else if (app.timer.status === 'paused') attempt(resume);
  else attempt(start);
}

function onKeydown(event: KeyboardEvent): void {
  if (bare.value || !app.ready) return;
  // Single-key shortcuts can be turned off (Impostazioni → Aspetto), as WCAG 2.1.4 asks.
  if (!app.prefs.shortcuts) return;
  if (event.defaultPrevented || event.repeat || event.isComposing) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (modalOpen()) return;
  const active = document.activeElement;
  if (isTyping(active)) return;

  // The list of shortcuts opens from every page.
  if (event.key === '?') {
    openHelp();
    event.preventDefault();
    return;
  }

  // The keys that command the timer work where the timer is, and only with the keyboard on the
  // page itself. Anywhere else the event is left alone: Space scrolls, as it always does.
  if (route.name !== 'timer' || !onPage(active)) return;

  if (event.key === ' ' || event.code === 'Space') {
    event.preventDefault(); // no page scroll
    toggleTimer();
    return;
  }
  switch (event.key.toLowerCase()) {
    case 'r':
      requestReset();
      break;
    case 's':
      requestSkip();
      break;
    case 'm':
      if (miniAvailable) attempt(openMini, t.timer.shell.miniFailed);
      break;
    default:
      return;
  }
  event.preventDefault();
}

// --- Phase completed and goal reached: quiet toasts -----------------------------

function onPhaseCompleted(focusEnded: boolean, autoStarted: boolean): void {
  if (autoStarted) {
    toast(focusEnded ? t.timer.done.focusAutoStarted : t.timer.done.breakAutoStarted, 'success');
  } else if (route.name !== 'timer') {
    // On the Timer page the banner proposes the next step; elsewhere a toast says it is waiting.
    toast(focusEnded ? t.timer.done.focusElsewhere : t.timer.done.breakElsewhere, 'success');
  }
}

watch(
  () => ({ date: app.today.date, goal: app.today.goal, pomodoros: app.today.pomodoros }),
  (now, before) => {
    if (bare.value || now.goal === null || now.date === '') return;
    if (now.date !== before.date || now.goal !== before.goal) return;
    if (before.pomodoros < now.goal && now.pomodoros >= now.goal) toast(t.timer.goal.reachedToast, 'success');
  },
);

// --- Lifecycle ----------------------------------------------------------------

let alive = true;
const cleanups: (() => void)[] = [];

/** Everything that belongs to the main window only (the mini window must stay silent). */
function installShell(): void {
  cleanups.push(connectAudio());
  cleanups.push(onEvent((event) => {
    if (event.type === 'phase_completed') onPhaseCompleted(event.phase === 'focus', event.auto_started);
  }));
  window.addEventListener('keydown', onKeydown);
  cleanups.push(() => window.removeEventListener('keydown', onKeydown));
  // The update notice (desktop app only; a no-op elsewhere). Never in the mini window.
  cleanups.push(installUpdates());
  // A new page starts at its top, with the keyboard on its content.
  cleanups.push(router.afterEach(async (to, from) => {
    if (to.name === from.name || to.meta.bare === true) return;
    await nextTick();
    window.scrollTo?.(0, 0);
    document.querySelector('.shell-main')?.scrollTo?.(0, 0);
    focusMain();
  }));
}

onMounted(async () => {
  void initApp(); // never rejects: a failed start is reported in app.fatalError
  await router.isReady();
  if (!alive) return;
  routeReady.value = true;
  if (!bare.value) installShell();
});

onBeforeUnmount(() => {
  alive = false;
  for (const cleanup of cleanups.splice(0)) cleanup();
  delete document.documentElement.dataset.bare;
});
</script>

<template>
  <template v-if="routeReady">
    <RouterView v-if="bare" />

    <template v-else>
      <a class="skip-link" href="#main" @click.prevent="skipToMain">{{ t.timer.shell.skipLink }}</a>

      <BackgroundLayer :dark="isDark" />
      <!-- Phones with content drawn under a see-through status bar (iOS): the page scrolls behind
           this strip instead of under the system clock. Zero pixels high where there is no such bar. -->
      <div class="safe-top" :style="{ backgroundColor: pageBase }" aria-hidden="true" data-test="safe-top" />

      <div class="shell">
        <div class="shell-nav">
          <AppNav>
            <template #end>
              <button
                type="button"
                class="btn btn-icon btn-ghost help-button"
                aria-haspopup="dialog"
                data-test="shortcuts-open"
                :aria-label="t.timer.shortcuts.open"
                :title="t.timer.shortcuts.open"
                @click="openHelp"
              >
                <span aria-hidden="true">?</span>
              </button>
            </template>
          </AppNav>
        </div>

        <div class="shell-main">
          <div v-if="warningText" class="notice" role="status" data-test="storage-warning">
            <p class="notice-text">{{ warningText }}</p>
            <button
              type="button"
              class="btn btn-icon btn-ghost"
              :aria-label="t.timer.shell.dismissWarning"
              :title="t.timer.shell.dismissWarning"
              @click="warningDismissed = true"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M7 7l10 10M17 7 7 17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
            </button>
          </div>

          <main v-if="app.fatalError !== null" id="main" class="page page-narrow boot" data-test="fatal">
            <div class="card stack" role="alert">
              <h1 class="section-title">{{ t.common.errorTitle }}</h1>
              <p>{{ t.timer.shell.fatalHint }}</p>
              <p class="muted detail">{{ app.fatalError }}</p>
              <button type="button" class="btn btn-primary" @click="initApp()">{{ t.timer.shell.retry }}</button>
            </div>
          </main>
          <main v-else-if="!app.ready" id="main" class="page page-narrow boot" aria-busy="true" data-test="loading">
            <p class="loading muted" role="status">{{ t.common.loading }}</p>
          </main>
          <!-- The id lands on the page's root <main>: it is the target of the skip link. -->
          <RouterView v-else id="main" />
        </div>
      </div>

      <ToastHost />

      <ConfirmDialog
        :open="confirmReset"
        :title="t.timer.reset.title"
        :message="t.timer.reset.message"
        :confirm-label="t.timer.reset.confirm"
        :cancel-label="t.timer.reset.cancel"
        danger
        @confirm="onResetConfirmed"
        @cancel="confirmReset = false"
      />

      <ConfirmDialog
        :open="confirmSkip"
        :title="t.timer.skipFocus.title"
        :message="t.timer.skipFocus.message"
        :confirm-label="t.timer.skipFocus.confirm"
        :cancel-label="t.timer.skipFocus.cancel"
        danger
        data-test="skip-confirm"
        @confirm="onSkipConfirmed"
        @cancel="confirmSkip = false"
      />

      <dialog
        ref="helpDialog"
        class="dialog"
        aria-labelledby="pk-shortcuts-title"
        data-test="shortcuts"
        @click="onHelpClick"
      >
        <div class="dialog-body">
          <h2 id="pk-shortcuts-title" class="dialog-title">{{ t.timer.shortcuts.title }}</h2>
          <dl class="keys">
            <div class="key-row">
              <dt><kbd>{{ t.timer.shortcuts.space }}</kbd></dt>
              <dd>{{ t.timer.shortcuts.toggle }}</dd>
            </div>
            <div class="key-row">
              <dt><kbd>R</kbd></dt>
              <dd>{{ t.timer.shortcuts.reset }}</dd>
            </div>
            <div class="key-row">
              <dt><kbd>S</kbd></dt>
              <dd>{{ t.timer.shortcuts.skip }}</dd>
            </div>
            <div v-if="miniAvailable" class="key-row">
              <dt><kbd>M</kbd></dt>
              <dd>{{ t.timer.shortcuts.mini }}</dd>
            </div>
            <div class="key-row">
              <dt><kbd>?</kbd></dt>
              <dd>{{ t.timer.shortcuts.help }}</dd>
            </div>
          </dl>
          <p v-if="app.prefs.shortcuts" class="muted note">{{ t.timer.shortcuts.note }}</p>
          <p v-else class="note off" data-test="shortcuts-off">{{ t.timer.shortcuts.off }}</p>
          <div class="dialog-actions">
            <button type="button" class="btn btn-primary" data-test="shortcuts-close" @click="closeHelp">
              {{ t.common.close }}
            </button>
          </div>
        </div>
      </dialog>
    </template>
  </template>
</template>

<style scoped>
.skip-link {
  position: fixed;
  top: max(var(--sp-2), env(safe-area-inset-top));
  left: max(var(--sp-2), env(safe-area-inset-left));
  z-index: 100;
  display: inline-flex;
  align-items: center;
  min-height: var(--tap);
  padding: var(--sp-2) var(--sp-4);
  border: 2px solid var(--accent);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text);
  font-weight: 700;
  text-decoration: none;
  transform: translateY(-300%);
}
.skip-link:focus { transform: none; }

/* Above the page (z-index 1), below the skip link, toasts and dialogs. */
.safe-top {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 30;
  height: env(safe-area-inset-top, 0px);
  pointer-events: none;
}

/* Phones: page above, tab bar stuck to the bottom (first in the source, so first for the keyboard). */
.shell {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  min-height: 100dvh;
}
.shell-nav {
  order: 2;
  position: sticky;
  bottom: 0;
  z-index: 20;
  min-width: 0;
}
.shell-main {
  order: 1;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  padding-top: env(safe-area-inset-top);
}

/* Phones: the page scrolls in the space above the tab bar, not under it. Nothing ever rests
   behind the bar (not a switch at the end of Impostazioni, not a focused field), at any scroll
   position. Wide screens keep the window scroll: their navigation is a rail beside the page. */
@media (max-width: 55.999em) {
  .shell {
    height: 100vh;
    height: 100dvh;
    min-height: 0;
  }
  .shell-main {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    scroll-padding-bottom: var(--sp-3);
  }
}

/* Wide screens: a side rail, and the page centred in what is left. */
@media (min-width: 56em) {
  .shell { flex-direction: row; }
  .shell-nav {
    order: 0;
    top: 0;
    bottom: auto;
    flex: none;
    align-self: flex-start;
    height: 100vh;
    height: 100dvh;
  }
}

.help-button {
  font-size: var(--fs-lg);
  font-weight: 800;
  color: var(--text-muted);
}

.notice {
  display: flex;
  align-items: flex-start;
  gap: var(--sp-2);
  width: min(100% - 2 * var(--sp-3), 46rem);
  margin: var(--sp-3) auto 0;
  padding: var(--sp-2) var(--sp-2) var(--sp-2) var(--sp-4);
  border: 1px solid var(--danger);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow-sm);
}
.notice-text {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding-block: var(--sp-2);
  font-size: var(--fs-sm);
  line-height: 1.4;
}

.boot {
  display: grid;
  place-items: center;
  margin-block: auto;
}
.detail {
  font-size: var(--fs-sm);
  overflow-wrap: anywhere;
}
/* A quick start shows nothing at all; the word only appears if loading takes a moment. */
.loading {
  margin: 0;
  animation: loading-in 200ms linear 400ms both;
}
@keyframes loading-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

.keys {
  display: grid;
  gap: var(--sp-2);
  margin: 0;
}
.key-row {
  display: grid;
  grid-template-columns: 5.5rem minmax(0, 1fr);
  align-items: center;
  gap: var(--sp-3);
}
.key-row dt,
.key-row dd { margin: 0; }
.note { font-size: var(--fs-sm); }
</style>
