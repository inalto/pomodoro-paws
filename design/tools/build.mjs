// Writes the logo SVG files into design/. Geometry: geom.mjs (source-image pixel space).
import fs from 'fs';
import { REPO } from './paths.mjs';
import { mark, word } from './geom.mjs';
const OUT = REPO + 'design/';
export const C = { navy: '#262e3c', red: '#d8352b', light: '#f4eadc', plate: '#fbf8f6', crown: '#df382e' };
const WORD = { size: 156, track: -0.02, wght: 850 };
const fmt = (s) => s.replace(/\n\s*\n/g, '\n');

export function markBody(m, { id = 'pp', navy = C.navy, toeClass = '', small = false, mono = null } = {}) {
  const { p, body, crown, toes, highlight, ticks } = m;
  const ell = toes.map(t => `    <ellipse cx="${t.cx}" cy="${t.cy}" rx="${t.rx}" ry="${t.ry}" transform="rotate(${t.rot} ${t.cx} ${t.cy})"/>`).join('\n');
  const hand = `M${p.dial.cx} ${p.dial.cy}L${p.hand.tip.join(' ')}`;
  const gapMask = `  <mask id="${id}-gap" maskUnits="userSpaceOnUse" x="0" y="0" width="1254" height="1254">
    <rect width="1254" height="1254" fill="#fff"/>
    <path d="${body}${crown}" stroke="#000" stroke-width="${2 * p.gap}" stroke-linejoin="round"/>
  </mask>`;
  const toesG = `  <!-- toe pads, cut by a ${p.gap}-unit gap around the stopwatch -->
  <g${toeClass ? ` class="${toeClass}"` : ''} fill="${mono || navy}" mask="url(#${id}-gap)">
${ell}
  </g>`;
  if (mono) {
    return `  <defs>
${gapMask}
  <mask id="${id}-face" maskUnits="userSpaceOnUse" x="0" y="0" width="1254" height="1254">
    <rect width="1254" height="1254" fill="#fff"/>
    <path d="${highlight}"/>
    <g stroke="#000" stroke-linecap="round"><path d="${ticks}" stroke-width="${p.tick.w}"/><path d="${hand}" stroke-width="${p.hand.w}"/></g>
    <circle cx="${p.dial.cx}" cy="${p.dial.cy}" r="${p.hub}"/>
  </mask>
  </defs>
${toesG}
  <!-- stopwatch: crown and case, dial marks knocked out -->
  <path fill="${mono}" mask="url(#${id}-face)" d="${crown}${body}"/>`;
  }
  if (small) {
    return `  <defs>
${gapMask}
  </defs>
${toesG}
  <!-- stopwatch: flat red, one thick hand -->
  <path fill="${C.red}" d="${crown}${body}"/>
  <path d="${hand}" stroke="#fff" stroke-width="${p.hand.w}" stroke-linecap="round"/>
  <circle cx="${p.dial.cx}" cy="${p.dial.cy}" r="${p.hub}" fill="#fff"/>`;
  }
  return `  <defs>
  <linearGradient id="${id}-case" x1="0.25" y1="0" x2="0.6" y2="1">
    <stop offset="0" stop-color="#ef4b2e"/><stop offset="0.5" stop-color="#d8332c"/><stop offset="1" stop-color="#9d1527"/>
  </linearGradient>
  <linearGradient id="${id}-dial" x1="0.2" y1="0.1" x2="0.8" y2="1">
    <stop offset="0" stop-color="#ea4530"/><stop offset="1" stop-color="#cd2a2b"/>
  </linearGradient>
${gapMask}
  </defs>
${toesG}
  <!-- stopwatch = main pad: crown, case, dial -->
  <path fill="${C.crown}" d="${crown}"/>
  <path fill="url(#${id}-case)" d="${body}"/>
  <circle cx="${p.dial.cx}" cy="${p.dial.cy}" r="${p.dial.r}" fill="url(#${id}-dial)"/>
  <path fill="#fff" d="${highlight}"/>
  <g stroke="#fff" stroke-linecap="round">
    <path stroke-width="${p.tick.w}" d="${ticks}"/>
    <path stroke-width="${p.hand.w}" d="${hand}"/>
  </g>
  <circle cx="${p.dial.cx}" cy="${p.dial.cy}" r="${p.hub}" fill="#fff"/>`;
}

