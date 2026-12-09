import { expect, test } from '@playwright/test';
import { focusAndSkipBreak, hook, openApp } from './helpers';

test('the daily goal is asked once a day and tracked as pomodoros are closed', async ({ page }) => {
  await openApp(page, { goal: 'keep-open' });

  const prompt = hook(page, 'goal-prompt');
  await expect(prompt).toContainText('Quanti pomodori vuoi chiudere oggi?');
  await expect(hook(page, 'goal-input')).toHaveValue('8');
  await hook(page, 'goal-input').fill('2');
  await hook(page, 'goal-submit').click();
  await expect(prompt).toBeHidden();
  await expect(hook(page, 'goal-text')).toContainText('0 di 2 pomodori oggi');

  await focusAndSkipBreak(page, 'Studio');
  await expect(hook(page, 'goal-text')).toContainText('1 di 2 pomodori oggi');

  // Same day, new visit: the question is not asked again and the goal is still there.
  await page.reload();
  await expect(hook(page, 'timer-primary')).toBeVisible();
  await expect(hook(page, 'goal-text')).toContainText('1 di 2 pomodori oggi');
  await expect(prompt).toBeHidden();

  await focusAndSkipBreak(page, 'Studio');
  await expect(hook(page, 'goal-text')).toContainText('Obiettivo raggiunto');
  await expect(hook(page, 'goal-text')).toContainText('2 di 2 pomodori oggi');
  await expect(hook(page, 'toast').filter({ hasText: 'Obiettivo di oggi raggiunto' })).toBeVisible();

  // The goal can be changed from the strip under the timer.
  await hook(page, 'goal-progress').click();
  await expect(prompt).toBeVisible();
  await hook(page, 'goal-input').fill('5');
  await hook(page, 'goal-submit').click();
  await expect(hook(page, 'goal-text')).toContainText('2 di 5 pomodori oggi');
});

test('the goal question comes back the next day and proposes the last choice', async ({ page }) => {
  await openApp(page, { goal: 3 });
  await expect(hook(page, 'goal-text')).toContainText('0 di 3 pomodori oggi');

  await page.clock.fastForward('24:00:00');
  await page.reload();
  await expect(hook(page, 'goal-prompt')).toBeVisible();
  await expect(hook(page, 'goal-input')).toHaveValue('3');
});

test('"non chiedermelo più" turns the question off', async ({ page }) => {
  await openApp(page, { goal: 'keep-open' });
  await hook(page, 'goal-dont-ask').check();
  await hook(page, 'goal-dismiss').click();
  await expect(hook(page, 'goal-prompt')).toBeHidden();

  await page.clock.fastForward('24:00:00');
  await page.reload();
  await expect(hook(page, 'timer-primary')).toBeVisible();
  await expect(hook(page, 'goal-text')).toContainText('0 pomodori oggi');
  await expect(hook(page, 'goal-prompt')).toBeHidden();
});
