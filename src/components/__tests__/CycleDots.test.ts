import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import CycleDots from '@/components/CycleDots.vue';

describe('CycleDots', () => {
  it('shows the completed focus sessions of the cycle, with a text alternative', () => {
    const w = mount(CycleDots, { props: { done: 2, total: 4 } });
    expect(w.findAll('.dot')).toHaveLength(4);
    expect(w.findAll('.dot.is-done')).toHaveLength(2);
    const root = w.find('[data-test="cycle-dots"]');
    expect(root.attributes('role')).toBe('img');
    expect(root.attributes('aria-label')).toBe('Ciclo: 2 focus completati su 4 prima della pausa lunga');
  });

  it('never shows more done than there are, nor less than one dot', () => {
    expect(mount(CycleDots, { props: { done: 9, total: 4 } }).findAll('.dot.is-done')).toHaveLength(4);
    expect(mount(CycleDots, { props: { done: -1, total: 0 } }).findAll('.dot')).toHaveLength(1);
  });
});
