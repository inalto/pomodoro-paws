// A saved state the core cannot read: the app says so, keeps a copy of what was there, and brings
// back whatever is still readable instead of starting from nothing in silence.
import { expect, test, type Page } from '@playwright/test';
import { focusAndSkipBreak, goTo, hook, openApp, START } from './helpers';

const STATE_KEY = 'pk.state.v1';
const COPY_KEY = 'pk.state.v1.corrupt';

/** Put `text` where the saved state lives, once, before the app of the next page load reads it. */
async function plantState(page: Page, text: string): Promise<void> {
  await page.addInitScript(({ key, value }) => {
    if (sessionStorage.getItem('pk.e2e.planted')) return;
    sessionStorage.setItem('pk.e2e.planted', '1');
    localStorage.setItem(key, value);
  }, { key: STATE_KEY, value: text });
}

const stored = (page: Page, key: string): Promise<string | null> =>
  page.evaluate((k) => localStorage.getItem(k), key);

test('an unreadable saved state: the app starts empty, says so, and keeps a copy', async ({ page }) => {
  const garbage = '{"sessions": [ this is not a saved state';
  await plantState(page, garbage);
  await page.clock.install({ time: START });
  await page.goto('/');

  await expect(hook(page, 'timer-primary')).toBeVisible();
  await expect(hook(page, 'storage-warning')).toContainText('I dati salvati non erano leggibili');
  await expect(hook(page, 'storage-warning')).toContainText('Una copia è stata conservata nel browser');
  expect(await stored(page, COPY_KEY)).toBe(garbage);

  // The app works, and what it saves from now on is readable again.
  await hook(page, 'goal-dismiss').click();
  await focusAndSkipBreak(page, 'Relazione');
  await page.reload();
  await expect(hook(page, 'goal-text')).toContainText('1 pomodoro oggi');
  await expect(hook(page, 'storage-warning')).toHaveCount(0);
  expect(await stored(page, COPY_KEY), 'the copy is still there').toBe(garbage);
});

test('a saved state with one damaged row: everything else comes back, with a notice and a copy', async ({ page, context }) => {
  await openApp(page);
  await focusAndSkipBreak(page, 'Relazione');
  await focusAndSkipBreak(page, 'Email');
  const good = await stored(page, STATE_KEY);
  if (!good) throw new Error('nothing was saved');
  const damaged = good.replace('"phase":"focus"', '"phase":"nap"');
  expect(damaged).not.toBe(good);
  await page.close();

  const again = await context.newPage();
  await plantState(again, damaged);
  await again.clock.install({ time: new Date(START.getTime() + 60 * 60_000) });
  await again.goto('/');

  await expect(hook(again, 'timer-primary')).toBeVisible();
  await expect(hook(again, 'storage-warning')).toContainText('ho recuperato tutto il resto');
  expect(await stored(again, COPY_KEY)).toBe(damaged);
  await expect(hook(again, 'goal-text')).toContainText('1 pomodoro oggi');
  await goTo(again, 'history');
  await expect(again.locator('.day .session')).toHaveCount(1);
});
