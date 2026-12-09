<!-- Accessible bar chart as inline SVG. Bars are laid out in percentages (no viewBox), so labels
     keep their real size at any width. The same numbers are in a visually hidden table. -->
<script setup lang="ts">
import { computed } from 'vue';
import { t } from '@/i18n';

export interface BarDatum {
  /** Short label under the bar. */
  label: string;
  /** Full name for the tooltip and the data table; defaults to `label`. */
  name?: string;
  value: number;
}

const props = withDefaults(
  defineProps<{
    title: string;
    data: BarDatum[];
    /** Show one axis label every N bars. */
    labelEvery?: number;
    /** Print each value above its bar (use for a handful of bars). */
    showValues?: boolean;
    /** How a value reads in text, e.g. "3 pomodori". */
    valueLabel?: (value: number) => string;
  }>(),
  { labelEvery: 1, showValues: false, valueLabel: (value: number) => t.common.pomodoro(value) },
);

const HEIGHT = 168;
const TOP = 24;
const BASE = 140;
const PLOT = BASE - TOP;

const numberFormat = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 });

const max = computed(() => Math.max(0, ...props.data.map((d) => (Number.isFinite(d.value) ? d.value : 0))));
const isEmpty = computed(() => max.value <= 0);

const bars = computed(() => {
  const count = Math.max(1, props.data.length);
  const slot = 100 / count;
  const width = slot * 0.68;
  return props.data.map((d, i) => {
    const value = Number.isFinite(d.value) ? Math.max(0, d.value) : 0;
    const height = isEmpty.value ? 0 : value > 0 ? Math.max(3, (value / max.value) * PLOT) : 0;
    return {
      key: i,
      name: d.name ?? d.label,
      label: d.label,
      showLabel: i % Math.max(1, props.labelEvery) === 0,
      value,
      text: props.valueLabel(value),
      x: i * slot + (slot - width) / 2,
      center: i * slot + slot / 2,
      width,
      y: BASE - height,
      height,
    };
  });
});

/** A dashed line at half height when the half is a whole number. */
const half = computed(() => (max.value >= 2 && max.value % 2 === 0 ? max.value / 2 : null));

const summary = computed(() => {
  if (isEmpty.value) return `${props.title}. ${t.stats.chartEmpty}.`;
  const top = bars.value.reduce((best, bar) => (bar.value > best.value ? bar : best), bars.value[0]);
  return `${props.title}. ${t.stats.chartMax(top.text)}: ${top.name}.`;
});
</script>

<template>
  <figure class="chart">
    <svg class="plot" role="img" :aria-label="summary" width="100%" :height="HEIGHT" focusable="false">
      <template v-if="!isEmpty">
        <line class="guide" x1="0" x2="100%" :y1="TOP" :y2="TOP" />
        <text v-if="!showValues" class="axis" x="0" :y="TOP - 6">{{ numberFormat.format(max) }}</text>
        <template v-if="half !== null">
          <line class="guide dashed" x1="0" x2="100%" :y1="TOP + PLOT / 2" :y2="TOP + PLOT / 2" />
          <text v-if="!showValues" class="axis" x="0" :y="TOP + PLOT / 2 - 6">{{ numberFormat.format(half) }}</text>
        </template>
      </template>

      <g v-for="bar in bars" :key="bar.key">
        <rect
          v-if="bar.height > 0"
          class="bar"
          :x="`${bar.x}%`"
          :y="bar.y"
          :width="`${bar.width}%`"
          :height="bar.height"
          rx="3"
        >
          <title>{{ bar.name }}: {{ bar.text }}</title>
        </rect>
        <text
          v-if="showValues && bar.value > 0"
          class="axis value"
          :x="`${bar.center}%`"
          :y="bar.y - 6"
          text-anchor="middle"
        >{{ numberFormat.format(bar.value) }}</text>
        <text v-if="bar.showLabel" class="axis" :x="`${bar.center}%`" :y="BASE + 18" text-anchor="middle">
          {{ bar.label }}
        </text>
      </g>

      <line class="baseline" x1="0" x2="100%" :y1="BASE" :y2="BASE" />
      <text v-if="isEmpty" class="axis empty" x="50%" :y="TOP + PLOT / 2" text-anchor="middle">
        {{ t.stats.chartEmpty }}
      </text>
    </svg>

    <!-- The wrapper is what hides the table: a <table> takes the width its content asks for
         whatever its own width says, and a wide hidden table made the page scroll sideways. -->
    <div class="sr-only">
    <table>
      <caption>{{ title }}</caption>
      <thead>
        <tr>
          <th scope="col">{{ t.stats.chartColumnLabel }}</th>
          <th scope="col">{{ t.stats.chartColumnValue }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="bar in bars" :key="bar.key">
          <th scope="row">{{ bar.name }}</th>
          <td>{{ numberFormat.format(bar.value) }}</td>
        </tr>
      </tbody>
    </table>
    </div>
  </figure>
</template>

<style scoped>
.chart {
  margin: 0;
  min-width: 0;
}
.plot {
  display: block;
  overflow: visible;
  font-variant-numeric: tabular-nums;
}
.bar { fill: var(--accent); }
@media (forced-colors: active) {
  .bar { fill: Highlight; }
  .guide, .baseline { stroke: CanvasText; }
  .axis { fill: CanvasText; }
}
.bar:hover { opacity: 0.8; }
.guide {
  stroke: var(--border);
  stroke-width: 1;
}
.dashed { stroke-dasharray: 3 4; }
.baseline {
  stroke: var(--text-muted);
  stroke-width: 1;
}
.axis {
  fill: var(--text-muted);
  font-size: 11px;
  font-family: inherit;
}
.value {
  fill: var(--text);
  font-weight: 600;
}
.empty { font-size: var(--fs-sm); }
</style>
