// What must be on screen without scrolling, at the window sizes people actually use: the Timer
// page on phones and laptops, the year of the Storico on a desktop, the preview of Personalizza
// on a phone.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { focusAndSkipBreak, goTo, hook, openApp, setTask } from './helpers';

interface Box { top: number; bottom: number; left: number; right: number }

/** Viewport boxes of the Timer page's parts, and where the room for them ends. */
async function timerBoxes(page: Page): Promise<{ parts: Record<string, Box | null>; floor: number; width: number; sideways: number }> {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    // On a phone the navigation is a bar across the bottom: what is under it is not in view.
    const nav = document.querySelector('.shell-nav')?.getBoundingClientRect();
    const bar = nav && nav.width > window.innerWidth / 2 ? nav.top : window.innerHeight;
    return {
      parts: {
        character: box('[data-test="timer-character"]'),
        time: box('[data-test="timer-time"]'),
        primary: box('[data-test="timer-primary"]'),
        reset: box('[data-test="timer-reset"]'),
        skip: box('[data-test="timer-skip"]'),
        goal: box('[data-test="goal-progress"]'),
        task: box('[data-test="task-input"], [data-test="task-text"]'),
      },
      floor: Math.min(bar, window.innerHeight),
      width: window.innerWidth,
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

async function expectInView(page: Page, where: string, names: readonly string[]): Promise<void> {
  expect(await page.evaluate(() => window.scrollY), `${where}: the page is not scrolled`).toBe(0);
  const { parts, floor, width, sideways } = await timerBoxes(page);
  expect(sideways, `${where}: no sideways scroll`).toBeLessThanOrEqual(0);
  for (const name of names) {
    const part = parts[name];
    if (!part) throw new Error(`${where}: "${name}" is not on the page`);
    expect(part.top, `${where}: top of ${name}`).toBeGreaterThanOrEqual(0);
    expect(part.bottom, `${where}: bottom of ${name}`).toBeLessThanOrEqual(floor + 0.5);
    expect(part.left, `${where}: left of ${name}`).toBeGreaterThanOrEqual(0);
    expect(part.right, `${where}: right of ${name}`).toBeLessThanOrEqual(width + 0.5);
  }
  // The character and the countdown never cover each other.
  const { character, time } = parts;
  if (!character || !time) throw new Error(`${where}: character or time missing`);
  const apart = character.bottom <= time.top || time.bottom <= character.top
    || character.right <= time.left || time.right <= character.left;
  expect(apart, `${where}: the character and the time do not overlap`).toBe(true);
}

const EVERYTHING = ['character', 'time', 'primary', 'reset', 'skip', 'goal', 'task'] as const;

/** The primary control cluster, with the character: all in view at once on the smallest phone. */
const CLUSTER = ['character', 'time', 'primary', 'reset', 'skip'] as const;

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 375, height: 812 },
  { width: 420, height: 760 },
  { width: 1366, height: 657 },
] as const;

for (const viewport of VIEWPORTS) {
  test(`the Timer page fits a ${viewport.width}×${viewport.height} window in every state, without scrolling`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openApp(page, { goal: 4 });
    await expectInView(page, 'idle', EVERYTHING);

    await setTask(page, 'Preparare la presentazione del progetto di fine semestre');
    await hook(page, 'timer-primary').click();
    await expect(hook(page, 'timer-primary')).toContainText('Pausa');
    await expectInView(page, 'focus running', EVERYTHING);

    await page.clock.fastForward('05:00');
    await hook(page, 'timer-primary').click();
    await expect(hook(page, 'timer-primary')).toContainText('Riprendi');
    await expectInView(page, 'paused', EVERYTHING);

    await hook(page, 'timer-primary').click();
    await page.clock.fastForward('20:01');
    await expect(hook(page, 'done-banner')).toBeVisible();
    await expectInView(page, 'break proposed', EVERYTHING);
  });
}

test('on the smallest phone (320×568) the time, Start, Reset, Skip and the character are in view at once', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openApp(page, { goal: 4 });
  await expectInView(page, 'idle', CLUSTER);
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await expectInView(page, 'focus running', CLUSTER);
  await page.clock.fastForward('25:01');
  await expect(hook(page, 'done-banner')).toBeVisible();
  await expectInView(page, 'break proposed', CLUSTER);
});

