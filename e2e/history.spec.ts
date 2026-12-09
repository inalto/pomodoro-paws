import { expect, test } from '@playwright/test';
import { focusAndSkipBreak, goTo, openApp } from './helpers';

test('the heatmap shows today and the day detail lists time per task', async ({ page }) => {
  await openApp(page, { goal: 4 });
  await focusAndSkipBreak(page, 'Relazione');
  await focusAndSkipBreak(page, 'Email');
  await focusAndSkipBreak(page, 'Relazione');

  await goTo(page, 'history');

  // 53 weeks of squares; today's is coloured, selected and described in words.
  const today = page.locator('[role="gridcell"][data-date="2026-12-09"]');
  await expect(page.locator('[role="grid"] .cell')).toHaveCount(53 * 7);
  await expect(today).toHaveAttribute('data-level', '2');
  await expect(today).toHaveAttribute('aria-selected', 'true');
  await expect(today).toHaveAttribute('aria-label', /mercoledì 9 dicembre 2026: 3 pomodori, 1 h 15 min di focus/);

  // The day: totals, goal, and how long each task took.
  const day = page.locator('.day');
  await expect(day).toContainText('ercoledì 9 dicembre 2026');
  await expect(day).toContainText('3 di 4');
  const tasks = day.locator('.tasks .task');
  await expect(tasks).toHaveCount(2);
  await expect(tasks.nth(0)).toContainText('Relazione');
  await expect(tasks.nth(0)).toContainText('50 min');
  await expect(tasks.nth(0)).toContainText('2 pomodori');
  await expect(tasks.nth(1)).toContainText('Email');
  await expect(tasks.nth(1)).toContainText('25 min');
  await expect(day.locator('.session')).toHaveCount(3);

  // Yesterday is empty; the keyboard moves between days.
  await today.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator('[role="gridcell"][data-date="2026-12-08"]')).toHaveAttribute('aria-selected', 'true');
  await expect(day).toContainText('artedì 8 dicembre 2026');
  await expect(day.locator('.session')).toHaveCount(0);
});

test('a session can be renamed and deleted from the day detail; statistics follow', async ({ page }) => {
  await openApp(page);
  await focusAndSkipBreak(page, 'Bozza');
  await focusAndSkipBreak(page, 'Email');
  await goTo(page, 'history');

  const day = page.locator('.day');
  const first = day.locator('.session').first();
  await first.getByRole('button', { name: /Modifica/ }).click();
  await first.locator('input').fill('Relazione finale');
  await first.locator('input').press('Enter');
  await expect(day.locator('.tasks')).toContainText('Relazione finale');
  await expect(day.locator('.tasks')).not.toContainText('Bozza');

  await day.locator('.session').last().getByRole('button', { name: /Elimina/ }).click();
  await page.locator('dialog[open] [data-test="confirm-ok"]').click();
  await expect(day.locator('.session')).toHaveCount(1);

  await goTo(page, 'stats');
  const tiles = page.locator('.tiles');
  await expect(tiles).toContainText('1 pomodoro');
  await expect(tiles).toContainText('25 min di focus');
  await expect(page.locator('main')).toContainText('Relazione finale');
});
