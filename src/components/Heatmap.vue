<!-- GitHub-style year heatmap: 53 week columns × 7 weekday rows, keyboard navigable (ARIA grid). -->
<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue';
import type { DayCell } from '@/types';
import { t } from '@/i18n';
import { formatDateLong, formatDuration, parseLocalDate } from '@/format';

const props = defineProps<{
  /** 53 × 7 cells, oldest first, each week Monday→Sunday (Stats.heatmap). */
  cells: DayCell[];
  /** Selected local date, `YYYY-MM-DD`. */
  selected: string;
}>();

const emit = defineEmits<{ select: [date: string] }>();

const helpId = useId();
const scroller = ref<HTMLElement | null>(null);
const grid = ref<HTMLElement | null>(null);

const weekCount = computed(() => Math.ceil(props.cells.length / 7));

/** Index of the most recent real day (today); days after it only pad the last week. */
const lastIndex = computed(() => {
  for (let i = props.cells.length - 1; i >= 0; i--) if (!props.cells[i].future) return i;
  return -1;
});
const today = computed(() => (lastIndex.value >= 0 ? props.cells[lastIndex.value].date : ''));

/** The one cell that is in the tab order (roving tabindex). */
const focusIndex = ref(-1);

function syncFocusIndex(): void {
  const i = props.cells.findIndex((c) => c.date === props.selected && !c.future);
  if (i >= 0) focusIndex.value = i;
  else if (focusIndex.value < 0 || focusIndex.value > lastIndex.value) focusIndex.value = lastIndex.value;
}
watch(() => [props.selected, props.cells] as const, syncFocusIndex, { immediate: true });

interface Row {
  weekday: number;
  cells: { cell: DayCell; index: number; week: number }[];
}
const rows = computed<Row[]>(() =>
  Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    cells: Array.from({ length: weekCount.value }, (_, week) => ({
      cell: props.cells[week * 7 + weekday],
      index: week * 7 + weekday,
      week,
    })).filter((c) => c.cell !== undefined),
  })),
);

const monthFormat = new Intl.DateTimeFormat('it-IT', { month: 'short' });
function monthOf(date: string): number {
  return Number(date.slice(5, 7));
}
/** A label above the first week column of each month. */
const monthLabels = computed(() => {
  const labels: { week: number; text: string }[] = [];
  let previous = -1;
  for (let week = 0; week < weekCount.value; week++) {
    const monday = props.cells[week * 7];
    if (!monday) break;
    const month = monthOf(monday.date);
    if (month !== previous) {
      // Skip a first label that would collide with the next month's label.
      const next = props.cells[(week + 2) * 7];
      const crowded = week === 0 && next !== undefined && monthOf(next.date) !== month;
      const day = parseLocalDate(monday.date);
      if (!crowded && day !== null) labels.push({ week, text: monthFormat.format(day).replace('.', '') });
      previous = month;
    }
  }
  return labels;
});

function describe(cell: DayCell): string {
  const what =
    cell.pomodoros > 0 || cell.focus_ms > 0
      ? `${t.common.pomodoro(cell.pomodoros)}, ${t.history.cellFocus(formatDuration(cell.focus_ms))}`
      : t.history.cellEmpty;
  const suffix = cell.date === today.value ? ` (${t.history.cellToday})` : '';
  return `${formatDateLong(cell.date)}: ${what}${suffix}`;
}

function select(index: number): void {
  const cell = props.cells[index];
  if (!cell || cell.future) return;
  focusIndex.value = index;
  emit('select', cell.date);
}

async function moveTo(index: number): Promise<void> {
  if (index < 0 || index > lastIndex.value) return;
  focusIndex.value = index;
  await nextTick();
  grid.value?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus();
}

