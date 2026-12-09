<!-- Renders a PKC character inline and drives it with CharacterEngine (docs/character-format.md). -->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { CharacterConfig, CharacterState } from '@/types';
import { CharacterEngine } from '@/characters/engine';
import { getCharacter } from '@/characters/registry';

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
}>(), { state: 'idle', size: 200, interactive: true, label: undefined, still: false });

const host = ref<HTMLElement | null>(null);
let engine: CharacterEngine | null = null;
let observer: MutationObserver | null = null;
/** Id of the character on screen (the registry's fallback when the stored id is unknown). */
const mountedId = ref('');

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
  const asset = getCharacter(props.config.id);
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
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
  engine?.destroy();
  engine = null;
});

watch(
  () => props.config,
  (config) => {
    if (getCharacter(config.id).manifest.id !== mountedId.value) mount();
    else engine?.setConfig(config);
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
