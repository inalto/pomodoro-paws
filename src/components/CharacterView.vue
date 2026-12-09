<!-- Renders a PKC character inline and drives it with CharacterEngine (docs/character-format.md). -->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { CharacterConfig, CharacterState } from '@/types';
import { CharacterEngine } from '@/characters/engine';
import { ensureCharacter, peekCharacter, type CharacterAsset } from '@/characters/registry';
import { usePaced } from '@/lib/paced';

const props = withDefaults(defineProps<{
  /** Which character and how it is customized. */
  config: CharacterConfig;
  /** What the character is doing. */
  state?: CharacterState;
  /** Rendered width and height in CSS pixels. */
  size?: number;
  /** Eyes follow the pointer. */
  interactive?: boolean;
  /** Accessible name; decorative (aria-hidden) when omitted. */
  label?: string;
  /** A still picture (a thumbnail): no loops, no blink, no pointer tracking, whatever the motion preference. */
  still?: boolean;
  /**
   * Draw this artwork instead of the registry's character for `config.id` (the preview of a
   * character that has not been added yet). It must be sanitized-safe input like any other: the
   * engine sanitizes it again before it touches the page.
   */
  asset?: CharacterAsset;
  /**
   * A still picture is drawn when it is near the screen and its turn comes (a few per frame, see
   * lib/paced.ts); this one skips both and is drawn at once (the thumbnail of the chosen character).
   * Read when the component is created.
   */
  eager?: boolean;
}>(), { state: 'idle', size: 200, interactive: true, label: undefined, still: false, asset: undefined, eager: false });

const host = ref<HTMLElement | null>(null);
let engine: CharacterEngine | null = null;
let observer: MutationObserver | null = null;
/** Id of the character on screen (the registry's fallback when the stored id is unknown). */
const mountedId = ref('');
// A thumbnail costs as much as the main character and a page has dozens of them, most off screen:
// a still picture waits until it is near the viewport, then for its turn.
const deferred = props.still && !props.eager;
const turn = usePaced(!deferred);
const near = ref(!deferred || typeof IntersectionObserver !== 'function');
let watcher: IntersectionObserver | null = null;
const drawable = computed(() => turn.value && near.value);

/**
 * What to draw. The registry is reactive: an added character replaced by a new file is drawn again,
 * and a bundled one whose artwork is still being fetched is drawn when it arrives (until then the
 * box stays empty, at its final size).
 */
const current = computed<CharacterAsset | undefined>(() =>
  drawable.value ? props.asset ?? peekCharacter(props.config.id) : undefined);

watch(
  () => (props.asset || !drawable.value ? '' : props.config.id),
  (id) => {
    if (id && !peekCharacter(id)) void ensureCharacter(id);
  },
  { immediate: true },
);

/** `<html data-motion>` is resolved by the app shell; fall back to the OS setting when it is absent. */
function prefersReducedMotion(): boolean {
  const doc = host.value?.ownerDocument ?? document;
  const motion = doc.documentElement.getAttribute('data-motion') ?? document.documentElement.getAttribute('data-motion');
  if (motion === 'reduced') return true;
  if (motion === 'full') return false;
  const view = doc.defaultView ?? window;
  return typeof view.matchMedia === 'function' && view.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function mount(): void {
  const el = host.value;
  if (!el) return;
  engine?.destroy();
  engine = null;
  const asset = current.value;
  if (!asset) {
    mountedId.value = '';
    return;
  }
  mountedId.value = asset.manifest.id;
  engine = new CharacterEngine(el, asset, {
    interactive: props.interactive,
    reducedMotion: prefersReducedMotion(),
    still: props.still,
  });
  engine.setConfig(props.config);
  engine.setState(props.state);
}

/** Follow the motion preference of the page. A still picture has nothing to follow. */
function watchMotion(on: boolean): void {
  observer?.disconnect();
  observer = null;
  if (!on || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver(() => engine?.setOptions({ reducedMotion: prefersReducedMotion() }));
  const targets = new Set([document.documentElement, host.value?.ownerDocument.documentElement ?? document.documentElement]);
  for (const target of targets) observer.observe(target, { attributes: true, attributeFilter: ['data-motion'] });
}

onMounted(() => {
  mount();
  watchMotion(!props.still);
  if (!near.value && host.value) {
    watcher = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.value = true;
      watcher?.disconnect();
      watcher = null;
    }, { rootMargin: '120px 0px' });
    watcher.observe(host.value);
  }
});

onBeforeUnmount(() => {
  watcher?.disconnect();
  watcher = null;
  observer?.disconnect();
  observer = null;
  engine?.destroy();
  engine = null;
});

// Another character (or new artwork for the same one): draw it from scratch.
watch(current, () => mount());
watch(
  () => props.config,
  (config) => {
    if (current.value && current.value.manifest.id === mountedId.value) engine?.setConfig(config);
  },
  { deep: true },
);
watch(() => props.state, (state) => engine?.setState(state));
watch(() => props.interactive, (interactive) => engine?.setOptions({ interactive }));
watch(() => props.still, (still) => {
  // The preference may have changed while nobody was watching it.
  engine?.setOptions({ still, reducedMotion: prefersReducedMotion() });
  watchMotion(!still);
});
</script>

<template>
  <div
    ref="host"
    class="character-view"
    :data-character="mountedId"
    :style="{ width: `${size}px` }"
    :role="label ? 'img' : undefined"
    :aria-label="label || undefined"
    :aria-hidden="label ? undefined : 'true'"
  />
</template>

<style scoped>
.character-view {
  display: block;
  flex: none;
  max-width: 100%;
  aspect-ratio: 1 / 1;
  line-height: 0;
  -webkit-user-select: none;
  user-select: none;
}
</style>