function onKeydown(event: KeyboardEvent): void {
  const current = focusIndex.value;
  if (current < 0) return;
  const last = lastIndex.value;
  const weekday = current % 7;
  let target: number | null = null;
  switch (event.key) {
    case 'ArrowUp': target = current - 1; break;
    case 'ArrowDown': target = current + 1; break;
    case 'ArrowLeft': target = current - 7; break;
    case 'ArrowRight': target = current + 7; break;
    case 'Home': target = event.ctrlKey || event.metaKey ? 0 : weekday; break;
    case 'End':
      target = event.ctrlKey || event.metaKey ? last : last - ((((last - weekday) % 7) + 7) % 7);
      break;
    case 'Enter':
    case ' ':
      event.preventDefault();
      select(current);
      return;
    default:
      return;
  }
  event.preventDefault();
  // Never before the first day; a step past today stops on today.
  if (target < 0) return;
  void moveTo(Math.min(target, last));
}

function scrollToRecent(): void {
  const el = scroller.value;
  if (el) el.scrollLeft = el.scrollWidth;
}
onMounted(scrollToRecent);
watch(() => props.cells.length, () => void nextTick(scrollToRecent));
</script>

<template>
  <div class="heatmap">
    <p :id="helpId" class="sr-only">{{ t.history.heatmapHelp }}</p>
    <div ref="scroller" class="scroller">
      <div
        ref="grid"
        class="grid"
        role="grid"
        :aria-label="t.history.heatmapLabel"
        :aria-describedby="helpId"
        :aria-rowcount="7"
        :aria-colcount="weekCount"
        :style="{ '--weeks': weekCount }"
        @keydown="onKeydown"
      >
        <span
          v-for="label in monthLabels"
          :key="label.week"
          class="month"
          aria-hidden="true"
          :style="{ gridColumn: `${label.week + 2} / span 3` }"
        >{{ label.text }}</span>
        <!-- Hides what scrolls under the sticky weekday labels, gaps and card padding included. -->
        <span class="rail" aria-hidden="true" />

        <div v-for="row in rows" :key="row.weekday" class="week-row" role="row">
          <span class="weekday" role="rowheader" :style="{ gridRow: row.weekday + 2 }">
            <span class="sr-only">{{ t.history.weekdaysLong[row.weekday] }}</span>
            <span v-if="row.weekday % 2 === 0" aria-hidden="true">{{ t.history.weekdaysShort[row.weekday] }}</span>
          </span>
          <template v-for="item in row.cells" :key="item.index">
            <span
              v-if="item.cell.future"
              class="cell future"
              aria-hidden="true"
              :style="{ gridRow: row.weekday + 2, gridColumn: item.week + 2 }"
            />
            <div
              v-else
              class="cell"
              role="gridcell"
              :data-index="item.index"
              :data-date="item.cell.date"
              :data-level="item.cell.level"
              :data-today="item.cell.date === today ? '' : undefined"
              :tabindex="item.index === focusIndex ? 0 : -1"
              :aria-selected="item.cell.date === selected"
              :aria-current="item.cell.date === today ? 'date' : undefined"
              :aria-label="describe(item.cell)"
              :title="describe(item.cell)"
              :style="{ gridRow: row.weekday + 2, gridColumn: item.week + 2 }"
              @click="select(item.index)"
              @focus="focusIndex = item.index"
            />
          </template>
        </div>
      </div>
    </div>

    <p class="legend" role="img" :aria-label="t.history.legendLabel">
      <span aria-hidden="true">{{ t.history.legendLess }}</span>
      <span v-for="level in 5" :key="level" class="cell swatch" :data-level="level - 1" aria-hidden="true" />
      <span aria-hidden="true">{{ t.history.legendMore }}</span>
    </p>
  </div>
</template>

<style scoped>
.heatmap {
  --cell: 16px;
  --gap: 3px;
  display: grid;
  gap: var(--sp-3);
  min-width: 0;
  /* The grid below sizes its squares from the width of this box. */
  container-type: inline-size;
}
@media (pointer: coarse) {
  /* Bigger squares for fingers: 26px + 4px gap keeps targets ≥ 24px apart. */
  .heatmap { --cell: 26px; --gap: 4px; }
}
@media not (pointer: coarse) {
  /* With a mouse the squares shrink (down to 11px) until the whole year fits the card, so the
     newest weeks and the oldest are in view together; 3.5rem is the column of weekday names.
     Narrower than that, the grid scrolls sideways as before. */
  .grid {
    --cell: clamp(11px, calc((100cqi - 3.5rem) / var(--weeks, 53) - var(--gap)), 16px);
  }
}

