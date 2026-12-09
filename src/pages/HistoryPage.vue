<!-- Storico: the year heatmap and, under it, the selected day. -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { DayCell, DayDetail as DayDetailData } from '@/types';
import { parseLocalDate } from '@/format';
import { t } from '@/i18n';
import { emptyTodayFor } from '@/companion';
import { app, call, localDate } from '@/stores/app';
import { toast } from '@/toast';
import Heatmap from '@/components/Heatmap.vue';
import DayDetail from '@/components/DayDetail.vue';

const today = ref(localDate());
const selected = ref(today.value);

const heatmap = ref<DayCell[] | null>(null);
const day = ref<DayDetailData | null>(null);
const failed = ref(false);

const isToday = computed(() => selected.value === today.value);

/** `YYYY-MM-DD` shifted by whole local days. */
function shiftDate(date: string, days: number): string {
  const day = parseLocalDate(date);
  if (day === null) return date;
  day.setDate(day.getDate() + days);
  return localDate(day);
}

let statsRequest = 0;
async function loadHeatmap(): Promise<void> {
  const request = ++statsRequest;
  const response = await call({ type: 'get_stats' }, 'stats');
  if (request === statsRequest) heatmap.value = response.stats.heatmap;
}

let dayRequest = 0;
async function loadDay(): Promise<void> {
  const request = ++dayRequest;
  const response = await call({ type: 'get_day', date: selected.value }, 'day');
  if (request === dayRequest) day.value = response.day;
}

async function guarded(work: Promise<unknown>): Promise<void> {
  try {
    await work;
    failed.value = false;
  } catch {
    failed.value = true;
    toast(t.history.loadError, 'error');
  }
}

function reload(): Promise<void> {
  // The day may have changed while the page was open.
  const now = localDate();
  if (now !== today.value) {
    if (selected.value === today.value) selected.value = now;
    today.value = now;
  }
  return guarded(Promise.all([loadHeatmap(), loadDay()]));
}

function select(date: string): void {
  if (date > today.value) return;
  selected.value = date;
}

/** The empty state of today names the companion on the timer. */
const emptyToday = computed(() => emptyTodayFor(app.prefs.character.id));

onMounted(reload);
watch(selected, () => void guarded(loadDay()));
watch(() => app.dataVersion, () => void reload());
// Midnight with the page open: the store moves to the new day, and "today" here follows it
// (the heatmap gains the new square, and a selection that was on today stays on today).
watch(() => app.today.date, () => void reload());
</script>

<template>
  <main class="page page-wide history">
    <h1 class="page-title">{{ t.history.title }}</h1>
    <p class="muted intro">{{ t.history.intro }}</p>

    <section class="card heat-card" :aria-label="t.history.heatmapLabel">
      <Heatmap v-if="heatmap" :cells="heatmap" :selected="selected" @select="select" />
      <p v-else-if="!failed" class="muted" role="status">{{ t.common.loading }}</p>
    </section>

    <div v-if="failed" class="card error" role="alert">
      <p>{{ t.history.loadError }}</p>
      <button type="button" class="btn btn-primary" @click="reload">{{ t.history.retry }}</button>
    </div>

    <nav class="day-nav" :aria-label="t.history.dayNav">
      <button
        type="button"
        class="btn btn-icon btn-ghost"
        :aria-label="t.history.prevDay"
        :title="t.history.prevDay"
        @click="select(shiftDate(selected, -1))"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <button
        type="button"
        class="btn btn-ghost today-btn"
        :disabled="isToday"
        :aria-label="t.history.backToToday"
        @click="select(today)"
      >
        {{ t.history.today }}
      </button>
      <button
        type="button"
        class="btn btn-icon btn-ghost"
        :disabled="isToday"
        :aria-label="t.history.nextDay"
        :title="t.history.nextDay"
        @click="select(shiftDate(selected, 1))"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
          <path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </nav>

    <div class="card day-card">
      <DayDetail
        v-if="day"
        :day="day"
        :is-today="day.date === today"
        :empty-today="emptyToday"
        @changed="reload"
      />
      <p v-else-if="!failed" class="muted" role="status">{{ t.common.loading }}</p>
    </div>
  </main>
</template>

<style scoped>
.history { display: grid; gap: var(--sp-4); align-content: start; }
.intro { margin: 0; }
.heat-card, .day-card { min-width: 0; padding: var(--sp-4); }
.heat-card { overflow: hidden; }
/* The page is wide for the year; the day keeps a comfortable measure under it. */
.day-card, .day-nav, .error {
  width: 100%;
  max-width: 46rem;
  margin-inline: auto;
}

.day-nav {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: var(--sp-2);
}
.day-nav .btn {
  min-width: var(--tap);
  min-height: var(--tap);
}
.day-nav .btn:focus-visible { box-shadow: var(--focus-ring); outline: none; }
.day-nav .btn:disabled { opacity: 0.45; cursor: default; }
.today-btn { padding-inline: var(--sp-4); }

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
