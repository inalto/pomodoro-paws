<!-- Statistiche: summary tiles, three bar charts and the top tasks. -->
<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue';
import type { Stats } from '@/types';
import { t } from '@/i18n';
import { app, call } from '@/stores/app';
import { toast } from '@/toast';
import { formatDateLong, formatDuration, parseLocalDate } from '@/format';
import BarChart, { type BarDatum } from '@/components/BarChart.vue';
import StatTile from '@/components/StatTile.vue';
import TaskBreakdown from '@/components/TaskBreakdown.vue';

const stats = ref<Stats | null>(null);
const failed = ref(false);

const summaryId = useId();
const last30Id = useId();
const byHourId = useId();
const byWeekdayId = useId();
const topTasksId = useId();

let request = 0;
async function load(): Promise<void> {
  const current = ++request;
  try {
    const response = await call({ type: 'get_stats' }, 'stats');
    if (current !== request) return;
    stats.value = response.stats;
    failed.value = false;
  } catch {
    if (current !== request) return;
    failed.value = true;
    toast(t.stats.loadError, 'error');
  }
}

onMounted(load);
watch(() => app.dataVersion, () => void load());
// Midnight with the page open: "oggi", the week, the streak and the last 30 days all move on.
watch(() => app.today.date, () => void load());

const integer = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('it-IT', { style: 'percent', maximumFractionDigits: 0 });
const dayMonth = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' });

const isEmpty = computed(() => {
  const s = stats.value;
  return s !== null && s.active_days === 0 && s.all_time.pomodoros === 0 && s.all_time.focus_ms === 0;
});

const tiles = computed(() => {
  const s = stats.value;
  if (!s) return [];
  return [
    { label: t.stats.today, value: t.common.pomodoro(s.today.pomodoros), hint: t.stats.focusHint(formatDuration(s.today.focus_ms)) },
    { label: t.stats.week, value: t.common.pomodoro(s.week.pomodoros), hint: t.stats.focusHint(formatDuration(s.week.focus_ms)) },
    { label: t.stats.allTime, value: t.common.pomodoro(s.all_time.pomodoros), hint: t.stats.focusHint(formatDuration(s.all_time.focus_ms)) },
    { label: t.stats.currentStreak, value: t.stats.days(s.current_streak), hint: t.stats.streakHint },
    { label: t.stats.bestStreak, value: t.stats.days(s.best_streak), hint: t.stats.streakHint },
    { label: t.stats.dailyAvg, value: decimal.format(s.daily_avg), hint: t.stats.dailyAvgHint },
    {
      label: t.stats.bestDay,
      value: s.best_day ? t.common.pomodoro(s.best_day.pomodoros) : t.stats.bestDayNone,
      hint: s.best_day ? formatDateLong(s.best_day.date) : undefined,
    },
    { label: t.stats.completionRate, value: percent.format(s.completion_rate), hint: t.stats.completionHint },
    { label: t.stats.activeDays, value: integer.format(s.active_days), hint: t.stats.activeDaysHint },
  ];
});

const last30 = computed<BarDatum[]>(() =>
  (stats.value?.last_30_days ?? []).map((cell) => {
    const day = parseLocalDate(cell.date);
    const label = day === null ? cell.date : dayMonth.format(day).replace('.', '');
    return { label, name: formatDateLong(cell.date), value: cell.pomodoros };
  }),
);
const byHour = computed<BarDatum[]>(() =>
  Array.from({ length: 24 }, (_, hour) => ({
    label: String(hour),
    name: t.stats.hourRange(hour),
    value: stats.value?.by_hour[hour] ?? 0,
  })),
);
const byWeekday = computed<BarDatum[]>(() =>
  t.stats.weekdaysShort.map((label, i) => ({
    label,
    name: t.stats.weekdaysLong[i],
    value: stats.value?.by_weekday[i] ?? 0,
  })),
);
</script>

<template>
  <main class="page stats">
    <h1 class="page-title">{{ t.stats.title }}</h1>
    <p class="muted intro">{{ t.stats.intro }}</p>

    <div v-if="failed && !stats" class="card error" role="alert">
      <p>{{ t.stats.loadError }}</p>
      <button type="button" class="btn btn-primary" @click="load">{{ t.stats.retry }}</button>
    </div>

    <p v-else-if="!stats" class="muted" role="status">{{ t.common.loading }}</p>

    <section v-else-if="isEmpty" class="card empty">
      <h2 class="section-title">{{ t.stats.emptyTitle }}</h2>
      <p class="muted">{{ t.stats.empty }}</p>
    </section>

    <template v-else>
      <section :aria-labelledby="summaryId">
        <h2 :id="summaryId" class="sr-only">{{ t.stats.summaryTitle }}</h2>
        <dl class="tiles">
          <StatTile v-for="tile in tiles" :key="tile.label" :label="tile.label" :value="tile.value" :hint="tile.hint" />
        </dl>
      </section>

      <section class="card chart-card" :aria-labelledby="last30Id">
        <h2 :id="last30Id" class="section-title">{{ t.stats.last30Title }}</h2>
        <BarChart :title="t.stats.last30Title" :data="last30" :label-every="5" />
      </section>

      <div class="pair">
        <section class="card chart-card" :aria-labelledby="byHourId">
          <h2 :id="byHourId" class="section-title">{{ t.stats.byHourTitle }}</h2>
          <BarChart :title="t.stats.byHourTitle" :data="byHour" :label-every="3" />
        </section>

        <section class="card chart-card" :aria-labelledby="byWeekdayId">
          <h2 :id="byWeekdayId" class="section-title">{{ t.stats.byWeekdayTitle }}</h2>
          <BarChart :title="t.stats.byWeekdayTitle" :data="byWeekday" show-values />
        </section>
      </div>

      <section class="card chart-card" :aria-labelledby="topTasksId">
        <h2 :id="topTasksId" class="section-title">{{ t.stats.topTasksTitle }}</h2>
        <TaskBreakdown :items="stats.top_tasks" :empty-text="t.stats.topTasksEmpty" />
      </section>
    </template>
  </main>
</template>

<style scoped>
.stats { display: grid; gap: var(--sp-4); align-content: start; }
.intro { margin: 0; }

.tiles {
  display: grid;
  /* Nine tiles: two columns on phones (the last one takes the whole row), three from tablets up.
     A tile is never narrower than 8rem: with large text on a small phone they go one per row,
     instead of breaking every word into single letters. */
  --tile-min: 8rem;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--tile-min)), 1fr));
  gap: var(--sp-3);
  margin: 0;
}
.tiles > :last-child:nth-child(odd) { grid-column: 1 / -1; }
@media (min-width: 36em) {
  .tiles { --tile-min: max(8rem, calc((100% - 2 * var(--sp-3)) / 3)); }
  .tiles > :last-child:nth-child(odd) { grid-column: auto; }
}
.chart-card {
  display: grid;
  gap: var(--sp-3);
  min-width: 0;
  padding: var(--sp-4);
}
.chart-card .section-title { margin: 0; }

.pair { display: grid; gap: var(--sp-4); }
@media (min-width: 760px) {
  .pair { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.empty {
  padding: var(--sp-6) var(--sp-4);
  text-align: center;
}
.empty .section-title, .empty p { margin: 0; }
.empty p { margin-top: var(--sp-2); }

.error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-4);
  color: var(--danger);
}
.error p { margin: 0; }
.error .btn { min-height: var(--tap); }
</style>