.scroller {
  overflow-x: auto;
  /* Room for the focus ring and the selection outline, which would otherwise be clipped. */
  padding: var(--sp-2);
  margin: calc(var(--sp-2) * -1);
  scrollbar-width: thin;
}

.grid {
  display: grid;
  grid-template-columns: auto repeat(var(--weeks, 53), var(--cell));
  grid-template-rows: auto repeat(7, var(--cell));
  gap: var(--gap);
  width: max-content;
  margin-inline: auto;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}
.week-row { display: contents; }

.month {
  grid-row: 1;
  white-space: nowrap;
  line-height: 1.4;
}
.rail {
  grid-column: 1;
  grid-row: 1 / span 8;
  position: sticky;
  left: 0;
  z-index: 2;
  background: var(--surface);
  box-shadow: calc(var(--sp-2) * -1) 0 0 var(--surface);
}
.weekday {
  grid-column: 1;
  position: sticky;
  left: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  padding-right: var(--sp-2);
  background: var(--surface);
  line-height: 1;
}

.cell {
  width: var(--cell);
  height: var(--cell);
  border-radius: 4px;
  background: var(--heat-0);
  box-shadow: inset 0 0 0 1px var(--border);
  cursor: pointer;
  position: relative;
  /* A focused square scrolls clear of the sticky labels. */
  scroll-margin-inline: 3.5rem var(--sp-2);
}
/* The two palest levels are close to the card: an edge in the strongest green keeps them
   distinguishable from it, and from an empty day, without relying on the fill alone. */
.cell[data-level='1'] { background: var(--heat-1); box-shadow: inset 0 0 0 1px var(--heat-4); }
.cell[data-level='2'] { background: var(--heat-2); box-shadow: inset 0 0 0 1px var(--heat-4); }
.cell[data-level='3'] { background: var(--heat-3); box-shadow: none; }
.cell[data-level='4'] { background: var(--heat-4); box-shadow: none; }
.cell.future { visibility: hidden; cursor: default; }
.cell[data-today] { box-shadow: inset 0 0 0 2px var(--text-muted); }
/* Selection is shown with an outline, not with colour alone. */
.cell[aria-selected='true'] {
  outline: 2px solid var(--text);
  outline-offset: 1px;
  z-index: 1;
}
.cell:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 1px;
  box-shadow: var(--focus-ring);
  z-index: 1;
}

.legend {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--gap);
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--text-muted);
}
.legend > span:first-child { margin-right: var(--sp-1); }
.legend > span:last-child { margin-left: var(--sp-1); }
.swatch { cursor: default; }

/* Windows contrast themes replace every background with the page colour: the scale is rebuilt
   from system colours (empty = page colour with an edge; then more and more Highlight), and the
   marks drawn with shadows (today, focus) become borders and outlines. */
@media (forced-colors: active) {
  .cell {
    forced-color-adjust: none;
    background: Canvas;
    border: 1px solid CanvasText;
    box-shadow: none;
  }
  .cell[data-level='1'] { background: color-mix(in srgb, Highlight 30%, Canvas); box-shadow: none; }
  .cell[data-level='2'] { background: color-mix(in srgb, Highlight 55%, Canvas); box-shadow: none; }
  .cell[data-level='3'] { background: color-mix(in srgb, Highlight 80%, Canvas); }
  .cell[data-level='4'] { background: Highlight; }
  .cell[data-today] {
    border-width: 2px;
    box-shadow: none;
  }
  .cell[aria-selected='true'] {
    outline: 2px solid CanvasText;
    outline-offset: 2px;
  }
  .cell:focus-visible {
    outline: 3px solid Highlight;
    outline-offset: 2px;
    box-shadow: none;
  }
}
</style>
