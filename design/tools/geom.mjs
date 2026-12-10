// Pomodoro Paws logo geometry, in the source image's pixel space (1254 x 1254). Axis x = 626.
import * as fontkit from 'fontkit';
import { REPO } from './paths.mjs';
const r1 = (v) => Math.round(v * 10) / 10;
export const NAVY = '#262e3c', NAVY_DARK_ALT = '#f4eadc', RED = '#d8352b', RED_WORD = '#d8352b', BG = '#fdfbfc';

export function mark(P = {}) {
  const p = {
    ax: 626, bx: 623.5, cy: 713.5, R: 230.5, fr: 130, fdx: 96.4, bottom: 872, dip: 865,
    toeTop: { cx: 497, cy: 340, rx: 107, ry: 136, rot: -3 },
    toeSide: { cx: 338, cy: 519, rx: 90, ry: 110, rot: -27 },
    gap: 20,
    cap: { x: 563, y: 413, w: 126, h: 48, r: 18 }, stem: { w: 58, y: 455, h: 40 },
    dial: { cx: 626, cy: 688, r: 174 }, hlInner: 207, hlOuter: 176,
    hlA: -167, hlB: -51, // degrees on the dial circle (0 = 3 o'clock, negative = up)
    tick: { w: 19, v: [[546.5, 570.5], [796.5, 820.5]], h: [[469.5, 492.5], [760.5, 784.5]] },
    hand: { w: 22, tip: [719, 597] }, hub: 29.5,
    ...P,
  };
  const { ax, cy, R, fr, fdx, bottom, dip } = p; const bx = p.bx;
  const fcy = bottom - fr;
  // tangent point between main circle and fillet circle
  const d = Math.hypot(fdx, fcy - cy);
  const tx = fdx / d * R, ty = (fcy - cy) / d * R;
  const top = cy - R;
  const body = `M${bx} ${top}A${R} ${R} 0 0 1 ${r1(bx + tx)} ${r1(cy + ty)}A${fr} ${fr} 0 0 1 ${r1(bx + fdx)} ${bottom}`
    + `C${r1(bx + fdx * 0.66)} ${bottom} ${r1(bx + fdx * 0.33)} ${dip} ${bx} ${dip}`
    + `C${r1(bx - fdx * 0.33)} ${dip} ${r1(bx - fdx * 0.66)} ${bottom} ${r1(bx - fdx)} ${bottom}`
    + `A${fr} ${fr} 0 0 1 ${r1(bx - tx)} ${r1(cy + ty)}A${R} ${R} 0 0 1 ${bx} ${top}Z`;
  const c = p.cap, s = p.stem;
  const crown = `M${c.x + c.r} ${c.y}h${c.w - 2 * c.r}a${c.r} ${c.r} 0 0 1 ${c.r} ${c.r}v${c.h - 2 * c.r}a${c.r} ${c.r} 0 0 1 -${c.r} ${c.r}h-${c.w - 2 * c.r}a${c.r} ${c.r} 0 0 1 -${c.r} -${c.r}v-${c.h - 2 * c.r}a${c.r} ${c.r} 0 0 1 ${c.r} -${c.r}Z`
    + `M${ax - s.w / 2} ${s.y}h${s.w}v${s.h}h-${s.w}Z`;
  const toes = [];
  for (const [t, m] of [[p.toeTop, 1], [p.toeSide, 1]]) {
    toes.push({ cx: t.cx, cy: t.cy, rx: t.rx, ry: t.ry, rot: t.rot });
    toes.push({ cx: r1(2 * ax - t.cx), cy: t.cy, rx: t.rx, ry: t.ry, rot: -t.rot });
  }
  const D = p.dial, rad = (a) => a * Math.PI / 180;
  const A = [r1(D.cx + p.hlOuter * Math.cos(rad(p.hlA))), r1(D.cy + p.hlOuter * Math.sin(rad(p.hlA)))];
  const B = [r1(D.cx + p.hlOuter * Math.cos(rad(p.hlB))), r1(D.cy + p.hlOuter * Math.sin(rad(p.hlB)))];
  const highlight = `M${A[0]} ${A[1]}A${p.hlOuter} ${p.hlOuter} 0 0 1 ${B[0]} ${B[1]}A${p.hlInner} ${p.hlInner} 0 0 0 ${A[0]} ${A[1]}Z`;
  const T = p.tick;
  const ticks = T.v.map(([a, b]) => `M${D.cx} ${a}V${b}`).join('') + T.h.map(([a, b]) => `M${a} ${D.cy}H${b}`).join('');
  return { p, body, crown, toes, highlight, ticks, top };
}

export function word(text, { size, track, wght = 900 }) {
  const f0 = fontkit.openSync(REPO + 'node_modules/@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2');
  const f = f0.getVariation({ wght });
  const k = size / f.unitsPerEm;
  const run = f.layout(text);
  let x = 0; const glyphs = []; let minx = 1e9, maxx = -1e9;
  run.glyphs.forEach((g, i) => {
    glyphs.push({ g, x });
    const bb = g.path.bbox; minx = Math.min(minx, x + bb.minX * k); maxx = Math.max(maxx, x + bb.maxX * k);
    x += run.positions[i].xAdvance * k + track * size;
  });
  // returns a function that emits path data with the ink-left at ox and baseline at by
  const emit = (ox, by, s = 1) => glyphs.map(({ g, x }) => {
    let out = '';
    for (const c of g.path.commands) {
      const a = c.args; const pts = [];
      for (let j = 0; j < a.length; j += 2) pts.push(r1(ox + (x - minx + a[j] * k) * s), r1(by - a[j + 1] * k * s));
      out += { moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' }[c.command] + pts.join(' ');
    }
    return out;
  }).join('');
  return { width: maxx - minx, emit, capH: 705 * k };
}
