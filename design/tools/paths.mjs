import { fileURLToPath } from 'url';
// Repository root, with forward slashes and a trailing slash. Defaults to two levels above this
// folder; set POMODORO_REPO when running a copy of these scripts from another folder.
const root = process.env.POMODORO_REPO || fileURLToPath(new URL('../../', import.meta.url));
export const REPO = root.split('\\').join('/').replace(/\/?$/, '/');
