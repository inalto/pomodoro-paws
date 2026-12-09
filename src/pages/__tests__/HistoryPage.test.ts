import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type { Request } from '@/types';
import { TODAY, emptyDay, makeDay, makeHeatmap, makeStats, shift } from '@/components/__tests__/historyFixtures';

const clock = vi.hoisted(() => ({ today: '2026-12-09' }));

vi.mock('@/stores/app', async () => {
  const { reactive } = await import('vue');
  return {
    app: reactive({
      dataVersion: 0,
      today: { date: '2026-12-09' },
      prefs: { character: { id: 'cat', colors: {}, variants: {} } },
    }),
    call: vi.fn(),
    setTodayGoal: vi.fn(async () => undefined),
    localDate: (d?: Date) => {
      if (!d) return clock.today;
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },
  };
});
vi.mock('@/toast', () => ({ toast: vi.fn() }));
vi.mock('@/components/ConfirmDialog.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      name: 'ConfirmDialog',
      props: { open: Boolean, title: String, message: String, confirmLabel: String, cancelLabel: String, danger: Boolean },
      emits: ['confirm', 'cancel'],
      setup(props, { emit }) {
        return () =>
          props.open ? h('button', { 'data-test': 'confirm-yes', onClick: () => emit('confirm') }, 'ok') : null;
      },
    }),
  };
});

import HistoryPage from '@/pages/HistoryPage.vue';
import { app, call } from '@/stores/app';
import { toast } from '@/toast';

const callMock = vi.mocked(call);
const state = app as unknown as {
  dataVersion: number;
  today: { date: string };
  prefs: { character: { id: string } };
};

function respond(request: Request): unknown {
  if (request.type === 'get_stats') return { type: 'stats', stats: makeStats() };
  if (request.type === 'get_day') {
    return { type: 'day', day: request.date === TODAY ? makeDay() : emptyDay(request.date) };
  }
  if (request.type === 'update_session_task') return { type: 'session', session: makeDay().sessions[0] };
  return { type: 'ok' };
}

function serve(): void {
  callMock.mockImplementation((async (request: Request) => respond(request)) as unknown as typeof call);
}

function requests(type: Request['type']): Request[] {
  return callMock.mock.calls.map(([request]) => request).filter((request) => request.type === type);
}

async function mountPage() {
  const wrapper = mount(HistoryPage, { attachTo: document.body });
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  vi.clearAllMocks();
  state.dataVersion = 0;
  clock.today = TODAY;
  state.today.date = TODAY;
  state.prefs.character.id = 'cat';
  serve();
});

