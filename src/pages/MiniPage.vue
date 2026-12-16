<!-- The mini view: a small square with only the character and the time. It is the whole content of the
     always-on-top Tauri "mini" window (route #/mini) and of the browser Picture-in-Picture window. -->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import CharacterView from '@/components/CharacterView.vue';
import { formatClock } from '@/format';
import { t } from '@/i18n';
import { closeMini } from '@/mini';
import { app, pause, progress, resume, start } from '@/stores/app';
import { getBackground } from '@/backgrounds';
import { isDark } from '@/composables/useTheme';
import { miniOpacityHere, surfaceOpacity } from '@/translucency';
import type { CharacterState } from '@/types';

const props = withDefaults(defineProps<{
  /** True inside a browser Picture-in-Picture window (opaque page instead of a transparent one). */
  pip?: boolean;
}>(), { pip: false });

const ROOT_CLASS = 'pk-mini-root';
const PIP_CLASS = 'pk-mini-pip';
/** Character size as a share of the shorter window side (96 px in the 180 px window). */
const CHARACTER_SHARE = 96 / 180;

const root = ref<HTMLElement | null>(null);
const hovered = ref(false);
const focused = ref(false);
const characterSize = ref(96);
const errorMessage = ref('');

let view: Window | null = null;
let errorTimer: ReturnType<typeof setTimeout> | undefined;
let leaving = false;

/** The panel is painted with the page background chosen in Personalizza, the same drawing and tint
 *  as the main window (its thumbnail version where the full one would not fit a small square).
 *  Every background keeps the page text AA on top of it (src/backgrounds.ts). */
const backdrop = computed(() => {
  const background = getBackground(app.prefs.background.id);
  const tint = app.prefs.background.color ?? background.color;
  return (background.preview ?? background.css)(tint, isDark.value);
});

/** Panel opacity (Personalizza → Trasparenza): 100 = opaque. Below that the time and the phase get
 *  a plate of at least SURFACE_FLOOR, so they stay AA over any desktop. Plain numbers (0 … 1) for
 *  CSS `opacity`, which every WebKit the mini window can run in understands. */
const panel = computed(() => miniOpacityHere(props.pip));
const panelStyle = computed(() => (panel.value < 100
  ? { '--pk-panel': String(panel.value / 100), '--pk-readout': String(surfaceOpacity(panel.value) / 100) }
  : undefined));

const status = computed(() => app.timer.status);
const clock = computed(() => formatClock(app.remainingMs));
const fraction = computed(() => Math.min(1, Math.max(0, progress.value)));
const dash = computed(() => `${Number(fraction.value.toFixed(4))} 1`);

const characterState = computed<CharacterState>(() => {
  if (status.value !== 'running') return 'idle';
  return app.timer.phase === 'focus' ? 'focus' : 'break';
});

const phaseLabel = computed(() => {
  if (errorMessage.value) return errorMessage.value;
  return status.value === 'paused' ? t.mini.paused : t.common.phase[app.timer.phase];
});

const toggleLabel = computed(() => {
  if (status.value === 'running') return t.mini.pause;
  return status.value === 'paused' ? t.mini.resume : t.mini.start;
});

function showError(): void {
  errorMessage.value = t.mini.errorAction;
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => { errorMessage.value = ''; }, 3000);
}

async function toggle(): Promise<void> {
  try {
    if (status.value === 'running') await pause();
    else if (status.value === 'paused') await resume();
    else await start();
  } catch {
    showError();
  }
}

async function expand(): Promise<void> {
  if (leaving) return;
  leaving = true;
  try {
    await closeMini();
  } catch {
    showError();
  } finally {
    // The Tauri mini window is only hidden, not destroyed: be ready for the next time.
    setTimeout(() => { leaving = false; }, 400);
  }
}

/** Show the buttons for keyboard focus only: a mouse click on a button must not pin them open. */
function onFocusIn(event: FocusEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  try {
    focused.value = target.matches(':focus-visible');
  } catch {
    focused.value = true; // engine without :focus-visible
  }
}

function onButton(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button') !== null;
}

/** The second press of a double-click. Handled here too because a native window drag, started by the
    first press, can swallow the `dblclick` event. */
function onMouseDown(event: MouseEvent): void {
  if (event.button === 0 && event.detail === 2 && !onButton(event.target)) void expand();
}

function onDoubleClick(event: MouseEvent): void {
  if (!onButton(event.target)) void expand();
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    void expand();
    return;
  }
  // On a focused button Space and Enter already do the button's own job.
  if ((event.key === ' ' || event.code === 'Space') && !event.repeat && !onButton(event.target)) {
    event.preventDefault();
    void toggle();
  }
}

