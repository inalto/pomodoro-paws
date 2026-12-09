import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import GoalPrompt from '@/components/GoalPrompt.vue';
import { t } from '@/i18n';
import { installDialogPolyfill } from './dialogPolyfill';

beforeAll(installDialogPolyfill);

let wrapper: VueWrapper | undefined;
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
});

function render(props: Record<string, unknown> = {}) {
  wrapper = mount(GoalPrompt, { attachTo: document.body, props: { open: true, initial: 8, ...props } });
  return wrapper;
}

const field = (w: VueWrapper) => w.find('[data-test="goal-input"]').element as HTMLInputElement;

describe('GoalPrompt', () => {
  it('asks the daily question with the proposed number and its three answers', () => {
    const w = render();
    expect((w.find('dialog').element as HTMLDialogElement).open).toBe(true);
    expect(w.find('h2').text()).toBe('Quanti pomodori vuoi chiudere oggi?');
    expect(field(w).value).toBe('8');
    expect(w.find('[data-test="goal-submit"]').text()).toBe('Imposta');
    expect(w.find('[data-test="goal-dismiss"]').text()).toBe('Non oggi');
    expect(w.find('label').text()).toBe('Non chiedermelo più');
    expect(w.find('[data-test="goal-remove"]').exists()).toBe(false);
  });

  it('puts the focus on "Imposta", so Enter accepts the proposal', () => {
    const w = render();
    expect(document.activeElement).toBe(w.find('[data-test="goal-submit"]').element);
  });

  it('steps by one and stays between 1 and 48', async () => {
    const w = render({ initial: 47 });
    const up = w.find('[data-test="goal-increase"]');
    const down = w.find('[data-test="goal-decrease"]');
    expect(up.attributes('aria-label')).toBe(t.timer.goal.increase);
    expect(down.attributes('aria-label')).toBe(t.timer.goal.decrease);

    await up.trigger('click');
    await up.trigger('click');
    expect(field(w).value).toBe('48');
    expect(up.attributes('aria-disabled')).toBe('true');

    await w.setProps({ open: false });
    await w.setProps({ open: true, initial: 2 });
    await down.trigger('click');
    await down.trigger('click');
    expect(field(w).value).toBe('1');
    expect(down.attributes('aria-disabled')).toBe('true');
  });

  it('corrects a typed number that is out of range or not a number', async () => {
    const w = render();
    const input = w.find('[data-test="goal-input"]');
    await input.setValue('120');
    expect(field(w).value).toBe('48');
    await input.setValue('0');
    expect(field(w).value).toBe('1');
    await input.setValue('3.6');
    expect(field(w).value).toBe('4');
    await input.setValue('');
    expect(field(w).value).toBe('8');
  });

  it('"Imposta" reports the number, and whether not to ask again', async () => {
    const w = render();
    await w.find('[data-test="goal-increase"]').trigger('click');
    await w.find('form').trigger('submit');
    expect(w.emitted('submit')).toEqual([[9, false]]);

    await w.find('[data-test="goal-dont-ask"]').setValue(true);
    await w.find('form').trigger('submit');
    expect(w.emitted('submit')?.[1]).toEqual([9, true]);
  });

  it('"Non oggi" and Esc both dismiss', async () => {
    const w = render();
    await w.find('[data-test="goal-dismiss"]').trigger('click');
    expect(w.emitted('dismiss')).toEqual([[false]]);

    const cancel = new Event('cancel', { cancelable: true });
    w.find('dialog').element.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(w.emitted('dismiss')).toHaveLength(2);
    expect(w.emitted('submit')).toBeUndefined();
  });

  it('"Non oggi" with "Non chiedermelo più" ticked reports both', async () => {
    const w = render();
    await w.find('[data-test="goal-dont-ask"]').setValue(true);
    await w.find('[data-test="goal-dismiss"]').trigger('click');
    expect(w.emitted('dismiss')).toEqual([[true]]);
  });

  it('starts again from the proposal each time it opens', async () => {
    const w = render();
    await w.find('[data-test="goal-increase"]').trigger('click');
    await w.find('[data-test="goal-dont-ask"]').setValue(true);
    await w.setProps({ open: false });
    await w.setProps({ open: true });
    expect(field(w).value).toBe('8');
    expect((w.find('[data-test="goal-dont-ask"]').element as HTMLInputElement).checked).toBe(false);
  });

  it('in edit mode has Annulla, no "Non chiedermelo più", and can remove an existing goal', async () => {
    const w = render({ mode: 'edit', initial: 6, hasGoal: true });
    expect(w.find('h2').text()).toBe(t.timer.goal.editTitle);
    expect(w.find('[data-test="goal-dont-ask"]').exists()).toBe(false);
    expect(w.find('[data-test="goal-dismiss"]').text()).toBe(t.timer.goal.cancel);
    await w.find('[data-test="goal-remove"]').trigger('click');
    expect(w.emitted('remove')).toHaveLength(1);

    await w.setProps({ hasGoal: false });
    expect(w.find('[data-test="goal-remove"]').exists()).toBe(false);
  });
});
