import { expect, test } from '@playwright/test';
import { goTo, hook, openApp } from './helpers';

test('settings apply at once and survive a reload', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'settings');

  const focus = page.getByTestId('stepper-focus_min').locator('input');
  await expect(focus).toHaveValue('25');
  await focus.fill('50');
  await focus.press('Tab');

  // No save button: the idle timer already shows the new duration.
  await goTo(page, 'timer');
  await expect(hook(page, 'timer-time')).toHaveText('50:00');

  await page.reload();
  await expect(hook(page, 'timer-time')).toHaveText('50:00');
  await goTo(page, 'settings');
  await expect(page.getByTestId('stepper-focus_min').locator('input')).toHaveValue('50');
});

test('a preset changes the three durations together; out-of-range values are clamped', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'settings');

  await page.getByRole('radio', { name: /Studio leggero/ }).check();
  await expect(page.getByTestId('stepper-focus_min').locator('input')).toHaveValue('15');
  await expect(page.getByTestId('stepper-short_break_min').locator('input')).toHaveValue('3');
  await expect(page.getByTestId('stepper-long_break_min').locator('input')).toHaveValue('10');

  const focus = page.getByTestId('stepper-focus_min').locator('input');
  await focus.fill('999');
  await focus.press('Tab');
  await expect(focus).toHaveValue('180');

  await goTo(page, 'timer');
  await expect(hook(page, 'timer-time')).toHaveText('180:00');
});

test('a running session keeps its duration when the settings change', async ({ page }) => {
  await openApp(page);
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await goTo(page, 'settings');
  await expect(page.getByTestId('running-note')).toBeVisible();
  const focus = page.getByTestId('stepper-focus_min').locator('input');
  await focus.fill('50');
  await focus.press('Tab');
  await expect(focus).toHaveValue('50');

  await goTo(page, 'timer');
  await expect(hook(page, 'timer-time')).toHaveText(/^(25:00|24:5\d)$/);
});

test('the theme choice is applied at once and remembered', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await goTo(page, 'settings');
  await page.getByRole('radio', { name: 'Scuro' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