function measure(): void {
  if (!view) return;
  const side = Math.min(view.innerWidth, view.innerHeight);
  if (side > 0) characterSize.value = Math.max(40, Math.round(side * CHARACTER_SHARE));
}

onMounted(() => {
  // Inside Picture-in-Picture the component lives in another document: always use its own.
  const doc = root.value?.ownerDocument ?? document;
  view = doc.defaultView;
  doc.documentElement.classList.add(ROOT_CLASS);
  if (props.pip) doc.documentElement.classList.add(PIP_CLASS);
  view?.addEventListener('keydown', onKeyDown);
  view?.addEventListener('resize', measure);
  measure();
});

onBeforeUnmount(() => {
  const doc = root.value?.ownerDocument ?? document;
  doc.documentElement.classList.remove(ROOT_CLASS, PIP_CLASS);
  view?.removeEventListener('keydown', onKeyDown);
  view?.removeEventListener('resize', measure);
  clearTimeout(errorTimer);
});
</script>

<template>
  <main ref="root" class="mini" :aria-label="t.mini.label">
    <div
      class="mini-card"
      :class="{ 'is-active': hovered || focused, 'is-paused': status === 'paused', 'is-translucent': panel < 100 }"
      :style="panelStyle"
      data-test="mini-card"
      data-tauri-drag-region="deep"
      @mouseenter="hovered = true"
      @mouseleave="hovered = false"
      @focusin="onFocusIn"
      @focusout="focused = false"
      @mousedown="onMouseDown"
      @dblclick="onDoubleClick"
    >
      <div class="mini-panel" :style="backdrop" data-test="mini-panel" aria-hidden="true" />

      <svg class="mini-ring" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <rect class="mini-ring-track" x="2.5" y="2.5" width="95" height="95" rx="13.5" />
        <rect
          class="mini-ring-value"
          data-test="mini-progress"
          x="2.5" y="2.5" width="95" height="95" rx="13.5"
          pathLength="1"
          :stroke-dasharray="dash"
        />
      </svg>

      <div class="mini-character" data-tauri-drag-region>
        <CharacterView :config="app.prefs.character" :state="characterState" :size="characterSize" interactive />
      </div>

      <div class="mini-readout" data-test="mini-readout" data-tauri-drag-region>
        <div class="mini-time" role="timer" :aria-label="t.mini.timeLeft(clock)" data-test="mini-time" data-tauri-drag-region>{{ clock }}</div>

        <div class="mini-phase" role="status" data-test="mini-phase" data-tauri-drag-region>
          <svg
            v-if="status === 'paused'"
            class="mini-phase-glyph"
            data-test="mini-paused-glyph"
            viewBox="0 0 12 12"
            aria-hidden="true"
            focusable="false"
          >
            <rect x="2" y="1.5" width="3" height="9" rx="1" />
            <rect x="7" y="1.5" width="3" height="9" rx="1" />
          </svg>
          <span v-else class="mini-phase-dot" aria-hidden="true" />
          {{ phaseLabel }}
        </div>
      </div>

      <div class="mini-controls" role="group" :aria-label="t.mini.controls">
        <button type="button" class="mini-btn" data-test="mini-toggle" :aria-label="toggleLabel" :title="toggleLabel" @click="toggle">
          <svg v-if="status === 'running'" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <rect x="6" y="5" width="4.5" height="14" rx="1.5" />
            <rect x="13.5" y="5" width="4.5" height="14" rx="1.5" />
          </svg>
          <svg v-else viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M8.5 5.6v12.8a1 1 0 0 0 1.52.86l10.3-6.4a1 1 0 0 0 0-1.72L10.02 4.74A1 1 0 0 0 8.5 5.6z" />
          </svg>
        </button>
        <button type="button" class="mini-btn" data-test="mini-expand" :aria-label="t.mini.expand" :title="t.mini.expand" @click="expand">
          <svg class="mini-btn-line" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M14 5h5v5M19 5l-6 6M10 19H5v-5M5 19l6-6" />
          </svg>
        </button>
      </div>
    </div>
  </main>
</template>

<!-- Page-level rules: the mini window is transparent around the card and never scrolls. -->
<style>
html.pk-mini-root,
html.pk-mini-root body {
  margin: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: transparent !important;
}
html.pk-mini-root #app,
html.pk-mini-root #pk-mini-app {
  width: 100%;
  height: 100%;
  background: transparent;
}
/* Picture-in-Picture windows are opaque and not always square: give them the page colour. */
html.pk-mini-pip,
html.pk-mini-pip body {
  background: var(--bg) !important;
}
</style>

<style scoped>
.mini {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  min-height: 100vh;
  min-height: 100dvh;
  margin: 0;
  font-family: var(--font);
  color: var(--text);
  user-select: none;
  -webkit-user-select: none;
}

