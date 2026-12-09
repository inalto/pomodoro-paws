import { expect, test } from '@playwright/test';
import { focusAndSkipBreak, goTo, hook, openApp, runPhase, setTask } from './helpers';

test('core loop: task, focus, break proposed, skip the break, long break after four focus sessions', async ({ page }) => {
  await openApp(page);
  await expect(hook(page, 'timer-hint')).toHaveText('Il gatto è pronto. Premi Start quando lo sei anche tu.');
  await expect(hook(page, 'timer-time')).toHaveText('25:00');

  // First focus: the task is shown as text while the session runs, markup included.
  await setTask(page, 'Scrivere la <b>relazione</b>');
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'task-text')).toHaveText('Scrivere la <b>relazione</b>');
  await expect(hook(page, 'timer-character').locator('svg')).toHaveAttribute('data-pk-current-state', 'focus');

  await page.clock.fastForward('25:01');

  // The session is recorded and the short break is proposed, not started.
  await expect(hook(page, 'done-message')).toHaveText('Ottimo lavoro! Pausa di 5 minuti?');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'short_break');
  await expect(hook(page, 'timer-time')).toHaveText('05:00');
  await expect(hook(page, 'timer-primary')).toContainText('Start');
  await expect(hook(page, 'goal-text')).toContainText('1 pomodoro oggi');
  await expect(hook(page, 'cycle-dots').locator('.is-done')).toHaveCount(1);

  // Skip the break: back on focus, nothing running.
  await hook(page, 'done-skip').click();
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'focus');
  await expect(hook(page, 'timer-time')).toHaveText('25:00');
  await expect(hook(page, 'cycle-dots').locator('.is-done')).toHaveCount(1);

  await focusAndSkipBreak(page, 'Email');
  await focusAndSkipBreak(page, 'Email');

  // The fourth focus leads to the long break.
  await setTask(page, 'Scrivere la <b>relazione</b>');
  await runPhase(page, 25);
  await expect(hook(page, 'done-message')).toHaveText('Ottimo lavoro! Pausa di 15 minuti?');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'long_break');
  await expect(hook(page, 'timer-time')).toHaveText('15:00');
  await expect(hook(page, 'goal-text')).toContainText('4 pomodori oggi');

  // Take the long break: the character relaxes, and afterwards a new cycle starts from zero.
  await hook(page, 'done-start').click();
  await expect(hook(page, 'timer-character').locator('svg')).toHaveAttribute('data-pk-current-state', 'break');
  await page.clock.fastForward('15:01');
  await expect(hook(page, 'done-message')).toHaveText('Pronto per un altro focus?');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'focus');
  await expect(hook(page, 'cycle-dots').locator('.is-done')).toHaveCount(0);

  // All of it is in the history: four completed focus sessions and the long break.
  await goTo(page, 'history');
  const rows = page.locator('.day .session');
  await expect(rows).toHaveCount(5);
  await expect(rows.filter({ hasText: 'Focus' })).toHaveCount(4);
  await expect(rows.first()).toContainText('09:00–09:25');
  await expect(rows.first()).toContainText('25 min');
  await expect(rows.first()).toContainText('completata');
  await expect(rows.last()).toContainText('Pausa lunga');
});

test('a skipped focus is recorded as interrupted and does not advance the cycle', async ({ page }) => {
  await openApp(page);
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await page.clock.fastForward('10:00');
  await hook(page, 'timer-skip').click();
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'short_break');
  await expect(hook(page, 'cycle-dots').locator('.is-done')).toHaveCount(0);
  await expect(hook(page, 'goal-text')).toContainText('0 pomodori oggi');

  await goTo(page, 'history');
  await expect(page.locator('.day .session')).toHaveCount(1);
  await expect(page.locator('.day .session')).toContainText('interrotta');
});
