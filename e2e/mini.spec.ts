import { expect, test } from '@playwright/test';
import { hook, openApp } from './helpers';

test('the mini view (Picture-in-Picture in the browser) shows only the character and the time, and controls the timer', async ({ page, context }) => {
  await openApp(page);
  test.skip(!(await page.evaluate(() => 'documentPictureInPicture' in window)), 'no Document Picture-in-Picture here');

  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');

  const opened = context.waitForEvent('page');
  await hook(page, 'timer-mini').click();
  const mini = await opened;

  const card = mini.locator('[data-test="mini-card"]');
  await expect(card).toBeVisible();
  await expect(mini.locator('[data-test="mini-time"]')).toHaveText(/^2[45]:\d\d$/);
  await expect(mini.locator('[data-test="mini-phase"]')).toContainText('Focus');
  await expect(card.locator('[data-character]')).toHaveAttribute('data-character', 'cat');
  await expect(mini.locator('nav')).toHaveCount(0);

  // Pause from the mini view: the main page follows.
  await mini.locator('[data-test="mini-toggle"]').click();
  await expect(hook(page, 'timer-primary')).toContainText('Riprendi');
  await expect(mini.locator('[data-test="mini-phase"]')).toContainText('In pausa');

  // The expand button closes the mini view; the timer page is still there. The click closes the very
  // window it lands in, so the window can be gone before Playwright has finished the click, which
  // then rejects with "Target page, context or browser has been closed". That is accepted only when
  // the mini view did close; any other failure of the click still fails the test.
  const closed = mini.waitForEvent('close');
  await mini.locator('[data-test="mini-expand"]').click().catch((error: unknown) => {
    if (!mini.isClosed()) throw error;
  });
  await closed;
  await expect(hook(page, 'timer-primary')).toContainText('Riprendi');
});

test('the mini window page (#/mini) has no shell around it', async ({ page }) => {
  await page.setViewportSize({ width: 180, height: 180 });
  await page.clock.install({ time: new Date('2026-12-09T09:00:00+01:00') });
  await page.goto('/#/mini');
  await expect(page.locator('[data-test="mini-card"]')).toBeVisible();
  await expect(page.locator('[data-test="mini-time"]')).toHaveText('25:00');
  await expect(page.locator('nav')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-bare', 'true');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');

  // Space starts and pauses.
  await page.keyboard.press('Space');
  await expect(page.locator('[data-test="mini-toggle"]')).toHaveAttribute('aria-label', 'Metti in pausa');
  await page.clock.fastForward('05:00');
  await expect(page.locator('[data-test="mini-time"]')).toHaveText(/^(20:00|19:5\d)$/);
  await page.keyboard.press('Space');
  await expect(page.locator('[data-test="mini-phase"]')).toContainText('In pausa');
});
