// Notification small icon: white silhouette of the simplified mark, as an Android VectorDrawable.
import { MS } from './build.mjs';
const p = MS.p, r1 = (v) => Math.round(v * 10) / 10, g = p.gap;
const RR = p.R + g, bx = p.bx, cy = p.cy;
const c = p.cap, X0 = c.x - g, X1 = c.x + c.w + g, Y0 = c.y - g, Y1 = c.y + c.h + g, cr = c.r + g;
// junction of the expanded case circle with the expanded cap's vertical side (or its lower corner arc)
function junction(side) { // side -1 left, +1 right
  const xEdge = side < 0 ? X0 : X1, ccx = side < 0 ? X0 + cr : X1 - cr, ccy = Y1 - cr;
  // walk down the cap side: straight part then the corner arc; find where it meets the circle
  let best = null;
  for (let t = 0; t <= 1; t += 0.0005) {
    const a = Math.PI / 2 * t; // 0 = start of corner (side), 90deg = bottom
    const x = ccx - side * -1 * 0 + (side < 0 ? -1 : 1) * cr * Math.cos(a), y = ccy + cr * Math.sin(a);
    const d = Math.hypot(x - bx, y - cy) - RR;
    if (best === null || Math.abs(d) < Math.abs(best.d)) best = { x, y, d, a };
  }
  return best;
}
const L = junction(-1), Rj = junction(1);
const clip = `M0,0H1254V1254H${r1(bx + RR)}V${cy}`
  + `A${RR},${RR} 0,0 0 ${r1(Rj.x)},${r1(Rj.y)}`
  + `A${cr},${cr} 0,0 0 ${X1},${Y1 - cr}V${Y0 + cr}A${cr},${cr} 0,0 0 ${X1 - cr},${Y0}H${X0 + cr}A${cr},${cr} 0,0 0 ${X0},${Y0 + cr}V${Y1 - cr}`
  + `A${cr},${cr} 0,0 0 ${r1(L.x)},${r1(L.y)}`
  + `A${RR},${RR} 0,0 0 ${r1(bx - RR)},${cy}V1254H0Z`;
// hand + hub as one outline (cut out of the case with evenOdd)
const H = [p.dial.cx, p.dial.cy], T = p.hand.tip, w = p.hand.w / 2, rh = p.hub;
const len = Math.hypot(T[0] - H[0], T[1] - H[1]), u = [(T[0] - H[0]) / len, (T[1] - H[1]) / len], n = [-u[1], u[0]];
const s0 = Math.sqrt(rh * rh - w * w);
const P = (o, a, b) => [r1(o[0] + a * n[0] + b * u[0]), r1(o[1] + a * n[1] + b * u[1])];
const p1 = P(H, w, s0), p2 = P(T, w, 0), p3 = P(T, -w, 0), p4 = P(H, -w, s0);
const hand = `M${p1}L${p2}A${w},${w} 0,0 0 ${p3}L${p4}A${rh},${rh} 0,1 0 ${p1}Z`;
const ell = (t) => `M${r1(t.cx - t.rx)},${t.cy}a${t.rx},${t.ry} 0,1 0 ${2 * t.rx},0a${t.rx},${t.ry} 0,1 0 -${2 * t.rx},0Z`;
export const parts = { clip, hand, crown: MS.crown, body: MS.body, toes: MS.toes, ell };
export function vector() {
  const toes = MS.toes.map(t => `      <group android:rotation="${t.rot}" android:pivotX="${t.cx}" android:pivotY="${t.cy}">
        <path android:fillColor="#FFFFFFFF" android:pathData="${ell(t)}" />
      </group>`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Status-bar icon of the phase-end notification: the Pomodoro Paws mark (paw print whose main pad
     is a stopwatch, design/logo-mark-small.svg) as a white silhouette with the clock hand cut out,
     as Android requires. Coordinates are the logo's design grid (design/README.md).
     Named in src-tauri/src/host.rs (ANDROID_STATUS_ICON). -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="800"
    android:viewportHeight="800">
  <group android:translateX="-226" android:translateY="-138">
    <!-- toe pads, clipped by a gap around the stopwatch -->
    <group>
      <clip-path android:pathData="${clip}" />
${toes}
    </group>
    <!-- stopwatch crown -->
    <path android:fillColor="#FFFFFFFF" android:pathData="${MS.crown}" />
    <!-- stopwatch case with the hand and hub cut out -->
    <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd" android:pathData="${MS.body}${hand}" />
  </group>
</vector>
`;
}
export function svgPreview() {
  const toes = MS.toes.map(t => `<path transform="rotate(${t.rot} ${t.cx} ${t.cy})" d="${ell(t)}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="226 138 800 800" width="800" height="800"><defs><clipPath id="c"><path d="${clip}"/></clipPath></defs>
<g fill="#fff"><g clip-path="url(#c)">${toes}</g><path d="${MS.crown}"/><path fill-rule="evenodd" d="${MS.body}${hand}"/></g></svg>`;
}
if (process.argv[2] === 'preview') { const fs = await import('fs'); fs.writeFileSync('notif-preview.svg', svgPreview()); }
