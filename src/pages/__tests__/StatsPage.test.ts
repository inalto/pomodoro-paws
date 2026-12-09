import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import type { Stats } from '@/types';
import { makeStats, zeroStats } from '@/components/__tests__/historyFixtures';

vi.mock('@/stores/app', async () => {
  const { reactive } = await import('vue');
  return { app: reactive({ dataVersion: 0, today: { date: '2026-12-09' } }), call: vi.fn() };
});
vi.mock('@/toast', () => ({ toast: vi.fn() }));

import StatsPage from '@/pages/StatsPage.vue';
import { app, call } from '@/stores/app';

const callMock = vi.mocked(call);
enableAutoUnmount(afterEach);
const state = app as unknown as { dataVersion: number; today: { date: string } };

function serve(stats: Stats): void {
  callMock.mockImplementation((async () => ({ type: 'stats', stats })) as unknown as typeof call);
}

async function mountPage() {
  const wrapper = mount(StatsPage);
  await flushPromises();
  return wrapper;
}

function tile(wrapper: Awaited<ReturnType<typeof mountPage>>, label: string): string {
  const found = wrapper.findAll('.tile').find((el) => el.find('dt').text() === label);
  if (!found) throw new Error(`no tile "${label}"`);
  return found.text();
}

beforeEach(() => {
  vi.clearAllMocks();
  state.dataVersion = 0;
  state.today.date = '2026-12-09';
  serve(makeStats());
});

describe('StatsPage', () => {
  it('shows the summary tiles with Italian formatting', async () => {
    const wrapper = await mountPage();
    expect(callMock).toHaveBeenCalledWith({ type: 'get_stats' }, 'stats');
    expect(wrapper.find('h1').text()).toBe('Statistiche');
    expect(wrapper.findAll('.tile')).toHaveLength(9);
    expect(tile(wrapper, 'Oggi')).toContain('5 pomodori');
    expect(tile(wrapper, 'Oggi')).toContain('2 h 5 min di focus');
    expect(tile(wrapper, 'Questa settimana')).toContain('7 pomodori');
    expect(tile(wrapper, 'In totale')).toContain('16 pomodori');
    expect(tile(wrapper, 'In totale')).toContain('6 h 40 min di focus');
    expect(tile(wrapper, 'Serie attuale')).toContain('2 giorni');
    expect(tile(wrapper, 'Serie migliore')).toContain('3 giorni');
    expect(tile(wrapper, 'Media giornaliera')).toContain('5,3');
    expect(tile(wrapper, 'Giorno migliore')).toContain('9 pomodori');
    expect(tile(wrapper, 'Giorno migliore')).toContain('mercoledì 2 dicembre 2026');
    expect(tile(wrapper, 'Sessioni completate')).toMatch(/80\s?%/);
    expect(tile(wrapper, 'Giorni attivi')).toContain('3');
  });

  it('draws the three charts with their data available as text', async () => {
    const wrapper = await mountPage();
    const titles = wrapper.findAll('h2.section-title').map((h) => h.text());
    expect(titles).toEqual(['Ultimi 30 giorni', 'Per ora del giorno', 'Per giorno della settimana', 'Task principali']);
    const charts = wrapper.findAll('figure.chart');
    expect(charts).toHaveLength(3);
    expect(charts[0].findAll('tbody tr')).toHaveLength(30);
    expect(charts[0].findAll('rect.bar')).toHaveLength(3);
    expect(charts[0].findAll('tbody tr')[29].text()).toContain('mercoledì 9 dicembre 2026');
    expect(charts[1].findAll('tbody tr')).toHaveLength(24);
    expect(charts[1].find('svg').attributes('aria-label')).toContain('massimo 10 pomodori: dalle 14:00 alle 14:59');
    expect(charts[2].findAll('tbody tr').map((r) => r.find('th').text())).toEqual([
      'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica',
    ]);
    expect(charts[2].findAll('rect.bar')).toHaveLength(3);
  });

  it('lists the top tasks with their time', async () => {
    const wrapper = await mountPage();
    const tasks = wrapper.findAll('.tasks .task');
    expect(tasks).toHaveLength(2);
    expect(tasks[0].text()).toContain('Scrivere la tesi');
    expect(tasks[0].text()).toContain('4 h 10 min');
    expect(tasks[1].text()).toContain('Senza task');
  });

  it('shows a friendly empty state when there is no data at all', async () => {
    serve(zeroStats());
    const wrapper = await mountPage();
    expect(wrapper.text()).toContain('Chiudi il tuo primo pomodoro');
    expect(wrapper.findAll('.tile')).toHaveLength(0);
    expect(wrapper.findAll('figure.chart')).toHaveLength(0);
  });

  it('reloads when the day changes at midnight, though nothing new was recorded', async () => {
    const wrapper = await mountPage();
    expect(callMock).toHaveBeenCalledTimes(1);
    expect(tile(wrapper, 'Oggi')).toContain(String(makeStats().today.pomodoros));

    serve(makeStats({ today: { pomodoros: 0, focus_ms: 0 } }));
    state.today.date = '2026-12-10';
    await flushPromises();
    expect(callMock).toHaveBeenCalledTimes(2);
    expect(tile(wrapper, 'Oggi')).toContain('0 pomodori');
  });

  it('still opens when the stats carry a date the calendar does not have', async () => {
    const stats = makeStats();
    stats.best_day = { date: '285428-06-01', pomodoros: 9 };
    stats.last_30_days[0] = { ...stats.last_30_days[0], date: '2026-02-31' };
    serve(stats);
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="stats-error"]').exists()).toBe(false);
    expect(wrapper.findAll('.tile')).toHaveLength(9);
    expect(tile(wrapper, 'Giorno migliore')).toContain('285428-06-01');
    expect(wrapper.findAll('figure.chart')[0].findAll('tbody tr')[0].text()).toContain('2026-02-31');
  });

  it('reloads when dataVersion changes', async () => {
    const wrapper = await mountPage();
    expect(callMock).toHaveBeenCalledTimes(1);
    serve(makeStats({ today: { pomodoros: 6, focus_ms: 150 * 60_000 } }));
    state.dataVersion++;
    await flushPromises();
    expect(callMock).toHaveBeenCalledTimes(2);
    expect(tile(wrapper, 'Oggi')).toContain('6 pomodori');
  });

  it('shows an error with a retry when the stats cannot be computed', async () => {
    callMock.mockRejectedValue(new Error('boom'));
    const wrapper = await mountPage();
    expect(wrapper.find('[role="alert"]').text()).toContain('Non riesco a calcolare le statistiche');
    serve(makeStats());
    await wrapper.find('[role="alert"] button').trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.findAll('.tile')).toHaveLength(9);
  });
});
