import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type { Request } from '@/types';
import { TODAY, emptyDay, makeDay, makeStats, shift } from '@/components/__tests__/historyFixtures';

vi.mock('@/stores/app', async () => {
  const { reactive } = await import('vue');
  return {
    app: reactive({ dataVersion: 0 }),
    call: vi.fn(),
    setTodayGoal: vi.fn(async () => undefined),
    localDate: (d?: Date) => {
      if (!d) return '2026-12-09';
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
const state = app as unknown as { dataVersion: number };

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
