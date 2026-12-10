import fs from 'fs';
import { markBody, M, MS, C } from './build.mjs';
import { REPO } from './paths.mjs';
const OUT = REPO + 'design/';
// mark bbox in grid units: x 245..1008, y 204..872 -> centre (626.5, 538)
const place = (cx, cy, width) => { const s = width / 763; return `translate(${+(cx - 626.5 * s).toFixed(2)} ${+(cy - 538 * s).toFixed(2)}) scale(${+s.toFixed(5)})`; };
const wrap = (size, plate, inner, title) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
  <title>${title}</title>
  <!-- Pomodoro Paws app icon (c) Alain Martini. Mark geometry: design/logo-mark.svg. -->
${plate}
  <g transform="${inner.t}">
${inner.body}
  </g>
</svg>
`;
export const icons = {
  // macOS / Linux / default source for "tauri icon": 824 plate on the 1024 Apple grid, transparent margin
  'app-icon.svg': wrap(1024, `  <rect x="100" y="100" width="824" height="824" rx="185" fill="${C.plate}"/>`, { t: place(512, 520, 600), body: markBody(M, { id: 'ai' }) }, 'Pomodoro Paws'),
  // Windows: fuller plate
  'app-icon-windows.svg': wrap(1024, `  <rect x="24" y="24" width="976" height="976" rx="200" fill="${C.plate}"/>`, { t: place(512, 522, 760), body: markBody(M, { id: 'aw' }) }, 'Pomodoro Paws'),
  // Windows 16-32 px frames: simplified mark, plate edge to edge
  'app-icon-small.svg': wrap(1024, `  <rect width="1024" height="1024" rx="180" fill="${C.plate}"/>`, { t: place(512, 526, 900), body: markBody(MS, { id: 'as' }) }, 'Pomodoro Paws'),
  // iOS / apple-touch / maskable: opaque full-bleed square, the system applies the mask
  'app-icon-ios.svg': wrap(1024, `  <rect width="1024" height="1024" fill="${C.plate}"/>`, { t: place(512, 520, 660), body: markBody(M, { id: 'ao' }) }, 'Pomodoro Paws'),
  // Android adaptive foreground (108 dp canvas): mark inside the 66 dp safe circle, transparent
  'android-foreground.svg': wrap(1024, '', { t: place(512, 515, 1024 * 58 / 108), body: markBody(M, { id: 'af' }) }, 'Pomodoro Paws'),
  'android-monochrome.svg': wrap(1024, '', { t: place(512, 515, 1024 * 58 / 108), body: markBody(M, { id: 'am', mono: '#fff' }) }, 'Pomodoro Paws'),
};
if (process.argv[1].endsWith('icons.mjs')) for (const [n, s] of Object.entries(icons)) { fs.writeFileSync(OUT + n, s.replace(/\n\s*\n/g, '\n')); console.log(n, s.length); }
