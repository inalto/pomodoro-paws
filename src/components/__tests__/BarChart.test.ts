import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import BarChart from '@/components/BarChart.vue';

const week = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];

describe('BarChart', () => {
  it('draws one bar per non-zero value, scaled to the largest', () => {
    const data = week.map((label, i) => ({ label, name: `giorno ${label}`, value: [2, 0, 8, 4, 0, 0, 1][i] }));
    const wrapper = mount(BarChart, { props: { title: 'Per giorno', data } });
    const bars = wrapper.findAll('rect.bar');
    expect(bars).toHaveLength(4);
    const heights = bars.map((b) => Number(b.attributes('height')));
    expect(Math.max(...heights)).toBe(heights[1]);
    expect(heights[2]).toBeCloseTo(heights[1] / 2);
    expect(bars[1].find('title').text()).toBe('giorno mer: 8 pomodori');
    const svg = wrapper.find('svg');
    expect(svg.attributes('role')).toBe('img');
    expect(svg.attributes('aria-label')).toBe('Per giorno. massimo 8 pomodori: giorno mer.');
  });

  it('gives every value as text in a data table', () => {
    const data = week.map((label, i) => ({ label, value: i }));
    const wrapper = mount(BarChart, { props: { title: 'Per giorno', data } });
    const table = wrapper.find('table');
    // Hidden by a wrapper, which (unlike a table) really can be one pixel wide.
    expect(table.classes()).not.toContain('sr-only');
    expect(table.element.parentElement!.tagName).toBe('DIV');
    expect(table.element.parentElement!.classList.contains('sr-only')).toBe(true);
    expect(table.find('caption').text()).toBe('Per giorno');
    const rows = table.findAll('tbody tr');
    expect(rows).toHaveLength(7);
    expect(rows[6].find('th').text()).toBe('dom');
    expect(rows[6].find('td').text()).toBe('6');
  });

  it('renders sensibly when every value is zero', () => {
    const data = week.map((label) => ({ label, value: 0 }));
    const wrapper = mount(BarChart, { props: { title: 'Per giorno', data } });
    expect(wrapper.findAll('rect.bar')).toHaveLength(0);
    expect(wrapper.find('svg').text()).toContain('Ancora nessun dato');
    expect(wrapper.find('svg').attributes('aria-label')).toBe('Per giorno. Ancora nessun dato.');
    expect(wrapper.html()).not.toMatch(/NaN|Infinity/);
    expect(wrapper.findAll('tbody tr')).toHaveLength(7);
  });

  it('renders with no data at all', () => {
    const wrapper = mount(BarChart, { props: { title: 'Vuoto', data: [] } });
    expect(wrapper.find('svg').exists()).toBe(true);
    expect(wrapper.html()).not.toMatch(/NaN|Infinity/);
  });

  it('thins the axis labels and can print values', () => {
    const data = Array.from({ length: 24 }, (_, h) => ({ label: String(h), value: h === 9 ? 3 : 0 }));
    const thin = mount(BarChart, { props: { title: 'Ore', data, labelEvery: 3 } });
    const labels = thin.findAll('g > text.axis:not(.value)').map((l) => l.text());
    expect(labels).toEqual(['0', '3', '6', '9', '12', '15', '18', '21']);
    const values = mount(BarChart, { props: { title: 'Ore', data, showValues: true } });
    expect(values.findAll('text.value').map((v) => v.text())).toEqual(['3']);
  });
});