describe('HistoryPage', () => {
  it('loads the heatmap and shows today by default', async () => {
    const wrapper = await mountPage();
    expect(callMock).toHaveBeenCalledWith({ type: 'get_stats' }, 'stats');
    expect(callMock).toHaveBeenCalledWith({ type: 'get_day', date: TODAY }, 'day');
    expect(wrapper.find('h1').text()).toBe('Storico');
    expect(wrapper.findAll('[role="row"]')).toHaveLength(7);
    expect(wrapper.findAll('[role="gridcell"]')).toHaveLength(367);
    expect(wrapper.find('[aria-selected="true"]').attributes('data-date')).toBe(TODAY);
    expect(wrapper.find('h2').text()).toBe('mercoledì 9 dicembre 2026');
    expect(wrapper.findAll('.timeline > li')).toHaveLength(4);
    // Today's goal can be edited here.
    expect(wrapper.find('form.goal-form').exists()).toBe(true);
    wrapper.unmount();
  });

  it('selecting a cell requests that day', async () => {
    const wrapper = await mountPage();
    const date = shift(TODAY, -10);
    await wrapper.find(`[data-date="${date}"]`).trigger('click');
    await flushPromises();
    expect(callMock).toHaveBeenLastCalledWith({ type: 'get_day', date }, 'day');
    expect(wrapper.find('[aria-selected="true"]').attributes('data-date')).toBe(date);
    expect(wrapper.text()).toContain('Ancora nessun pomodoro in questo giorno.');
    expect(wrapper.find('form.goal-form').exists()).toBe(false);
    wrapper.unmount();
  });

  it('selecting with the keyboard requests that day', async () => {
    const wrapper = await mountPage();
    const grid = wrapper.find('[role="grid"]');
    await grid.trigger('keydown', { key: 'ArrowUp' });
    await grid.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(callMock).toHaveBeenLastCalledWith({ type: 'get_day', date: shift(TODAY, -1) }, 'day');
    wrapper.unmount();
  });

  it('previous / next day buttons move the selection and never go past today', async () => {
    const wrapper = await mountPage();
    const prev = wrapper.find('button[aria-label="Giorno precedente"]');
    const next = wrapper.find('button[aria-label="Giorno successivo"]');
    const back = wrapper.find('button[aria-label="Torna a oggi"]');
    expect(next.attributes('disabled')).toBeDefined();
    expect(back.attributes('disabled')).toBeDefined();

    await prev.trigger('click');
    await prev.trigger('click');
    await flushPromises();
    expect(callMock).toHaveBeenLastCalledWith({ type: 'get_day', date: shift(TODAY, -2) }, 'day');
    expect(next.attributes('disabled')).toBeUndefined();

    await next.trigger('click');
    await flushPromises();
    expect(wrapper.find('[aria-selected="true"]').attributes('data-date')).toBe(shift(TODAY, -1));

    await back.trigger('click');
    await flushPromises();
    expect(wrapper.find('[aria-selected="true"]').attributes('data-date')).toBe(TODAY);
    expect(next.attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  it('reloads the heatmap and the day when dataVersion changes', async () => {
    const wrapper = await mountPage();
    expect(requests('get_stats')).toHaveLength(1);
    expect(requests('get_day')).toHaveLength(1);
    state.dataVersion++;
    await flushPromises();
    expect(requests('get_stats')).toHaveLength(2);
    expect(requests('get_day')).toHaveLength(2);
    wrapper.unmount();
  });

  it('follows the day across midnight while it is open: today moves, and so do the heatmap and the day', async () => {
    const wrapper = await mountPage();
    expect(wrapper.find('[role="gridcell"][aria-current="date"]').attributes('data-date')).toBe(TODAY);
    expect(requests('get_stats')).toHaveLength(1);

    // Midnight: the clock and the store are on the new day; nothing was recorded, so
    // dataVersion does not move.
    const tomorrow = shift(TODAY, 1);
    clock.today = tomorrow;
    callMock.mockImplementation((async (request: Request) => {
      if (request.type === 'get_stats') return { type: 'stats', stats: makeStats({ heatmap: makeHeatmap(tomorrow) }) };
      return respond(request);
    }) as unknown as typeof call);
    state.today.date = tomorrow;
    await flushPromises();

    expect(requests('get_stats')).toHaveLength(2);
    expect(requests('get_day').at(-1)).toEqual({ type: 'get_day', date: tomorrow });
    expect(wrapper.find('[role="gridcell"][aria-current="date"]').attributes('data-date')).toBe(tomorrow);
    expect(wrapper.find('[role="gridcell"][aria-selected="true"]').attributes('data-date')).toBe(tomorrow);
    // "Oggi" is where the user already is.
    expect(wrapper.find<HTMLButtonElement>('.today-btn').element.disabled).toBe(true);
    wrapper.unmount();
  });

  it('is laid out wide, for the whole year, with the day in a narrower column', async () => {
    const wrapper = await mountPage();
    expect(wrapper.find('main').classes()).toEqual(expect.arrayContaining(['page', 'page-wide']));
    wrapper.unmount();
  });

  it('the empty state of today names the companion that is on the timer', async () => {
    callMock.mockImplementation((async (request: Request) => {
      if (request.type === 'get_day') return { type: 'day', day: emptyDay(request.date) };
      return respond(request);
    }) as unknown as typeof call);
    const withCat = await mountPage();
    expect(withCat.find('.empty').text()).toBe('Ancora nessun pomodoro oggi. Il gatto ti aspetta al timer.');
    withCat.unmount();

    state.prefs.character.id = 'penguin';
    const withPenguin = await mountPage();
    expect(withPenguin.find('.empty').text()).toBe('Ancora nessun pomodoro oggi. Il pinguino ti aspetta al timer.');
    withPenguin.unmount();
  });

  it('after a delete the keyboard lands on the next row, not on the page', async () => {
    let day = makeDay();
    callMock.mockImplementation((async (request: Request) => {
      if (request.type === 'get_day') return { type: 'day', day };
      if (request.type === 'delete_session') {
        day = makeDay({ sessions: day.sessions.filter((s) => s.id !== request.id) });
        return { type: 'ok' };
      }
      return respond(request);
    }) as unknown as typeof call);
    const wrapper = await mountPage();
    const deleteButtons = () => wrapper.findAll('[data-test="session-delete"]');
    expect(deleteButtons()).toHaveLength(3);

    // The first focus session goes: the one that follows takes its place.
    await deleteButtons()[0].trigger('click');
    await wrapper.find('[data-test="confirm-yes"]').trigger('click');
    await flushPromises();
    expect(deleteButtons()).toHaveLength(2);
    expect(document.activeElement).toBe(deleteButtons()[0].element);

    // The last one goes: the row before it.
    await deleteButtons()[1].trigger('click');
    await wrapper.find('[data-test="confirm-yes"]').trigger('click');
    await flushPromises();
    expect(deleteButtons()).toHaveLength(1);
    expect(document.activeElement).toBe(deleteButtons()[0].element);

    // No focus session left to delete: the heading of the day.
    await deleteButtons()[0].trigger('click');
    await wrapper.find('[data-test="confirm-yes"]').trigger('click');
    await flushPromises();
    expect(deleteButtons()).toHaveLength(0);
    expect(document.activeElement).toBe(wrapper.find('.day h2').element);
    expect(document.activeElement).not.toBe(document.body);
    wrapper.unmount();
  });

  it('reloads after a session was edited or deleted', async () => {
    const wrapper = await mountPage();
    const row = wrapper.find('.timeline > li');
    await row.find('button[aria-label^="Modifica"]').trigger('click');
    await row.find('input').setValue('Nuovo task');
    await row.find('form').trigger('submit');
    await flushPromises();
    expect(requests('update_session_task')).toEqual([{ type: 'update_session_task', id: 's1', task: 'Nuovo task' }]);
    expect(requests('get_day')).toHaveLength(2);

    await wrapper.find('.timeline > li button[aria-label^="Elimina"]').trigger('click');
    expect(requests('delete_session')).toHaveLength(0);
    await wrapper.find('[data-test="confirm-yes"]').trigger('click');
    await flushPromises();
    expect(requests('delete_session')).toEqual([{ type: 'delete_session', id: 's1' }]);
    expect(requests('get_day')).toHaveLength(3);
    wrapper.unmount();
  });

  it('shows an error with a retry when the history cannot be read', async () => {
    callMock.mockRejectedValue(new Error('boom'));
    const wrapper = await mountPage();
    expect(wrapper.find('[role="alert"]').text()).toContain('Non riesco a leggere lo storico');
    expect(toast).toHaveBeenCalledWith(expect.any(String), 'error');

    serve();
    await wrapper.find('[role="alert"] button').trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.findAll('[role="gridcell"]')).toHaveLength(367);
    wrapper.unmount();
  });
});
