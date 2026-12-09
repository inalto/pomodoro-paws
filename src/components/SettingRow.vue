<!-- One labelled setting: text on the left, the control (default slot) on the right. -->
<script setup lang="ts">
import { useId } from 'vue';

defineProps<{
  label: string;
  hint?: string;
}>();

const uid = useId();
const labelId = `${uid}-label`;
const hintId = `${uid}-hint`;
</script>

<template>
  <div class="setting-row">
    <div class="setting-text">
      <span :id="labelId" class="setting-label">{{ label }}</span>
      <span v-if="hint" :id="hintId" class="setting-hint">{{ hint }}</span>
    </div>
    <div class="setting-control">
      <slot :label-id="labelId" :hint-id="hint ? hintId : undefined" />
    </div>
  </div>
</template>

<style scoped>
.setting-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-2) var(--sp-4);
  min-height: var(--tap);
}
.setting-text {
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  /* Narrow enough that "Prova" + switch stay beside the label on a 375px phone. */
  flex: 1 1 8rem;
  min-width: 0;
}
.setting-label {
  font-weight: 600;
  color: var(--text);
}
.setting-hint {
  font-size: var(--fs-sm);
  color: var(--text-muted);
}
.setting-control {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-2);
  min-width: 0;
  max-width: 100%;
  /* When the control wraps under its label it stays at the right edge, where every other
     control of the page is, instead of jumping to the left. */
  margin-left: auto;
  justify-content: flex-end;
}
</style>
