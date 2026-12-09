<!-- One number with its label. Use inside a <dl>. -->
<script setup lang="ts">
defineProps<{
  label: string;
  value: string;
  hint?: string;
}>();
</script>

<template>
  <div class="tile card">
    <dt class="tile-label">{{ label }}</dt>
    <dd class="tile-value">{{ value }}</dd>
    <dd v-if="hint" class="tile-hint">{{ hint }}</dd>
  </div>
</template>

<style scoped>
.tile {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  min-width: 0;
  padding: var(--sp-4);
  /* The figure is sized on the tile, see .tile-value. */
  container-type: inline-size;
}
.tile-label {
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.tile-value {
  margin: 0;
  font-size: var(--fs-xl);
  /* In the narrow tiles of a small phone the figure shrinks a little, so that "2 pomodori" breaks
     between its words and not in the middle of one. */
  font-size: clamp(var(--fs-lg), 17cqi, var(--fs-xl));
  font-weight: 700;
  line-height: 1.15;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.tile-hint {
  margin: 0;
  font-size: var(--fs-sm);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}
</style>