export const M = mark();
export const MS = mark({ gap: 34, hand: { w: 50, tip: [732, 582] }, hub: 50 });
const hdr = (title, desc) => `  <title>${title}</title>\n  <!-- ${desc} -->`;
const svg = (vb, w, h, inner, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${w}" height="${h}"${extra}>\n${inner}\n</svg>\n`;
const LIC = 'Pomodoro Paws logo (c) Alain Martini. Coordinates: 1254-unit design grid, see design/README.md.';

// words
const w1 = word('Pomodoro', WORD), w2 = word('Paws', WORD);
const GAPW = 29, total = w1.width + GAPW + w2.width;
export function wordmark(ox, by, s, navy = C.navy, navyClass = '') {
  return `  <!-- wordmark: Nunito wght ${WORD.wght}, ${WORD.track}em tracking, converted to outlines -->
  <path${navyClass ? ` class="${navyClass}"` : ''} fill="${navy}" d="${w1.emit(ox, by, s)}"/>
  <path fill="${C.red}" d="${w2.emit(ox + (w1.width + GAPW) * s, by, s)}"/>`;
}
export const WORDINFO = { total, capH: w1.capH };

const files = {};
const VBM = '226 138 800 800';
files['logo-mark.svg'] = svg(VBM, 800, 800, `${hdr('Pomodoro Paws', LIC)}\n${markBody(M, { id: 'pm' })}`);
files['logo-mark-dark.svg'] = svg(VBM, 800, 800, `${hdr('Pomodoro Paws', LIC + ' Variant for dark backgrounds.')}\n${markBody(M, { id: 'pmd', navy: C.light })}`);
files['logo-mark-small.svg'] = svg(VBM, 800, 800, `${hdr('Pomodoro Paws', LIC + ' Simplified for 16-48 px.')}\n${markBody(MS, { id: 'ps', small: true })}`);
files['logo-mark-mono.svg'] = svg(VBM, 800, 800, `${hdr('Pomodoro Paws', LIC + ' Single colour; change both fill values to recolour.')}\n${markBody(M, { id: 'pmo', mono: C.navy })}`);

// stacked: mark over wordmark (as in the source artwork)
const sx0 = 626 - total / 2;
const stacked = (navy, id) => `${markBody(M, { id, navy })}\n${wordmark(sx0, 1022, 1, navy)}`;
const VBS = `${Math.floor(sx0 - 48)} 156 ${Math.ceil(total + 96)} 918`;
files['logo.svg'] = svg(VBS, Math.ceil(total + 96), 918, `${hdr('Pomodoro Paws', LIC)}\n${stacked(C.navy, 'pl')}`);
files['logo-dark.svg'] = svg(VBS, Math.ceil(total + 96), 918, `${hdr('Pomodoro Paws', LIC + ' Variant for dark backgrounds.')}\n${stacked(C.light, 'pld')}`);

// horizontal: mark left, wordmark right; cap height = 0.36 x mark height, caps centred on the mark
const hs = 0.36 * 668 / w1.capH, capH = w1.capH * hs, base = 538 + capH / 2, hx = 1008 + 110;
const hw = total * hs;
const VBH = `205 164 ${Math.ceil(hx + hw + 40 - 205)} 748`;
const horiz = (navy, id) => `${markBody(M, { id, navy })}\n${wordmark(hx, Math.round(base * 10) / 10, hs, navy)}`;
files['logo-horizontal.svg'] = svg(VBH, Math.ceil(hx + hw + 40 - 205), 748, `${hdr('Pomodoro Paws', LIC)}\n${horiz(C.navy, 'ph')}`);
files['logo-horizontal-dark.svg'] = svg(VBH, Math.ceil(hx + hw + 40 - 205), 748, `${hdr('Pomodoro Paws', LIC + ' Variant for dark backgrounds.')}\n${horiz(C.light, 'phd')}`);

if (process.argv[1].endsWith('build.mjs')) for (const [n, s] of Object.entries(files)) { fs.writeFileSync(OUT + n, fmt(s)); console.log(n, fs.statSync(OUT + n).size, 'bytes'); }
if (process.argv[1].endsWith('build.mjs')) console.log('VBH', VBH, 'VBS', VBS);
