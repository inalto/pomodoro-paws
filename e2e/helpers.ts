// Shared steps for the end-to-end tests. Time is Playwright's fake clock: nothing waits for real minutes.
import { expect, type Locator, type Page } from '@playwright/test';

/** A Wednesday morning, local time (Europe/Rome, see playwright.config.ts). */
export const START = new Date('2026-12-09T09:00:00+01:00');

/** Element by its `data-test` hook (shell and Timer page). */
export const hook = (page: Page, id: string): Locator => page.locator(`[data-test="${id}"]`);

export interface OpenOptions {
  /** What to do with the daily goal question. Default: decline it. */
  goal?: number | 'keep-open';
  time?: Date;
}

/** Open the app with an empty history at a known time. */
export async function openApp(page: Page, options: OpenOptions = {}): Promise<void> {
  await page.clock.install({ time: options.time ?? START });
  await page.goto('/');
  await expect(hook(page, 'timer-primary')).toBeVisible();
  await expect(hook(page, 'goal-prompt')).toBeVisible();
  if (options.goal === 'keep-open') return;
  if (options.goal === undefined) {
    await hook(page, 'goal-dismiss').click();
  } else {
    await hook(page, 'goal-input').fill(String(options.goal));
    await hook(page, 'goal-submit').click();
  }
  await expect(hook(page, 'goal-prompt')).toBeHidden();
}

export async function setTask(page: Page, task: string): Promise<void> {
  await hook(page, 'task-input').fill(task);
  await hook(page, 'task-input').press('Enter');
}

/** The countdown on screen, in seconds. */
export async function shownSeconds(page: Page): Promise<number> {
  const text = (await hook(page, 'timer-time').textContent()) ?? '';
  const match = /(\d+):(\d\d)/.exec(text);
  if (!match) throw new Error(`no countdown in "${text}"`);
  return Number(match[1]) * 60 + Number(match[2]);
}

export const phase = (page: Page): Promise<string | null> => page.locator('html').getAttribute('data-phase');

/** Start the idle phase and let its whole duration go by. Ends on the "session done" banner. */
export async function runPhase(page: Page, minutes: number): Promise<void> {
  await hook(page, 'timer-primary').click();
  await expect(hook(page, 'timer-primary')).toContainText('Pausa');
  await page.clock.fastForward(minutes * 60_000 + 1_000);
  await expect(hook(page, 'done-banner')).toBeVisible();
}

/** A whole focus session with the given task, then "skip the break": back on an idle focus. */
export async function focusAndSkipBreak(page: Page, task: string, minutes = 25): Promise<void> {
  await setTask(page, task);
  await runPhase(page, minutes);
  // The proposal is a message; the break is skipped with the usual button (one click, no question).
  await hook(page, 'timer-skip').click();
  await expect(page.locator('html')).toHaveAttribute('data-phase', 'focus');
  await expect(hook(page, 'timer-primary')).toContainText('Start');
}

/** Go to a page through the navigation. */
export async function goTo(page: Page, name: 'timer' | 'history' | 'stats' | 'customize' | 'settings' | 'about'): Promise<void> {
  await hook(page, `nav-${name}`).click();
  await expect(page.locator('main h1')).toHaveCount(1);
}
