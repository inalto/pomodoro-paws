// Automated accessibility scan (axe-core, WCAG 2.1 A + AA) of every page and of the states that
// add their own interface: running timer, "session done" banner, dialogs. Light and dark theme.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { focusAndSkipBreak, goTo, hook, openApp, setTask } from './helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

// A test here runs up to eight full-page axe scans while the trace is being recorded: alone it
// takes about 17 s, next to the other workers about 30 s. The default budget left no margin.
test.describe.configure({ timeout: 90_000 });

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

      await hook(page, 'timer-primary').click();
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

const PAGES = ['timer', 'history', 'stats', 'customize', 'settings', 'about'] as const;

async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth,
  }));
  expect(scroll, `horizontal overflow on ${where}`).toBeLessThanOrEqual(client);
}

test('small phone, with history: nothing overflows sideways, at 100% and at 200% text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openApp(page);
  // Rows in the day detail, the task breakdown and the chart tables only exist with some history.
  await focusAndSkipBreak(page, 'Preparare la presentazione del progetto di fine semestre');
  await focusAndSkipBreak(page, '');

  for (const name of PAGES) {
    await goTo(page, name);
    await expectNoSidewaysScroll(page, `${name} at 100%`);
  }
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  for (const name of PAGES) {
    await goTo(page, name);
    await expectNoSidewaysScroll(page, `${name} at 200%`);
  }
});

test('reduced motion: the character and the page stop animating', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await expect(hook(page, 'timer-character').locator('svg')).toHaveAttribute('data-pk-motion', 'reduced');
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  // Polled: with reduced motion a state change still "runs" a transition for a hundredth of a
  // millisecond, and the click above has just caused one on the button.
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length))
    .toBe(0);
});

test.describe('Windows contrast themes (forced colours)', () => {
  /** A colour as the browser resolved it, so that two system colours can be compared. */
  const colour = (page: Page, selector: string, pseudo: string | null, property: string): Promise<string> =>
    page.evaluate(([sel, ps, prop]) => {
      const el = document.querySelector(sel as string);
      if (!el) throw new Error(`"${sel}" is not on the page`);
      return getComputedStyle(el, ps).getPropertyValue(prop as string);
    }, [selector, pseudo, property] as const);

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}: a switch that is on does not look like one that is off, and the selection stays visible`, async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
      await openApp(page, { goal: 4 });
      await focusAndSkipBreak(page, 'Relazione');

      // The cycle: a closed pomodoro is a filled dot, an open one is not.
      await expect(hook(page, 'cycle-dots').locator('.is-done')).toHaveCount(1);
      const done = await colour(page, '[data-test="cycle-dots"] .is-done', null, 'background-color');
      const open = await colour(page, '[data-test="cycle-dots"] .dot:not(.is-done)', null, 'background-color');
      expect(done).not.toBe(open);

      await goTo(page, 'settings');
      await expect(page.locator('main h1')).toHaveText('Impostazioni');
      const on = '[data-testid="switch-sound"]';
      const off = '[data-testid="switch-auto-breaks"]';
      await expect(page.locator(on)).toBeChecked();
      await expect(page.locator(off)).not.toBeChecked();
      // Track against the page, thumb against its track: all of them visible, and on ≠ off.
      const canvas = await colour(page, 'body', null, 'background-color');
      const trackOn = await colour(page, on, null, 'background-color');
      const trackOff = await colour(page, off, null, 'background-color');
      expect(trackOn).not.toBe(trackOff);
      expect(await colour(page, on, '::before', 'background-color')).not.toBe(trackOn);
      expect(await colour(page, off, '::before', 'background-color')).not.toBe(trackOff);
      expect(await colour(page, off, null, 'border-top-color')).not.toBe(canvas);

      // The chosen preset is marked with the system's selection colour.
      const chosen = await colour(page, '.preset .vh:checked + .card-face', null, 'background-color');
      const other = await colour(page, '.preset .vh:not(:checked) + .card-face', null, 'background-color');
      expect(chosen).not.toBe(other);

      // Storico: a day with pomodoros differs from an empty one, and the chosen day is outlined.
      await goTo(page, 'history');
      const today = '[role="gridcell"][data-date="2026-12-09"]';
      const empty = '[role="gridcell"][data-date="2026-12-01"]';
      await expect(page.locator(today)).toHaveAttribute('aria-selected', 'true');
      expect(await colour(page, today, null, 'background-color')).not.toBe(await colour(page, empty, null, 'background-color'));
      expect(await colour(page, today, null, 'outline-style')).toBe('solid');

      // The navigation: the page you are on is outlined (its tinted pill and its colour are gone).
      const here = '[data-test="nav-history"]';
      const elsewhere = '[data-test="nav-stats"]';
      await expect(page.locator(here)).toHaveAttribute('aria-current', 'page');
      expect(await colour(page, here, '::before', 'border-top-style')).toBe('solid');
      // The pill fades in: read it once it has arrived.
      await expect.poll(() => colour(page, here, '::before', 'opacity')).toBe('1');
      await expect.poll(() => colour(page, elsewhere, '::before', 'opacity')).toBe('0');
    });
  }
});
