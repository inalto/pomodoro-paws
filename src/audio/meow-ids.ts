// The ids of the bundled meows, in file order: "meow-01" … "meow-15", the names of the files in
// src/assets/sounds/meows (a test checks that they match). Kept apart from meows.ts so the
// preferences (prefs.ts, `meowSet.bundledOff`) can know them without the audio files.

export const BUNDLED_MEOW_COUNT = 15;

/** The id of the bundled meow at `index` (0-based, file order). */
export const bundledMeowId = (index: number): string => `meow-${String(index + 1).padStart(2, '0')}`;

export const BUNDLED_MEOW_IDS: readonly string[] = Array.from({ length: BUNDLED_MEOW_COUNT }, (_, i) => bundledMeowId(i));