.mini-card {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.6vmin;
  width: 100vmin;
  height: 100vmin;
  /* The edge belongs to the panel layer below; the padding makes room for its pixel. */
  padding: calc(6vmin + 1px) calc(5vmin + 1px) calc(5vmin + 1px);
  border-radius: 15.5vmin;
  background: transparent;
  overflow: hidden;
  cursor: grab;
  z-index: 0; /* a stacking context of its own: the panel layer stays under the content */
}
.mini-card:active { cursor: grabbing; }
/* The square and its edge: a layer of their own under everything else, painted with the chosen page
   background (inline, from src/backgrounds.ts) over the surface colour. When the panel is
   see-through only this layer fades, with `opacity` (a plain number in --pk-panel). Not with
   color-mix(): the mini window runs in the system WebKit on macOS and Linux, and where that is
   older than color-mix() a background made with it would be dropped altogether. If the number is
   missing, `opacity` stays 1: the panel is opaque, never gone. */
.mini-panel {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: -1;
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: inherit;
  background-color: var(--surface);
  opacity: var(--pk-panel, 1);
  pointer-events: none;
}
.is-translucent .mini-readout::before {
  content: '';
  position: absolute;
  z-index: -1;
  box-sizing: border-box;
  background: var(--surface);
  pointer-events: none;
}

/* Time and phase. In a see-through panel they get a plate at least SURFACE_FLOOR opaque (the number
   in --pk-readout), wider than they are, without moving them: the layout is the same as on the
   opaque panel. */
.mini-readout {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6vmin;
  max-width: 100%;
}
.is-translucent .mini-readout {
  position: relative;
  z-index: 0;
}
.is-translucent .mini-readout::before {
  top: -3vmin;
  right: -3vmin;
  bottom: -3vmin;
  left: -3vmin;
  border-radius: 7vmin;
  opacity: var(--pk-readout);
}

.mini-ring {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  fill: none;
}
.mini-ring-track { stroke: var(--accent-soft); stroke-width: 2.4; }
.mini-ring-value {
  stroke: var(--accent);
  stroke-width: 2.4;
  stroke-linecap: round;
  transition: stroke-dasharray var(--dur) linear, stroke var(--dur) var(--ease);
}
.is-paused .mini-ring-value { stroke-opacity: 0.55; }

/* The artwork is many small SVG nodes: let presses fall through to the card so the whole square drags. */
.mini-character {
  display: grid;
  place-items: center;
  flex: 0 1 auto;
  min-height: 0;
  line-height: 0;
  pointer-events: none;
}

.mini-time {
  font-size: 17vmin;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.01em;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
}

.mini-phase {
  display: inline-flex;
  align-items: center;
  gap: 1.6vmin;
  max-width: 100%;
  font-size: max(10px, 6.2vmin);
  font-weight: 600;
  line-height: 1.15;
  color: var(--text-muted);
  white-space: nowrap;
}
.mini-phase-dot {
  width: 3.6vmin;
  height: 3.6vmin;
  border-radius: 50%;
  background: var(--accent);
  flex: none;
  pointer-events: none;
}
.mini-phase-glyph {
  width: 5.5vmin;
  height: 5.5vmin;
  fill: currentColor;
  flex: none;
  pointer-events: none;
}

.mini-controls {
  position: absolute;
  top: 4.5vmin;
  left: 4.5vmin;
  right: 4.5vmin;
  display: flex;
  justify-content: space-between;
  pointer-events: none; /* the gap between the two buttons keeps dragging the window */
  opacity: 0;
  transition: opacity var(--dur) var(--ease);
}
.is-active .mini-controls,
.mini-controls:has(:focus-visible) { opacity: 1; }

.mini-btn {
  display: grid;
  place-items: center;
  box-sizing: border-box;
  width: max(var(--tap), 24vmin);
  height: max(var(--tap), 24vmin);
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--surface-2);
  color: var(--text);
  cursor: pointer;
  pointer-events: auto;
  transition: background var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease);
}
.mini-btn:hover { background: var(--accent-fill); color: var(--on-accent-fill); border-color: var(--accent-fill); }
.mini-btn:focus-visible { outline: none; box-shadow: var(--focus-ring); }
.mini-btn svg { width: 45%; height: 45%; fill: currentColor; pointer-events: none; }
.mini-btn .mini-btn-line {
  fill: none;
  stroke: currentColor;
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (forced-colors: active) {
  /* High contrast themes choose their own colours: never let the desktop through behind the text. */
  .mini-panel { opacity: 1; background: Canvas !important; }
  .is-translucent .mini-readout::before { opacity: 1; }
  .mini-ring-value { stroke: Highlight; }
  .mini-btn:focus-visible { outline: 2px solid Highlight; outline-offset: 2px; }
}
</style>
