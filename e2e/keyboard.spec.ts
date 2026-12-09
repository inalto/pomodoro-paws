import { expect, test, type Page } from '@playwright/test';
import { goTo, hook, openApp } from './helpers';

/** Press Tab until the element with this `data-test` hook has the focus. */
async function tabTo(page: Page, id: string, key: 'Tab' | 'Shift+Tab' = 'Tab'): Promise<void> {
  for (let i = 0; i < 80; i += 1) {
    await page.keyboard.press(key);
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-test') ?? '');
    if (focused === id) return;
  }
  throw new Error(`"${id}" was not reached with ${key}`);
}

test('the core loop works with the keyboard alone', async ({ page }) => {
  await openApp(page, { goal: 'keep-open' });

  // The goal question: the number field is reachable, Enter confirms.
  await tabTo(page, 'goal-input');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await expect(hook(page, 'goal-prompt')).toBeHidden();
  await expect(hook(page, 'goal-text')).toContainText('0 di 2 pomodori oggi');

  // Task, then Start.
  await tabTo(page, 'task-input');
  await page.keyboard.type('Capitolo 3');
  await page.keyboard.press('Enter');
  await tabTo(page, 'timer-primary');
  await expect(hook(page, 'timer-primary')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await expect(hook(page, 'task-text')).toHaveText('Capitolo 3');

  // Reset asks first; Esc keeps the session and gives the focus back.
  await tabTo(page, 'timer-reset');
  await page.keyboard.press('Enter');
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-test="confirm-cancel"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(hook(page, 'timer-reset')).toBeFocused();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');

  // The session ends: the break is proposed, and skipped with the usual button.
  await page.clock.fastForward('25:01');
  await expect(hook(page, 'done-banner')).toBeVisible();
  await tabTo(page, 'timer-skip');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'focus');
  await expect(hook(page, 'goal-text')).toContainText('1 di 2 pomodori oggi');

  // Shortcuts from the page itself: Space starts and pauses, R resets (with confirmation), S skips.
  await tabTo(page, 'nav-history');
  await page.keyboard.press('Enter');
  await expect(page.locator('main h1')).toHaveText('Storico');
  await tabTo(page, 'nav-timer', 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await page.keyboard.press('Space');
  await expect(hook(page, 'timer-primary')).toContainText('Riprendi');
  await page.keyboard.press('r');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(dialog.locator('[data-test="confirm-ok"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(hook(page, 'timer-primary')).toContainText('Start');
  await expect(hook(page, 'timer-time')).toHaveText('25:00');
  await page.keyboard.press('s');
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'short_break');

  // The shortcut list opens with "?" and closes with Esc.
  await page.keyboard.press('?');
  await expect(hook(page, 'shortcuts')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(hook(page, 'shortcuts')).toBeHidden();
});

test('every page is reachable from the navigation with the keyboard, and focus is visible', async ({ page }) => {
  await openApp(page);
  const pages = [
    ['history', 'Storico'], ['stats', 'Statistiche'], ['customize', 'Personalizza'],
    ['settings', 'Impostazioni'], ['about', 'Pomodoro Kitty'], ['timer', 'Timer'],
  ] as const;
  for (const [name, heading] of pages) {
    // After each navigation the focus is on the page content: the navigation is just before it.
    await tabTo(page, `nav-${name}`, 'Shift+Tab');
    const ring = await hook(page, `nav-${name}`).evaluate((el) => getComputedStyle(el).boxShadow);
    expect(ring, 'focus ring on the navigation link').not.toBe('none');
    await page.keyboard.press('Enter');
    await expect(page.locator('main h1')).toHaveText(heading);
    await expect(page.locator('main')).toBeFocused();
  }
});

test('the timer shortcuts act on the Timer page only, never under a dialog, and can be turned off', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await openApp(page);
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await page.clock.fastForward('10:00');
  const dialog = page.locator('dialog[open]');
  const running = async (): Promise<void> => {
    await expect(page.locator('html')).toHaveAttribute('data-phase', 'focus');
    await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  };

  // On another page the letters do nothing and Space scrolls, as it does on every page of the web.
  await goTo(page, 'settings');
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('s');
  await page.keyboard.press('r');
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await goTo(page, 'history');
  await page.keyboard.press('s');
  await expect(dialog).toHaveCount(0);
  await goTo(page, 'timer');
  await running();

  // On the Timer page "S" asks before throwing ten minutes away; under the question the keys are dead.
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('s');
  const confirm = page.locator('dialog[open][data-test="skip-confirm"]');
  await expect(confirm).toBeVisible();
  await page.keyboard.press('r');
  await expect(dialog).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await running();

  // With the keyboard on a control, a letter is not a command for the timer.
  await hook(page, 'timer-primary').focus();
  await page.keyboard.press('s');
  await expect(dialog).toHaveCount(0);
  await running();

  // Turned off in the settings: nothing reacts, and the list of shortcuts says why.
  await goTo(page, 'settings');
  await page.getByTestId('switch-shortcuts').uncheck();
  await goTo(page, 'timer');
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('s');
  await expect(dialog).toHaveCount(0);
  await running();
  await hook(page, 'shortcuts-open').click();
  await expect(hook(page, 'shortcuts-off')).toBeVisible();
  await hook(page, 'shortcuts-close').click();

  // The choice is remembered.
  await page.reload();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await page.keyboard.press('Space');
  await running();
});
