// @vitest-environment node
// scripts/updater-json.mjs: the latest.json that release.yml writes once, after every desktop build.
import { describe, expect, it } from 'vitest';
import { buildUpdaterJson, classifyAsset, REQUIRED_PLATFORMS, signedVersion } from '../../scripts/updater-json.mjs';

/** A signature as the Tauri CLI writes it (base64 of the minisign text), bound to `version`. */
function sig(file: string, version: string | null): string {
  const fields = [`timestamp:1796853927`, `file:${file}`, ...(version === null ? [] : [`version:${version}`])];
  const text = [
    'untrusted comment: signature from tauri secret key',
    'RUTEuaQiARu7PGlmYWtlIHNpZ25hdHVyZSBmb3IgdGVzdHM=',
    `trusted comment: ${fields.join('\t')}`,
    'ZmFrZSBnbG9iYWwgc2lnbmF0dXJl',
  ].join('\n');
  return btoa(text); // ASCII only here
}

const V = '0.2.0';
/** The update packages of one release, as tauri-action names them on GitHub. */
const PACKAGES = [
  `Pomodoro.Paws_${V}_x64-setup.exe`,
  `Pomodoro.Paws_${V}_x64_en-US.msi`,
  `Pomodoro.Paws_${V}_x64_it-IT.msi`,
  `Pomodoro.Paws_${V}_aarch64.app.tar.gz`,
  `Pomodoro.Paws_${V}_x64.app.tar.gz`,
  `Pomodoro.Paws_${V}_amd64.AppImage`,
  `Pomodoro.Paws_${V}_amd64.deb`,
  `Pomodoro.Paws-${V}-1.x86_64.rpm`,
];
const OTHERS = [`Pomodoro.Paws_${V}_aarch64.dmg`, `Pomodoro.Paws_${V}_x64.dmg`, `PomodoroPaws_${V}_android.apk`];

function release(packages = PACKAGES, signedAs: (name: string) => string | null = () => V) {
  let id = 100;
  const assets: { id: number; name: string }[] = [];
  const signatures: Record<string, string> = {};
  for (const name of packages) {
    assets.push({ id: id++, name });
    assets.push({ id: id++, name: `${name}.sig` });
    signatures[`${name}.sig`] = `${sig(name, signedAs(name))}\n`;
  }
  for (const name of OTHERS) assets.push({ id: id++, name });
  return { version: V, notes: 'Novità', pubDate: '2026-12-09T10:00:00Z', repo: 'inalto/pomodoro-paws', assets, signatures };
}

