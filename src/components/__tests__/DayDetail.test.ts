import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { makeDay, emptyDay, TODAY } from './historyFixtures';

vi.mock('@/stores/app', () => ({
  call: vi.fn(async () => ({ type: 'ok' })),
  setTodayGoal: vi.fn(async () => undefined),
}));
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
          props.open
            ? h('div', { role: 'alertdialog', 'data-test': 'confirm' }, [
                h('p', props.title),
                h('p', props.message),
                h('button', { 'data-test': 'confirm-yes', onClick: () => emit('confirm') }, props.confirmLabel),
                h('button', { 'data-test': 'confirm-no', onClick: () => emit('cancel') }, props.cancelLabel),
              ])
            : null;
      },
    }),
  };
});

import DayDetail from '@/components/DayDetail.vue';
import { call, setTodayGoal } from '@/stores/app';
import { toast } from '@/toast';

const callMock = vi.mocked(call);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DayDetail', () => {
  it('shows the date, goal vs done, the focus time and the time per task', () => {
    const wrapper = mount(DayDetail, { props: { day: makeDay() } });
    expect(wrapper.find('h2').text()).toBe('mercoledì 9 dicembre 2026');
    const summary = wrapper.find('.summary').text();
    expect(summary).toContain('2 di 8');
    expect(summary).toContain('50 min');
    expect(wrapper.find('progress').attributes('aria-label')).toBe('2 pomodori chiusi su 8');

    const tasks = wrapper.findAll('.tasks .task');
    expect(tasks).toHaveLength(3);
    expect(tasks[0].text()).toContain('Scrivere la tesi');
    expect(tasks[0].text()).toContain('25 min');
    expect(tasks[1].text()).toContain('Senza task');
    expect(tasks[2].text()).toContain('4 min');
  });

  it('lists the sessions in order, with phase, duration and whether they were completed', () => {
    const wrapper = mount(DayDetail, { props: { day: makeDay() } });
    const rows = wrapper.findAll('.timeline > li');
    expect(rows).toHaveLength(4);
    expect(rows[0].text()).toContain('14:05–14:30');
    expect(rows[0].text()).toContain('Focus');
    expect(rows[0].text()).toContain('Scrivere la tesi');
    expect(rows[0].text()).toContain('completata');
    expect(rows[1].text()).toContain('Pausa breve');
    expect(rows[3].text()).toContain('interrotta');
    // Only focus sessions can be edited or deleted.
    expect(rows[0].findAll('button')).toHaveLength(2);
    expect(rows[1].findAll('button')).toHaveLength(0);
    for (const button of rows[0].findAll('button')) expect(button.attributes('aria-label')).toContain('14:05');
  });

  it('renders task text literally', () => {
    const day = makeDay();
    day.sessions[0].task = '<b>grassetto</b>';
    day.by_task[0].task = '<b>grassetto</b>';
    const wrapper = mount(DayDetail, { props: { day } });
    expect(wrapper.find('.timeline b').exists()).toBe(false);
    expect(wrapper.find('.tasks b').exists()).toBe(false);
    expect(wrapper.find('.timeline > li').text()).toContain('<b>grassetto</b>');
  });

  it('has a friendly empty state', () => {
    const past = mount(DayDetail, { props: { day: emptyDay('2026-12-01') } });
    expect(past.text()).toContain('Ancora nessun pomodoro in questo giorno.');
    expect(past.text()).toContain('Nessun obiettivo');
    expect(past.find('.timeline').exists()).toBe(false);
    expect(past.find('form').exists()).toBe(false);
  });

  it('editing a task calls update_session_task and asks the owner to reload', async () => {
    const wrapper = mount(DayDetail, { props: { day: makeDay() }, attachTo: document.body });
    const row = wrapper.findAll('.timeline > li')[0];
    await row.find('button[aria-label^="Modifica"]').trigger('click');
    await flushPromises();
    const input = row.find('input');
    expect((input.element as HTMLInputElement).value).toBe('Scrivere la tesi');
    expect(document.activeElement).toBe(input.element);
    await input.setValue('  Capitolo 2  ');
    await row.find('form').trigger('submit');
    await flushPromises();
    expect(callMock).toHaveBeenCalledWith({ type: 'update_session_task', id: 's1', task: 'Capitolo 2' }, 'session');
    expect(wrapper.emitted('changed')).toHaveLength(1);
    expect(row.find('input').exists()).toBe(false);
    wrapper.unmount();
  });

  it('Escape leaves the editor without saving; an unchanged task is not sent', async () => {
    const wrapper = mount(DayDetail, { props: { day: makeDay() } });
    const row = wrapper.findAll('.timeline > li')[0];
    await row.find('button[aria-label^="Modifica"]').trigger('click');
    await row.find('input').setValue('Altro');
    await row.find('form').trigger('keydown', { key: 'Escape' });
    expect(row.find('input').exists()).toBe(false);
    await row.find('button[aria-label^="Modifica"]').trigger('click');
    await row.find('form').trigger('submit');
    await flushPromises();
    expect(callMock).not.toHaveBeenCalled();
  });

  it('the empty state of today names the cat, or says what its owner gives it for another companion', () => {
    const day = { ...emptyDay(TODAY) };
    const cat = mount(DayDetail, { props: { day, isToday: true } });
    expect(cat.find('.empty').text()).toBe('Ancora nessun pomodoro oggi. Il gatto ti aspetta al timer.');
    const other = mount(DayDetail, {
      props: { day, isToday: true, emptyToday: 'Ancora nessun pomodoro oggi. La volpe ti aspetta al timer.' },
    });
    expect(other.find('.empty').text()).toBe('Ancora nessun pomodoro oggi. La volpe ti aspetta al timer.');
    expect(other.text()).not.toMatch(/gatto/i);
    // Another day is not about the companion at all.
    const past = mount(DayDetail, { props: { day, isToday: false, emptyToday: 'x' } });
    expect(past.find('.empty').text()).toBe('Ancora nessun pomodoro in questo giorno.');
  });

  it('delete asks for confirmation first', async () => {
    const wrapper = mount(DayDetail, { props: { day: makeDay() } });
    const row = wrapper.findAll('.timeline > li')[0];
    expect(wrapper.find('[data-test="confirm"]').exists()).toBe(false);
    await row.find('button[aria-label^="Elimina"]').trigger('click');
    expect(callMock).not.toHaveBeenCalled();
    expect(wrapper.find('[data-test="confirm"]').text()).toContain('14:05');

    await wrapper.find('[data-test="confirm-no"]').trigger('click');
    await flushPromises();
    expect(callMock).not.toHaveBeenCalled();
    expect(wrapper.find('[data-test="confirm"]').exists()).toBe(false);

    await row.find('button[aria-label^="Elimina"]').trigger('click');
    await wrapper.find('[data-test="confirm-yes"]').trigger('click');
    await flushPromises();
    expect(callMock).toHaveBeenCalledTimes(1);
    expect(callMock).toHaveBeenCalledWith({ type: 'delete_session', id: 's1' }, 'ok');
    expect(wrapper.emitted('changed')).toHaveLength(1);
    expect(wrapper.find('[data-test="confirm"]').exists()).toBe(false);
  });

  it('reports a failed change and does not ask for a reload', async () => {
    callMock.mockRejectedValueOnce(new Error('no'));
    const wrapper = mount(DayDetail, { props: { day: makeDay() } });
    await wrapper.find('button[aria-label^="Elimina"]').trigger('click');
    await wrapper.find('[data-test="confirm-yes"]').trigger('click');
    await flushPromises();
    expect(toast).toHaveBeenCalledWith('Non sono riuscito a eliminare la sessione.', 'error');
    expect(wrapper.emitted('changed')).toBeUndefined();
  });

  it("lets you change today's goal, and only today's", async () => {
    const wrapper = mount(DayDetail, { props: { day: makeDay({ date: TODAY }), isToday: true } });
    const input = wrapper.find('input[type="number"]');
    expect((input.element as HTMLInputElement).value).toBe('8');
    await input.setValue('6');
    await wrapper.find('form.goal-form').trigger('submit');
    await flushPromises();
    expect(setTodayGoal).toHaveBeenCalledWith(6);
    await input.setValue('');
    await wrapper.find('form.goal-form').trigger('submit');
    await flushPromises();
    expect(setTodayGoal).toHaveBeenLastCalledWith(null);
    expect(wrapper.emitted('changed')).toHaveLength(2);
  });
});