test('Storico on a desktop: the 53 weeks are in view together, and the chosen day is outlined', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
  await focusAndSkipBreak(page, 'Relazione');
  await goTo(page, 'history');

  const scroller = page.locator('.heatmap .scroller');
  const { scroll, client } = await scroller.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(scroll, 'the year does not scroll sideways').toBeLessThanOrEqual(client);
  const first = await page.locator('[role="gridcell"]').first().boundingBox();
  const today = await page.locator('[role="gridcell"][data-date="2026-12-09"]').boundingBox();
  if (!first || !today) throw new Error('the heatmap has no squares');
  expect(first.x).toBeGreaterThanOrEqual(0);
  expect(today.x + today.width).toBeLessThanOrEqual(1280);
  expect(first.width).toBeGreaterThanOrEqual(11);

  // Another day: the selection is an outline around the square, whatever its colour.
  const other = page.locator('[role="gridcell"][data-date="2026-12-01"]');
  await other.click();
  await expect(other).toHaveAttribute('aria-selected', 'true');
  const outline = await other.evaluate((el) => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(outline.style).toBe('solid');
  expect(outline.width).toBeGreaterThanOrEqual(2);
  const unselected = await page.locator('[role="gridcell"][data-date="2026-12-02"]')
    .evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(unselected).toBe('none');
});

test('Personalizza on a phone: a small preview stays in view while choosing, and only the previews move', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openApp(page);
  await goTo(page, 'customize');

  const mini = page.getByTestId('mini-preview');
  const floor = await page.evaluate(() => document.querySelector('.shell-nav')?.getBoundingClientRect().top ?? window.innerHeight);
  const inView = async (): Promise<boolean> => {
    const box = await mini.boundingBox();
    return box !== null && box.y >= 0 && box.y + box.height <= floor;
  };

  // Down at the colours the large preview is gone; the small one is still there and follows the choice.
  await page.getByTestId('color-fur').scrollIntoViewIfNeeded();
  await page.getByTestId('color-fur').locator('label').nth(2).click();
  expect(await inView(), 'the small preview is in view at the colours').toBe(true);
  const chosen = await page.getByTestId('color-fur').getByRole('radio').nth(2).inputValue();
  await expect.poll(() => mini.locator('svg').evaluate((svg) => getComputedStyle(svg).getPropertyValue('--pk-fur').trim()))
    .toBe(chosen);

  await page.getByRole('radio', { name: 'Cielo stellato' }).scrollIntoViewIfNeeded();
  expect(await inView(), 'the small preview is in view at the backgrounds').toBe(true);

  // Every thumbnail is a still picture: the animations that run belong to the previews alone.
  // (The short transitions of the option just chosen are not animations of a character.)
  const { outside, total } = await page.evaluate(() => {
    const running = document.getAnimations()
      .filter((a) => a.playState === 'running' && a instanceof CSSAnimation);
    const previews = [...document.querySelectorAll('[data-testid="stage"], [data-testid="mini-preview"]')];
    const owner = (a: Animation) => (a.effect instanceof KeyframeEffect ? a.effect.target : null);
    return {
      total: running.length,
      outside: running.filter((a) => {
        const target = owner(a);
        return !target || !previews.some((p) => p.contains(target));
      }).length,
    };
  });
  expect(outside, 'animations running outside the previews').toBe(0);
  expect(total).toBeLessThan(40);
});

for (const viewport of [{ width: 412, height: 823 }, { width: 360, height: 640 }, { width: 320, height: 568 }]) {
  test(`phone ${viewport.width}×${viewport.height}: no control of Impostazioni rests under the tab bar, at the top or the end`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openApp(page);
    await goTo(page, 'settings');
    // Axe's target-size rule (the Lighthouse audit) flags a control that is partly covered.
    const top = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
    expect(top.violations.map((v) => v.nodes.map((n) => n.target.join(' ')))).toEqual([]);

    // The page ends above the bar: its last control can be scrolled fully into view.
    const last = page.locator('main button:visible, main input:visible, main select:visible, main a:visible').last();
    await last.scrollIntoViewIfNeeded();
    const box = await last.boundingBox();
    const bar = await page.evaluate(() => document.querySelector('.shell-nav')?.getBoundingClientRect().top ?? 0);
    if (!box) throw new Error('the last control has no box');
    expect(box.y + box.height, 'the last control ends above the tab bar').toBeLessThanOrEqual(bar + 0.5);
    const end = await new AxeBuilder({ page }).withRules(['target-size']).analyze();
    expect(end.violations.map((v) => v.nodes.map((n) => n.target.join(' ')))).toEqual([]);
  });
}