describe('updater-json: latest.json built once from the final release assets', () => {
  it('serves every platform, with the generic entries the app falls back to', () => {
    const input = release();
    const json = buildUpdaterJson(input);
    expect(json.version).toBe(V);
    expect(json.notes).toBe('Novità');
    expect(Object.keys(json.platforms).sort()).toEqual([
      'darwin-aarch64', 'darwin-aarch64-app', 'darwin-x86_64', 'darwin-x86_64-app',
      'linux-x86_64', 'linux-x86_64-appimage', 'linux-x86_64-deb', 'linux-x86_64-rpm',
      'windows-x86_64', 'windows-x86_64-msi', 'windows-x86_64-nsis',
    ]);
    for (const p of REQUIRED_PLATFORMS) expect(json.platforms[p]).toBeDefined();

    const idOf = (name: string) => input.assets.find((a) => a.name === name)!.id;
    const url = (name: string) => `https://api.github.com/repos/inalto/pomodoro-paws/releases/assets/${idOf(name)}`;
    // Generic Windows entry: NSIS. MSI installs get the Italian MSI. Linux generic: AppImage.
    expect(json.platforms['windows-x86_64'].url).toBe(url(`Pomodoro.Paws_${V}_x64-setup.exe`));
    expect(json.platforms['windows-x86_64-msi'].url).toBe(url(`Pomodoro.Paws_${V}_x64_it-IT.msi`));
    expect(json.platforms['darwin-aarch64'].url).toBe(url(`Pomodoro.Paws_${V}_aarch64.app.tar.gz`));
    expect(json.platforms['darwin-x86_64'].url).toBe(url(`Pomodoro.Paws_${V}_x64.app.tar.gz`));
    expect(json.platforms['linux-x86_64'].url).toBe(url(`Pomodoro.Paws_${V}_amd64.AppImage`));
    expect(json.platforms['linux-x86_64-rpm'].url).toBe(url(`Pomodoro.Paws-${V}-1.x86_64.rpm`));
    // The signature is the .sig text, without the trailing newline.
    expect(json.platforms['windows-x86_64'].signature).toBe(sig(`Pomodoro.Paws_${V}_x64-setup.exe`, V));
  });

  it.each(REQUIRED_PLATFORMS)('fails instead of writing a file without %s', (platform) => {
    const drop: Record<string, RegExp> = {
      'windows-x86_64': /(setup\.exe|\.msi)$/,
      'darwin-aarch64': /aarch64\.app\.tar\.gz$/,
      'darwin-x86_64': /x64\.app\.tar\.gz$/,
      'linux-x86_64': /\.AppImage$/,
    };
    const input = release(PACKAGES.filter((n) => !drop[platform].test(n)));
    expect(() => buildUpdaterJson(input)).toThrow(new RegExp(`missing platforms: ${platform}`));
  });

  it('fails on a package without its signature, and on a signature without its package', () => {
    const input = release();
    delete input.signatures[`Pomodoro.Paws_${V}_amd64.deb.sig`];
    expect(() => buildUpdaterJson(input)).toThrow(/amd64\.deb: no signature/);

    const orphan = release();
    orphan.assets = orphan.assets.filter((a) => a.name !== `Pomodoro.Paws_${V}_amd64.deb`);
    expect(() => buildUpdaterJson(orphan)).toThrow(/amd64\.deb\.sig: signature without its package/);
  });

  it('fails on a signature not bound to this version (the app would refuse it)', () => {
    const unbound = release(PACKAGES, (n) => (n.endsWith('.AppImage') ? null : V));
    expect(() => buildUpdaterJson(unbound)).toThrow(/AppImage: signature bound to no version, not 0\.2\.0/);
    const older = release(PACKAGES, (n) => (n.endsWith('-setup.exe') ? '0.1.0' : V));
    expect(() => buildUpdaterJson(older)).toThrow(/setup\.exe: signature bound to version 0\.1\.0/);
  });

  it('fails on a package of another version left in the release', () => {
    const input = release();
    input.assets.push({ id: 999, name: 'Pomodoro.Paws_0.1.0_x64-setup.exe' });
    input.signatures['Pomodoro.Paws_0.1.0_x64-setup.exe.sig'] = sig('x', '0.1.0');
    input.assets.push({ id: 998, name: 'Pomodoro.Paws_0.1.0_x64-setup.exe.sig' });
    expect(() => buildUpdaterJson(input)).toThrow(/not a package of version 0\.2\.0/);
  });

  it('tells the packages apart by name, and refuses a macOS bundle of unknown architecture', () => {
    expect(classifyAsset('Pomodoro.Paws_0.2.0_x64-setup.exe')).toEqual({ os: 'windows', arch: 'x86_64', kind: 'nsis' });
    expect(classifyAsset('Pomodoro.Paws_0.2.0_aarch64.app.tar.gz')).toEqual({ os: 'darwin', arch: 'aarch64', kind: 'app' });
    expect(classifyAsset('Pomodoro.Paws_0.2.0_x64.app.tar.gz')).toEqual({ os: 'darwin', arch: 'x86_64', kind: 'app' });
    for (const other of ['latest.json', 'x.dmg', 'x.apk', 'x.aab', 'Pomodoro.Paws_0.2.0_x64-setup.exe.sig']) {
      expect(classifyAsset(other)).toBeNull();
    }
    expect(() => classifyAsset('Pomodoro.Paws.app.tar.gz')).toThrow(/architecture/);
  });

  it('reads the signed version the way the updater does', () => {
    expect(signedVersion(sig('f', '1.2.3'))).toBe('1.2.3');
    expect(signedVersion(sig('f', null))).toBeNull();
    expect(signedVersion('not base64 at all')).toBeNull();
  });
});
