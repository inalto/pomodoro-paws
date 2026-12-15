// "Brano lofi" (which tune the Lofi ambient bed plays; «A caso» draws one at each start) in the
// browser build: the select is in Settings → Suoni with «A caso» and the six tunes, defaults to
// «A caso», the choice is kept over a reload, works from the keyboard, and the page does not
// overflow sideways on a phone. (Nobody listens: only the control and the saved choice are checked.)
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { goTo, openApp } from './helpers';

const NAMES = ['Sul divano', 'Fusa notturne', 'Gatto alla finestra', 'Coperta di lana', 'Baffi al sole', 'Pisolino'];
const IDS = ['sofa', 'purr', 'window', 'blanket', 'whiskers', 'nap'];

const track = (page: Page) => page.getByRole('combobox', { name: 'Brano lofi' });

async function openSound(page: Page) {
  await goTo(page, 'settings');
  await expect(track(page)).toBeVisible();
}

test('the select offers «A caso» then the six tunes, and defaults to «A caso»', async ({ page }) => {
  await openApp(page);
  await openSound(page);
  await expect(track(page).locator('option')).toHaveText(['A caso', ...NAMES]);
  await expect(track(page).locator('option')).toHaveCount(7);
  await expect(track(page)).toHaveValue('random');
  await expect(track(page).locator('option').evaluateAll((o) => (o as HTMLOptionElement[]).map((x) => x.value)))
    .resolves.toEqual(['random', ...IDS]);
  await expect(page.getByText('Con «A caso» ogni focus ha un brano diverso.')).toBeVisible();
});

test('a choice is kept over a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await openApp(page);
  await openSound(page);
  await track(page).selectOption({ label: 'Pisolino' });
  await expect(track(page)).toHaveValue('nap');

  await page.reload();
  await openSound(page);
  await expect(track(page)).toHaveValue('nap');
  await expect(track(page).locator('option:checked')).toHaveText('Pisolino');

  await track(page).selectOption({ label: 'A caso' });
  await page.reload();
  await openSound(page);
  await expect(track(page)).toHaveValue('random');
  expect(errors).toEqual([]);
});

test('the select works from the keyboard', async ({ page }) => {
  await openApp(page);
  await openSound(page);
  await track(page).focus();
  await expect(track(page)).toBeFocused();
  // On a closed native select the arrow keys change the value (and fire "change").
  await page.keyboard.press('ArrowDown');
  await expect(track(page)).toHaveValue('sofa');
  await page.keyboard.press('ArrowDown');
  await expect(track(page)).toHaveValue('purr');
  await page.keyboard.press('ArrowUp');
  await expect(track(page)).toHaveValue('sofa');

  await page.reload();
  await openSound(page);
  await expect(track(page)).toHaveValue('sofa');
});

test('the row passes an axe scan', async ({ page }) => {
  await openApp(page);
  await openSound(page);
  const result = await new AxeBuilder({ page })
    .include('[data-testid="lofi-track"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
});

for (const width of [360, 320]) {
  test(`at ${width} px wide the page has no horizontal overflow and the select stays in its card`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openApp(page);
    await openSound(page);
    await track(page).scrollIntoViewIfNeeded();
    const m = await page.evaluate(() => {
      const select = document.querySelector<HTMLElement>('[data-testid="lofi-track"]')!;
      const card = select.closest('.card')!;
      const s = select.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      const root = document.documentElement;
      return {
        docOverflow: root.scrollWidth - root.clientWidth,
        bodyOverflow: document.body.scrollWidth - document.body.clientWidth,
        selectLeft: s.left, selectRight: s.right, cardLeft: c.left, cardRight: c.right, viewport: root.clientWidth,
      };
    });
    expect(m.docOverflow).toBeLessThanOrEqual(0);
    expect(m.bodyOverflow).toBeLessThanOrEqual(0);
    expect(m.selectLeft).toBeGreaterThanOrEqual(m.cardLeft - 0.5);
    expect(m.selectRight).toBeLessThanOrEqual(m.cardRight + 0.5);
    expect(m.selectRight).toBeLessThanOrEqual(m.viewport + 0.5);
  });
}
