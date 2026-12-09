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
/* Name and figures share a line while there is room for a readable name; in a narrow card (a
   small phone, large text) the figures go under it, instead of squeezing the name into a column
   one letter wide. */
.task {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-1) var(--sp-3);
  align-items: baseline;
}
.name {
  flex: 1 1 6rem;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--text);
}
.name.none {
  color: var(--text-muted);
  font-style: italic;
}
.amount {
  flex: 0 1 auto;
  min-width: 0;
  margin-left: auto;
  overflow-wrap: anywhere;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--text);
}
.count {
  color: var(--text-muted);
  font-size: var(--fs-sm);
}
.track {
  flex: 0 0 100%;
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
/* Windows contrast themes: an edge for the track, the system highlight for the share. */
@media (forced-colors: active) {
  .track { border: 1px solid CanvasText; background: Canvas; }
  .fill { forced-color-adjust: none; background: Highlight; }
}
</style>
