import { expect, test, type Locator } from '@playwright/test';
import { goTo, hook, openApp } from './helpers';

/** The fur colour the engine gave the character inside `root`. */
const furColour = (root: Locator): Promise<string> =>
  root.locator('svg').evaluate((svg) => getComputedStyle(svg).getPropertyValue('--pk-fur').trim());

test('the chosen character, its colours and shapes, and the background persist', async ({ page }) => {
  await openApp(page);
  const onTimer = hook(page, 'timer-character').locator('[data-character]');
  const background = page.locator('[data-background]');
  await expect(onTimer).toHaveAttribute('data-character', 'cat');
  await expect(background).toHaveAttribute('data-background', 'paper');

  await goTo(page, 'customize');
  const characters = page.getByRole('radiogroup', { name: 'Personaggio' });
  await expect(characters.getByRole('radio')).toHaveCount(10);
  await expect(characters.getByRole('radio', { name: 'Gatto' })).toBeChecked();

  // Another character, with one colour and one shape changed.
  await characters.getByRole('radio', { name: 'Volpe' }).check();
  const stage = page.getByTestId('stage');
  await expect(stage.locator('[data-character]')).toHaveAttribute('data-character', 'fox');
  const tail = page.getByTestId('variant-tail').getByRole('radio');
  const fur = page.getByTestId('color-fur').getByRole('radio');
  await tail.nth(1).check();
  // The swatch is the visible part of the label; the radio itself is visually hidden.
  await page.getByTestId('color-fur').locator('label').nth(2).click();
  await expect(fur.nth(2)).toBeChecked();
  const chosen = await fur.nth(2).inputValue();
  expect(chosen).toMatch(/^#[0-9a-f]{6}$/);
  await expect.poll(() => furColour(stage)).toBe(chosen);

  // And another background.
  await page.getByRole('radio', { name: 'Cielo stellato' }).check();
  await expect(background).toHaveAttribute('data-background', 'night');

  await goTo(page, 'timer');
  await expect(onTimer).toHaveAttribute('data-character', 'fox');

  // A new visit finds everything as it was left.
  await page.reload();
  await expect(onTimer).toHaveAttribute('data-character', 'fox');
  await expect(background).toHaveAttribute('data-background', 'night');
  expect(await furColour(hook(page, 'timer-character'))).toBe(chosen);
  await goTo(page, 'customize');
  await expect(characters.getByRole('radio', { name: 'Volpe' })).toBeChecked();
  await expect(tail.nth(1)).toBeChecked();
  await expect(fur.nth(2)).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Cielo stellato' })).toBeChecked();

  // Going back to the cat and returning to the fox finds the fox as it was customised.
  await characters.getByRole('radio', { name: 'Gatto' }).check();
  await expect(stage.locator('[data-character]')).toHaveAttribute('data-character', 'cat');
  await characters.getByRole('radio', { name: 'Volpe' }).check();
  await expect(stage.locator('[data-character]')).toHaveAttribute('data-character', 'fox');
  await expect(tail.nth(1)).toBeChecked();
  await expect(fur.nth(2)).toBeChecked();
  await expect.poll(() => furColour(stage)).toBe(chosen);
});
