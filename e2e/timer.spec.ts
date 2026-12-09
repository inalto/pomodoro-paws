import { expect, test, type Page } from '@playwright/test';
import { goTo, hook, openApp, shownSeconds } from './helpers';

/** What the core says is left, straight from the saved state (independent of the screen). */
async function trueRemainingMs(page: Page): Promise<number> {
  return page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('pk.state.v1') ?? '{}') as { kv?: Record<string, string> };
    const timer = JSON.parse(state.kv?.timer ?? '{}') as { ends_at_ms?: number };
    if (typeof timer.ends_at_ms !== 'number') throw new Error('the timer is not running');
    return timer.ends_at_ms - Date.now();
  });
}

async function setVisibility(page: Page, state: 'hidden' | 'visible'): Promise<void> {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value === 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

/** The tab is in the background and its timers do not run: time passes without a single callback. */
async function sleepHidden(page: Page, ms: number): Promise<void> {
  await setVisibility(page, 'hidden');
  const now = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(now + ms);
  await setVisibility(page, 'visible');
}

test('the countdown is within one second after the page was hidden for ten minutes, and the tab title shows it', async ({ page }) => {
  await openApp(page);
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await expect(page).toHaveTitle(/^2[45]:\d\d · Focus/);

  await sleepHidden(page, 10 * 60_000);

  await expect(hook(page, 'timer-time')).toHaveText(/^1[45]:\d\d$/);
  const shown = await shownSeconds(page);
  const truth = await trueRemainingMs(page);
  expect(Math.abs(shown * 1000 - truth)).toBeLessThanOrEqual(1000);
  expect(truth).toBeLessThanOrEqual(15 * 60_000);
  expect(truth).toBeGreaterThan(14 * 60_000 + 30_000);

  // The title carries the same countdown.
  await expect(page).toHaveTitle(/^1[45]:\d\d · Focus/);
  const title = await page.title();
  const match = /^(\d\d):(\d\d) · Focus/.exec(title);
  if (!match) throw new Error(`no countdown in the title "${title}"`);
  const inTitle = Number(match[1]) * 60 + Number(match[2]);
  expect(Math.abs(inTitle * 1000 - (await trueRemainingMs(page)))).toBeLessThanOrEqual(1000);
});

test('a phase that ended while the page was hidden is completed once, at its planned end', async ({ page }) => {
  await openApp(page);
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');

  await sleepHidden(page, 3 * 60 * 60_000);

  await expect(page.locator('html')).toHaveAttribute('data-phase', 'short_break');
  await expect(hook(page, 'goal-text')).toContainText('1 pomodoro oggi');
  await goTo(page, 'history');
  await expect(page.locator('.day .session')).toHaveCount(1);
  await expect(page.locator('.day .session')).toContainText('09:00–09:25');
  await expect(page.locator('.day .session')).toContainText('25 min');
});

test('reset asks for confirmation while a session is under way, not while idle', async ({ page }) => {
  await openApp(page);
  const dialog = page.locator('dialog[open]');

  // Idle: nothing to lose, nothing to ask.
  await hook(page, 'timer-reset').click();
  await expect(dialog).toHaveCount(0);
  await expect(hook(page, 'timer-time')).toHaveText('25:00');

  // Running: ask, and keep going on "cancel".
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await page.clock.fastForward('05:00');
  await hook(page, 'timer-reset').click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Azzerare la sessione?');
  await dialog.locator('[data-test="confirm-cancel"]').click();
  await expect(dialog).toHaveCount(0);
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await expect(hook(page, 'timer-time')).toHaveText(/^(20:00|19:5\d)$/);

  // Paused: ask too; confirming goes back to the full duration.
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Riprendi');
  await hook(page, 'timer-reset').click();
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-test="confirm-ok"]').click();
  await expect(dialog).toHaveCount(0);
  await expect(hook(page, 'timer-time')).toHaveText('25:00');
  await expect(hook(page, 'timer-primary')).toContainText('Start');
});

test('pause keeps the remaining time, however long it lasts', async ({ page }) => {
  await openApp(page);
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await page.clock.fastForward('05:00');
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-hint')).toHaveText('In pausa. Riprendi quando vuoi.');
  const paused = await shownSeconds(page);
  await page.clock.fastForward('30:00');
  expect(await shownSeconds(page)).toBe(paused);
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  expect(paused - (await shownSeconds(page))).toBeLessThanOrEqual(1);
});

test('a running session survives a reload, and one that ended while the app was closed is recorded once', async ({ page }) => {
  await openApp(page);
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await page.clock.fastForward('10:00');

  await page.reload();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await expect(hook(page, 'timer-time')).toHaveText(/^1[45]:\d\d$/);
  expect(Math.abs((await shownSeconds(page)) * 1000 - (await trueRemainingMs(page)))).toBeLessThanOrEqual(1000);

  // The app is closed and reopened two hours later.
  await page.goto('about:blank');
  await page.clock.fastForward('02:00:00');
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'short_break');
  await expect(hook(page, 'timer-primary')).toContainText('Start');
  await expect(hook(page, 'goal-text')).toContainText('1 pomodoro oggi');
  await goTo(page, 'history');
  await expect(page.locator('.day .session')).toHaveCount(1);
  await expect(page.locator('.day .session')).toContainText('09:00–09:25');
});

test('a second tab follows the first', async ({ page, context }) => {
  await openApp(page);
  const other = await context.newPage();
  await other.goto('/');
  await expect(hook(other, 'timer-primary')).toContainText('Start');

  await hook(page, 'timer-primary').click();
  await expect(hook(other, 'timer-primary')).toContainText('Pausa');
  await expect(hook(other, 'timer-time')).toHaveText(/^2[45]:\d\d$/);

  await hook(other, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Riprendi');
});
