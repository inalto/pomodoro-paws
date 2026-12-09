import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import PacedSlot from '@/components/PacedSlot.vue';
import { PACED_PER_FRAME } from './paced';

const FRAME = 16;

/** `count` pictures, each waiting for its turn; `first` names the ones that do not wait. */
const Gallery = defineComponent({
  props: { count: { type: Number, required: true }, first: { type: Array, default: () => [] } },
  setup(props) {
    return () => Array.from({ length: props.count }, (_, i) =>
      h(PacedSlot, { key: i, first: props.first.includes(i) }, () => h('i', { class: 'pic', 'data-n': i })));
  },
});

describe('drawing in turn', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const drawn = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('.pic').map((p) => Number(p.attributes('data-n')));

  it('draws a couple of pictures per frame, in order, until all are there', async () => {
    const wrapper = mount(Gallery, { props: { count: 5 } });
    expect(drawn(wrapper)).toEqual([]);

    await vi.advanceTimersByTimeAsync(FRAME);
    expect(drawn(wrapper)).toEqual([0, 1].slice(0, PACED_PER_FRAME));
    await vi.advanceTimersByTimeAsync(FRAME);
    expect(drawn(wrapper)).toEqual([0, 1, 2, 3]);
    await vi.advanceTimersByTimeAsync(FRAME);
    expect(drawn(wrapper)).toEqual([0, 1, 2, 3, 4]);
    wrapper.unmount();
  });

  it('draws at once what was asked first', async () => {
    const wrapper = mount(Gallery, { props: { count: 4, first: [2] } });
    expect(drawn(wrapper)).toEqual([2]);
    await vi.advanceTimersByTimeAsync(2 * FRAME);
    expect(drawn(wrapper)).toEqual([0, 1, 2, 3]);
    wrapper.unmount();
  });

  it('a picture removed before its turn gives the turn to the next one', async () => {
    const wrapper = mount(Gallery, { props: { count: 4 } });
    await wrapper.setProps({ count: 0 });
    const other = mount(Gallery, { props: { count: 2 } });
    await vi.advanceTimersByTimeAsync(FRAME);
    expect(drawn(other)).toEqual([0, 1]);
    expect(drawn(wrapper)).toEqual([]);
    wrapper.unmount();
    other.unmount();
  });
});
