import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import Heatmap from '@/components/Heatmap.vue';
import { TODAY, makeHeatmap, shift } from './historyFixtures';

function mountHeatmap(selected = TODAY, filled: Record<string, number> = { [TODAY]: 5 }) {
  return mount(Heatmap, { props: { cells: makeHeatmap(TODAY, filled), selected }, attachTo: document.body });
}

function tabbable(wrapper: ReturnType<typeof mountHeatmap>): string[] {
  return wrapper.findAll('[role="gridcell"][tabindex="0"]').map((c) => c.attributes('data-date') ?? '');
}

async function press(wrapper: ReturnType<typeof mountHeatmap>, key: string, init: KeyboardEventInit = {}) {
  await wrapper.find('[role="grid"]').trigger('keydown', { key, ...init });
  await wrapper.vm.$nextTick();
}

describe('Heatmap', () => {
  it('renders 7 rows × 53 columns, with future days hidden from everyone', () => {
    const wrapper = mountHeatmap();
    expect(wrapper.find('[role="grid"]').exists()).toBe(true);
    const rows = wrapper.findAll('[role="row"]');
    expect(rows).toHaveLength(7);
    for (const row of rows) expect(row.findAll('.cell')).toHaveLength(53);
    // 2026-12-09 is a Wednesday: Thursday…Sunday of the last week are in the future.
    expect(wrapper.findAll('[role="gridcell"]')).toHaveLength(371 - 4);
    const future = wrapper.findAll('.cell.future');
    expect(future).toHaveLength(4);
    for (const cell of future) {
      expect(cell.attributes('aria-hidden')).toBe('true');
      expect(cell.attributes('tabindex')).toBeUndefined();
      expect(cell.attributes('role')).toBeUndefined();
    }
    wrapper.unmount();
  });

  it('labels every cell with the date, the count and the focus time, and uses the heat level', () => {
    const wrapper = mountHeatmap();
    const cell = wrapper.find(`[data-date="${TODAY}"]`);
    expect(cell.attributes('aria-label')).toBe('mercoledì 9 dicembre 2026: 5 pomodori, 2 h 5 min di focus (oggi)');
    expect(cell.attributes('title')).toBe(cell.attributes('aria-label'));
    expect(cell.attributes('data-level')).toBe('3');
    expect(cell.attributes('aria-current')).toBe('date');
    const empty = wrapper.find(`[data-date="${shift(TODAY, -1)}"]`);
    expect(empty.attributes('aria-label')).toBe('martedì 8 dicembre 2026: nessun pomodoro');
    expect(empty.attributes('data-level')).toBe('0');
    wrapper.unmount();
  });

  it('shows weekday labels, month labels and the legend', () => {
    const wrapper = mountHeatmap();
    const headers = wrapper.findAll('[role="rowheader"]');
    expect(headers).toHaveLength(7);
    expect(headers[0].text()).toContain('lun');
    expect(headers[2].text()).toContain('mer');
    expect(headers[4].text()).toContain('ven');
    const months = wrapper.findAll('.month').map((m) => m.text());
    expect(months.length).toBeGreaterThanOrEqual(12);
    expect(months[months.length - 1]).toBe('dic');
    expect(wrapper.find('.legend').text()).toContain('Meno');
    expect(wrapper.find('.legend').text()).toContain('Di più');
    expect(wrapper.findAll('.legend .swatch')).toHaveLength(5);
    wrapper.unmount();
  });

  it('marks the selected cell and keeps exactly one cell in the tab order', () => {
    const wrapper = mountHeatmap(shift(TODAY, -3));
    expect(tabbable(wrapper)).toEqual([shift(TODAY, -3)]);
    const selected = wrapper.findAll('[aria-selected="true"]');
    expect(selected).toHaveLength(1);
    expect(selected[0].attributes('data-date')).toBe(shift(TODAY, -3));
    wrapper.unmount();
  });

  it('arrow keys move by day and by week, across week boundaries', async () => {
    // Monday of the current week.
    const monday = shift(TODAY, -2);
    const wrapper = mountHeatmap(monday);
    await press(wrapper, 'ArrowUp'); // Monday → Sunday of the previous week
    expect(tabbable(wrapper)).toEqual([shift(monday, -1)]);
    expect((document.activeElement as HTMLElement).dataset.date).toBe(shift(monday, -1));
    await press(wrapper, 'ArrowDown'); // back over the boundary
    expect(tabbable(wrapper)).toEqual([monday]);
    await press(wrapper, 'ArrowLeft');
    expect(tabbable(wrapper)).toEqual([shift(monday, -7)]);
    await press(wrapper, 'ArrowRight');
    expect(tabbable(wrapper)).toEqual([monday]);
    // Moving the focus does not select.
    expect(wrapper.emitted('select')).toBeUndefined();
    wrapper.unmount();
  });

  it('never moves onto a future cell or before the first day', async () => {
    const wrapper = mountHeatmap(TODAY);
    await press(wrapper, 'ArrowDown');
    expect(tabbable(wrapper)).toEqual([TODAY]);
    await press(wrapper, 'ArrowRight');
    expect(tabbable(wrapper)).toEqual([TODAY]);

    // Friday of last week + one week would be a future Friday: stop on today instead.
    await wrapper.setProps({ selected: shift(TODAY, -5) });
    await press(wrapper, 'ArrowRight');
    expect(tabbable(wrapper)).toEqual([TODAY]);

    const first = makeHeatmap()[0].date;
    await wrapper.setProps({ selected: first });
    await press(wrapper, 'ArrowUp');
    await press(wrapper, 'ArrowLeft');
    expect(tabbable(wrapper)).toEqual([first]);
    expect(wrapper.findAll('[tabindex="0"]')).toHaveLength(1);
    wrapper.unmount();
  });

  it('Home and End move along the weekday row; with Ctrl to the first day and to today', async () => {
    const cells = makeHeatmap();
    const wrapper = mountHeatmap(shift(TODAY, -14)); // a Wednesday
    await press(wrapper, 'Home');
    expect(tabbable(wrapper)).toEqual([cells[2].date]);
    await press(wrapper, 'End');
    expect(tabbable(wrapper)).toEqual([TODAY]);
    await press(wrapper, 'Home', { ctrlKey: true });
    expect(tabbable(wrapper)).toEqual([cells[0].date]);
    await press(wrapper, 'End', { ctrlKey: true });
    expect(tabbable(wrapper)).toEqual([TODAY]);

    // On a Friday row the last real day is last week's Friday.
    await wrapper.setProps({ selected: shift(TODAY, -12) });
    await press(wrapper, 'End');
    expect(tabbable(wrapper)).toEqual([shift(TODAY, -5)]);
    wrapper.unmount();
  });

  it('Enter, Space and click select the day', async () => {
    const wrapper = mountHeatmap(TODAY);
    await press(wrapper, 'ArrowLeft');
    await press(wrapper, 'Enter');
    await press(wrapper, 'ArrowUp');
    await press(wrapper, ' ');
    await wrapper.find(`[data-date="${shift(TODAY, -20)}"]`).trigger('click');
    expect(wrapper.emitted('select')).toEqual([[shift(TODAY, -7)], [shift(TODAY, -8)], [shift(TODAY, -20)]]);
    expect(tabbable(wrapper)).toEqual([shift(TODAY, -20)]);
    wrapper.unmount();
  });
});
