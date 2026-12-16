// Accent colours (Personalizza → Colori d'accento) and the mini window's panel: a pick changes the
// tokens of its own phase only, survives a reload, reaches the mini window, and can be undone; the
// section passes an axe scan and does not overflow on a phone; the mini panel is painted with the
// page background chosen in Personalizza.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { goTo, openApp } from './helpers';

const token = (page: Page, name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

const slot = (page: Page, key: string) => page.getByTestId(`accent-${key}`);

test('a pick recolours its own phase, is kept over a reload, and reset brings the built-in colours back', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'customize');
  const before = { focus: await token(page, '--focus-accent'), short: await token(page, '--short-accent'), long: await token(page, '--long-accent') };
  await expect(page.getByTestId('accent-reset')).toBeDisabled();

  await slot(page, 'accent').getByRole('radio').nth(5).check({ force: true });
  await expect.poll(() => token(page, '--focus-accent')).not.toBe(before.focus);
  expect(await token(page, '--short-accent')).toBe(before.short);
  expect(await token(page, '--long-accent')).toBe(before.long);

  await slot(page, 'accentShort').getByRole('radio').nth(3).check({ force: true });
  await expect.poll(() => token(page, '--short-accent')).not.toBe(before.short);
  const picked = { focus: await token(page, '--focus-accent'), short: await token(page, '--short-accent') };

  await page.reload();
  await goTo(page, 'customize');
  await expect.poll(() => token(page, '--focus-accent')).toBe(picked.focus);
  expect(await token(page, '--short-accent')).toBe(picked.short);
  await expect(slot(page, 'accent').getByRole('radio').nth(5)).toBeChecked();

  await page.getByTestId('accent-reset').click();
  await expect.poll(() => token(page, '--focus-accent')).toBe(before.focus);
  expect(await token(page, '--short-accent')).toBe(before.short);
  await expect(slot(page, 'accent').getByRole('radio').first()).toBeChecked();
});

test('the section passes an axe scan with a picked accent, and fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openApp(page);
  await goTo(page, 'customize');
  await slot(page, 'accent').getByRole('radio').nth(2).check({ force: true });
  await slot(page, 'accentLong').getByRole('radio').nth(6).check({ force: true });
  await expect(page.getByTestId('accent-reset')).toBeEnabled();
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});

test('the mini window follows the accent and wears the chosen page background', async ({ page }) => {
  await openApp(page);
  await goTo(page, 'customize');
  await slot(page, 'accent').getByRole('radio').nth(5).check({ force: true });
  await expect.poll(() => token(page, '--focus-accent')).not.toBe('');
  const accent = await token(page, '--focus-accent');
  const pageBackground = await page.locator('[data-background]').first().evaluate((el) => getComputedStyle(el).backgroundColor);

  await page.setViewportSize({ width: 180, height: 180 });
  await page.goto('/#/mini');
  const panel = page.locator('[data-test="mini-panel"]');
  await expect(panel).toBeVisible();
  expect(await token(page, '--focus-accent')).toBe(accent);
  expect(await panel.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(pageBackground);
  expect(await panel.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
});
