import fs from 'fs'; import path from 'path'; import sharp from 'sharp';
import { Resvg } from '@resvg/resvg-js';
import { vector } from './notif.mjs';
import { REPO } from './paths.mjs';
const D = REPO + 'design/', ICONS = REPO + 'src-tauri/icons/', RES = REPO + 'src-tauri/gen/android/app/src/main/res/';
const svgOf = (f) => fs.readFileSync(D + f, 'utf8');
const raw = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
const png = async (svg, size, out, { opaque } = {}) => {
  let s = sharp(raw(svg, size));
  s = opaque ? s.flatten({ background: opaque }).removeAlpha() : s;
  const b = await s.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, b); return b;
};
const MAC = svgOf('app-icon.svg'), WIN = svgOf('app-icon-windows.svg'), SMALL = svgOf('app-icon-small.svg'), IOS = svgOf('app-icon-ios.svg');
const FG = svgOf('android-foreground.svg'), MONO = svgOf('android-monochrome.svg');
const PLATE = '#fbf8f6';

// desktop PNGs
await png(MAC, 1024, D + 'app-icon.png');
await png(MAC, 512, ICONS + 'icon.png');
await png(SMALL, 32, ICONS + '32x32.png');
await png(MAC, 64, ICONS + '64x64.png');
await png(MAC, 128, ICONS + '128x128.png');
await png(MAC, 256, ICONS + '128x128@2x.png');
// Windows Store tiles
for (const s of [30, 44]) await png(SMALL, s, ICONS + `Square${s}x${s}Logo.png`);
for (const s of [71, 89, 107, 142, 150, 284, 310]) await png(WIN, s, ICONS + `Square${s}x${s}Logo.png`);
await png(WIN, 50, ICONS + 'StoreLogo.png');
// ICO: PNG-compressed frames, like the ones "tauri icon" writes
async function ico(frames, out) {
  const bufs = [];
  for (const [svg, s] of frames) bufs.push(await sharp(raw(svg, s)).png({ compressionLevel: 9 }).toBuffer());
  const head = Buffer.alloc(6 + 16 * bufs.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(bufs.length, 4);
  let off = head.length;
  bufs.forEach((b, i) => { const s = frames[i][1], o = 6 + 16 * i; head[o] = s >= 256 ? 0 : s; head[o + 1] = s >= 256 ? 0 : s; head[o + 2] = 0; head[o + 3] = 0; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(off, o + 12); off += b.length; });
  fs.writeFileSync(out, Buffer.concat([head, ...bufs]));
}
await ico([[SMALL, 16], [SMALL, 24], [SMALL, 32], [WIN, 48], [WIN, 64], [WIN, 256]], ICONS + 'icon.ico');
// iOS: opaque, no alpha channel
for (const f of fs.readdirSync(ICONS + 'ios')) {
  const m = f.match(/AppIcon-([\d.]+)(?:x[\d.]+)?@(\d)x/); if (!m) continue;
  const size = Math.round(parseFloat(m[1]) * +m[2]);
  await png(IOS, size, ICONS + 'ios/' + f, { opaque: PLATE });
}
// Android
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const ANDROID_XML = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/ic_launcher_background"/>
  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
  <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`;
const BG_XML = `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <color name="ic_launcher_background">#FBF8F6</color>
</resources>
`;
for (const root of [ICONS + 'android/', RES]) {
  for (const [d, k] of Object.entries(dens)) {
    const dir = `${root}mipmap-${d}/`;
    await png(FG, Math.round(108 * k), dir + 'ic_launcher_foreground.png');
    await png(MONO, Math.round(108 * k), dir + 'ic_launcher_monochrome.png');
    const L = Math.round(48 * k);
    // legacy (API 24-25): plate shape with a 2 dp margin, the mark 32 dp wide
    const S = Math.round(L * (32 / 48) * (108 / 58)); // mark 32 dp wide
    const inner = await sharp(raw(FG, S)).extract({ left: Math.round((S - L) / 2), top: Math.round((S - L) / 2), width: L, height: L }).png().toBuffer();
    for (const [name, shape] of [['ic_launcher.png', `<rect x="2" y="2" width="44" height="44" rx="9" fill="${PLATE}"/>`], ['ic_launcher_round.png', `<circle cx="24" cy="24" r="22" fill="${PLATE}"/>`]]) {
      const plate = raw(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">${shape}</svg>`, L);
      const b = await sharp(plate).composite([{ input: inner }]).png({ compressionLevel: 9 }).toBuffer();
      fs.writeFileSync(dir + name, b);
    }
  }
  fs.mkdirSync(root + 'mipmap-anydpi-v26', { recursive: true });
  fs.writeFileSync(root + 'mipmap-anydpi-v26/ic_launcher.xml', ANDROID_XML);
  fs.mkdirSync(root + 'values', { recursive: true });
  fs.writeFileSync(root + 'values/ic_launcher_background.xml', BG_XML);
}
fs.writeFileSync(RES + 'drawable/ic_stat_paws.xml', vector());
console.log('done');
