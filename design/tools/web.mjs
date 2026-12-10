import fs from 'fs'; import sharp from 'sharp'; import { Resvg } from '@resvg/resvg-js';
import { markBody, MS, M, C } from './build.mjs';
import { REPO as R } from './paths.mjs';
const D = R + 'design/';
const raw = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="226 138 800 800">
  <title>Pomodoro Paws</title>
  <!-- Pomodoro Paws logo (c) Alain Martini: design/logo-mark-small.svg with light toe pads on dark browser themes. -->
  <style>@media (prefers-color-scheme: dark) { .toe { fill: ${C.light}; } }</style>
${markBody(MS, { id: 'fv', small: true, toeClass: 'toe' })}
</svg>
`.replace(/\n\s*\n/g, '\n');
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="${C.plate}"/><g transform="translate(${512 - 626.5 * 760 / 763 * 0.98} ${512 - 538 * 760 / 763 * 0.98}) scale(${760 / 763 * 0.98})">${markBody(M, { id: 'mk' })}</g></svg>`;
// maskable safe zone: circle of radius 40% (410 of 1024); mark half-width ~ 372 at this scale
const ico = async (frames, out) => {
  const bufs = []; for (const [svg, s] of frames) bufs.push(await sharp(raw(svg, s)).png({ compressionLevel: 9 }).toBuffer());
  const head = Buffer.alloc(6 + 16 * bufs.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(bufs.length, 4); let off = head.length;
  bufs.forEach((b, i) => { const s = frames[i][1], o = 6 + 16 * i; head[o] = s; head[o + 1] = s; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(off, o + 12); off += b.length; });
  fs.writeFileSync(out, Buffer.concat([head, ...bufs]));
};
const SMALL = fs.readFileSync(D + 'app-icon-small.svg', 'utf8'), WIN = fs.readFileSync(D + 'app-icon-windows.svg', 'utf8'), IOS = fs.readFileSync(D + 'app-icon-ios.svg', 'utf8');

for (const dir of [R + 'public/', R + 'site/']) {
  fs.writeFileSync(dir + 'favicon.svg', favicon);
  await ico([[SMALL, 16], [SMALL, 32], [WIN, 48]], dir + 'favicon.ico');
}
const P = R + 'public/';
fs.writeFileSync(P + 'apple-touch-icon.png', await sharp(raw(IOS, 180)).flatten({ background: C.plate }).removeAlpha().png({ compressionLevel: 9 }).toBuffer());
fs.writeFileSync(P + 'icon-192.png', await sharp(raw(WIN, 192)).png({ compressionLevel: 9 }).toBuffer());
fs.writeFileSync(P + 'icon-512.png', await sharp(raw(WIN, 512)).png({ compressionLevel: 9 }).toBuffer());
fs.writeFileSync(P + 'icon-maskable-512.png', await sharp(raw(maskable, 512)).flatten({ background: C.plate }).removeAlpha().png({ compressionLevel: 9 }).toBuffer());
// site logo copies
fs.mkdirSync(R + 'site/img', { recursive: true });
for (const f of ['logo-horizontal.svg', 'logo-horizontal-dark.svg']) fs.copyFileSync(D + f, R + 'site/img/' + f);
console.log('web ok');
