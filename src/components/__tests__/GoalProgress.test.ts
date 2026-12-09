import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import GoalProgress from '@/components/GoalProgress.vue';
import { t } from '@/i18n';

describe('GoalProgress', () => {
  it('draws one tomato per pomodoro of the goal and fills the completed ones', () => {
    const w = mount(GoalProgress, { props: { pomodoros: 3, goal: 8 } });
    const tomatoes = w.findAll('.tomato');
    expect(tomatoes).toHaveLength(8);
    expect(tomatoes.filter((x) => x.classes().includes('is-done'))).toHaveLength(3);
    expect(w.find('[data-test="goal-text"]').text()).toBe('3 di 8 pomodori oggi');
    expect(w.find('[data-test="goal-tomatoes"]').attributes('aria-hidden')).toBe('true');
  });

  it('is one button whose name carries the numbers and the action', async () => {
    const w = mount(GoalProgress, { props: { pomodoros: 3, goal: 8 } });
    const button = w.find('button');
    expect(button.attributes('type')).toBe('button');
    expect(button.text()).toContain('3 di 8 pomodori oggi');
    expect(button.text()).toContain(t.timer.goal.change);
    await button.trigger('click');
    expect(w.emitted('edit')).toHaveLength(1);
  });

  it('switches to a slim bar for large goals', () => {
    const w = mount(GoalProgress, { props: { pomodoros: 5, goal: 20 } });
    expect(w.find('[data-test="goal-tomatoes"]').exists()).toBe(false);
    expect((w.find('.bar-fill').element as HTMLElement).style.width).toBe('25%');
  });

  it('says when the goal is reached, also when it is exceeded', () => {
    const w = mount(GoalProgress, { props: { pomodoros: 9, goal: 8 } });
    expect(w.find('[data-test="goal-text"]').text()).toContain(t.timer.goal.reached);
    expect(w.find('[data-test="goal-text"]').text()).toContain('9 di 8 pomodori oggi');
    expect(w.findAll('.tomato.is-done')).toHaveLength(8);
  });

  it('without a goal shows the count and invites to set one', () => {
    const w = mount(GoalProgress, { props: { pomodoros: 1, goal: null } });
    expect(w.find('[data-test="goal-text"]').text()).toBe('1 pomodoro oggi');
    expect(w.text()).toContain(t.timer.goal.setGoal);
    expect(w.find('.tomato').exists()).toBe(false);
    expect(w.find('.bar').exists()).toBe(false);
  });
});
