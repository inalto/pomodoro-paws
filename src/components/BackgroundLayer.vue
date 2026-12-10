<!-- The page background chosen in Personalizza: a fixed, decorative layer behind everything. -->
<script setup lang="ts">
import { computed } from 'vue';
import { getBackground } from '@/backgrounds';
import { app } from '@/stores/app';

const props = withDefaults(defineProps<{
  /** Paint the dark variant (the shell passes the resolved theme). */
  dark?: boolean;
}>(), { dark: false });

const background = computed(() => getBackground(app.prefs.background.id));
const style = computed(() =>
  background.value.css(app.prefs.background.color ?? background.value.color, props.dark));
</script>

<template>
  <div class="background" :style="style" :data-background="background.id" aria-hidden="true" />
</template>

<style scoped>
.background {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  /* See-through windows (src/translucency.ts): the whole drawing fades, nothing else. */
  opacity: var(--pk-bg-opacity, 1);
  transition: background-color var(--dur) var(--ease);
}
</style>
