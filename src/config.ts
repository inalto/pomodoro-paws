// The product name lives here (and in src-tauri/tauri.conf.json). Import it; never hard-code it.
export const APP_NAME = 'Pomodoro Kitty';
export const APP_VERSION = '0.1.0';
export const REPO_URL = 'https://github.com/inalto/pomodoro-kitty';
export const AUTHOR = 'Alain Martini';

/** True when running inside the Tauri shell (desktop or mobile). */
export const IS_TAURI = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface Preset {
  id: string;
  label: string;
  focus_min: number;
  short_break_min: number;
  long_break_min: number;
}

export const PRESETS: Preset[] = [
  { id: 'classic', label: 'Pomodoro classico', focus_min: 25, short_break_min: 5, long_break_min: 15 },
  { id: 'deep', label: 'Deep Work', focus_min: 50, short_break_min: 10, long_break_min: 30 },
  { id: 'light', label: 'Studio leggero', focus_min: 15, short_break_min: 3, long_break_min: 10 },
];

export const LIMITS = { minMinutes: 1, maxMinutes: 180, minCycles: 1, maxCycles: 12, maxGoal: 48, maxTaskChars: 120 };
