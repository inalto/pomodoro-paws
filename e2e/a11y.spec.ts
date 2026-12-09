// Automated accessibility scan (axe-core, WCAG 2.1 A + AA) of every page and of the states that
// add their own interface: running timer, "session done" banner, dialogs. Light and dark theme.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { focusAndSkipBreak, goTo, hook, openApp, setTask } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

async function scan(page: Page, where: string): Promise<void> {
  // Entry animations (toasts, banner, dialogs) fade in: measure colours once they have settled.
  await page.waitForFunction(() => document.getAnimations().every((a) => {
    const timing = a.effect?.getComputedTiming();
    return a.playState !== 'running' || timing?.iterations === Infinity;
  }));
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  // One line per offending element, so a failure reads as a to-do list.
  const problems = results.violations.flatMap((v) => v.nodes.map((n) =>
    [v.id, n.target.join(' '), (n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 260)].join(' | ')));
  expect.soft(problems, `accessibility problems on ${where}`).toEqual([]);
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test('every page with some history', async ({ page }) => {
      await openApp(page, { goal: 'keep-open' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await scan(page, 'the daily goal question');
      await hook(page, 'goal-input').fill('3');
      await hook(page, 'goal-submit').click();
      await scan(page, 'Timer (idle, empty)');

      await focusAndSkipBreak(page, 'Relazione');
      await focusAndSkipBreak(page, '');
      await scan(page, 'Timer (idle, with a goal)');

      for (const name of ['history', 'stats', 'customize', 'settings', 'about'] as const) {
        await goTo(page, name);
        await scan(page, name);
      }
    });

    test('empty pages', async ({ page }) => {
      await openApp(page);
      for (const name of ['history', 'stats'] as const) {
        await goTo(page, name);
        await scan(page, `${name} (empty)`);
      }
    });

    test('timer states and dialogs', async ({ page }) => {
      await openApp(page);
      await setTask(page, 'Capitolo 3');
      await hook(page, 'timer-primary').click();
      await expect(hook(page, 'timer-primary')).toContainText('Pausa');
      await scan(page, 'Timer (focus running)');

      await hook(page, 'timer-reset').click();
      await expect(page.locator('dialog[open]')).toBeVisible();
      await scan(page, 'the reset confirmation');
      await page.locator('dialog[open] [data-test="confirm-cancel"]').click();

      await hook(page, 'timer-primary').click();
      await expect(hook(page, 'timer-primary')).toContainText('Riprendi');
      await scan(page, 'Timer (paused)');
      await hook(page, 'timer-primary').click();

      await page.clock.fastForward('25:01');
      await expect(hook(page, 'done-banner')).toBeVisible();
      await scan(page, 'Timer (focus done, break proposed)');

      await hook(page, 'done-start').click();
      await expect(hook(page, 'timer-primary')).toContainText('Pausa');
      await scan(page, 'Timer (break running)');

      await hook(page, 'shortcuts-open').click();
      await expect(hook(page, 'shortcuts')).toBeVisible();
      await scan(page, 'the shortcuts list');
      await hook(page, 'shortcuts-close').click();

      // Settings: the import preview and the "clear history" confirmation.
      await goTo(page, 'settings');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('import').click()]);
      await chooser.setFiles({
        name: 'storico.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({
          format: 'pomodoro-kitty', version: 1, exported_at_ms: 0, device_id: 'altro', sessions: [], goals: [],
        })),
      });
      await expect(page.getByTestId('import-summary')).toBeVisible();
      await scan(page, 'the import preview');
      await page.getByTestId('import-cancel').click();

      await page.getByTestId('clear-history').click();
      await expect(page.locator('dialog[open]')).toBeVisible();
      await scan(page, 'the clear-history confirmation');
    });
  });
}

test('small phone, 200% text: nothing overflows sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openApp(page);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  for (const name of ['timer', 'history', 'stats', 'customize', 'settings', 'about'] as const) {
    await goTo(page, name);
    const { scroll, client } = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth,
    }));
    expect(scroll, `horizontal overflow on ${name}`).toBeLessThanOrEqual(client);
  }
});

test('reduced motion: the character and the page stop animating', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await expect(hook(page, 'timer-character').locator('svg')).toHaveAttribute('data-pk-motion', 'reduced');
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  expect(running).toBe(0);
});
