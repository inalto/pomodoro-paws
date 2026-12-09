<!-- Focus time per task as labelled horizontal bars. -->
<script setup lang="ts">
import { computed } from 'vue';
import type { TaskTotal } from '@/types';
import { t } from '@/i18n';
import { formatDuration } from '@/format';

const props = defineProps<{
  items: TaskTotal[];
  emptyText: string;
}>();

const max = computed(() => Math.max(0, ...props.items.map((item) => item.focus_ms)));

const rows = computed(() =>
  props.items.map((item, index) => ({
    key: `${index}:${item.task}`,
    task: item.task.trim(),
    duration: formatDuration(item.focus_ms),
    pomodoros: t.common.pomodoro(item.pomodoros),
    percent: max.value > 0 ? Math.max(2, (item.focus_ms / max.value) * 100) : 0,
  })),
);
</script>

<template>
  <p v-if="rows.length === 0" class="muted empty">{{ emptyText }}</p>
  <ul v-else class="tasks">
    <li v-for="row in rows" :key="row.key" class="task">
      <span class="name" :class="{ none: !row.task }">{{ row.task || t.common.noTask }}</span>
      <span class="amount">
        <strong>{{ row.duration }}</strong>
        <span class="count"> · {{ row.pomodoros }}</span>
      </span>
      <span class="track" aria-hidden="true"><span class="fill" :style="{ width: `${row.percent}%` }" /></span>
    </li>
  </ul>
</template>

<style scoped>
.empty { margin: 0; }
.tasks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--sp-3);
}
.task {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--sp-1) var(--sp-3);
  align-items: baseline;
}
.name {
  overflow-wrap: anywhere;
  color: var(--text);
}
.name.none {
  color: var(--text-muted);
  font-style: italic;
}
.amount {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  color: var(--text);
}
.count {
  color: var(--text-muted);
  font-size: var(--fs-sm);
}
.track {
  grid-column: 1 / -1;
  height: 10px;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  overflow: hidden;
}
.fill {
  display: block;
  height: 100%;
  border-radius: var(--radius-pill);
  background: var(--accent);
}
</style>
