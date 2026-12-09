#!/usr/bin/env node
// Builds the latest.json of a release ONCE, after every desktop build has uploaded its update
// packages and their .sig files (release.yml, job "updater-json").
//
// Why not tauri-action's uploadUpdaterJson: each matrix job downloads latest.json, adds its own
// platforms, deletes the asset and uploads its copy. Two jobs that read before either uploads
// both succeed, and the last one silently drops the other's platform. Here one job reads the
// final list of assets and writes the file once, and it FAILS when a platform is missing, when a
// package has no signature (or a signature has no package), or when a signature is not bound to
// the release version (the app requires it: plugins.updater.requireSignedVersion).
//
//   node scripts/updater-json.mjs --version 0.2.0 --repo owner/name --assets assets.json \
//     --sigs <dir> --notes-file notes.txt --out latest.json
//
// assets.json: the release's assets as the GitHub API lists them ([{ id, name }, ...]).
// <dir>: the text of each .sig asset, saved under the asset's own name.
// Each `url` is the API address of the asset (…/releases/assets/<id>), as tauri-action v1 writes
// it: it stays valid when the draft is published, and the updater asks for it with
// `Accept: application/octet-stream`, which is what that address needs to return the file.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The platforms every release must serve: an installed app on any of them must find itself. */
export const REQUIRED_PLATFORMS = ['windows-x86_64', 'darwin-aarch64', 'darwin-x86_64', 'linux-x86_64'];

/**
 * The installer kind of the generic `<os>-<arch>` entry, in order of preference (the other kinds
 * keep their own `<os>-<arch>-<kind>` entry, which the updater prefers when it matches).
 */
const GENERIC = {
  windows: ['nsis', 'msi'],
  darwin: ['app'],
  linux: ['appimage'],
};

/**
 * What a release asset is as an update package: `{ os, arch, kind }`, or null when it is not one
 * (a .dmg, a .sig, latest.json, an Android file). Names as GitHub stores them: tauri-action turns
 * spaces into dots (`Pomodoro.Paws_0.2.0_x64-setup.exe`) and names the macOS bundles by
 * architecture (`…_aarch64.app.tar.gz`, `…_x64.app.tar.gz`).
 * Throws on a macOS bundle whose architecture cannot be told: guessing would serve the wrong one.
 */
export function classifyAsset(name) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.sig')) return null;
  if (lower.endsWith('-setup.exe')) return windows(lower, 'nsis');
  if (lower.endsWith('.msi')) return windows(lower, 'msi');
  if (lower.endsWith('.app.tar.gz')) {
    if (/[_.-]aarch64\.app\.tar\.gz$/.test(lower)) return { os: 'darwin', arch: 'aarch64', kind: 'app' };
    if (/[_.-](x64|x86_64)\.app\.tar\.gz$/.test(lower)) return { os: 'darwin', arch: 'x86_64', kind: 'app' };
    throw new Error(`${name}: cannot tell the architecture of this macOS update package`);
  }
  if (lower.endsWith('.appimage')) return linux(lower, 'appimage');
  if (lower.endsWith('.deb')) return linux(lower, 'deb');
  if (lower.endsWith('.rpm')) return linux(lower, 'rpm');
  return null;
}

function windows(lower, kind) {
  if (!/(^|[_.-])x64([_.-]|$)/.test(lower)) throw new Error(`${lower}: only x64 Windows packages are built`);
  return { os: 'windows', arch: 'x86_64', kind };
}

function linux(lower, kind) {
  if (!/(amd64|x86_64)/.test(lower)) throw new Error(`${lower}: only x86_64 Linux packages are built`);
  return { os: 'linux', arch: 'x86_64', kind };
}

/** The `version:` field of a signature's trusted comment (what the app compares), or null. */
export function signedVersion(signature) {
  let text;
  try {
    text = Buffer.from(signature.trim(), 'base64').toString('utf8');
  } catch {
    return null;
  }
  const comment = text.split(/\r?\n/).find((line) => line.startsWith('trusted comment: '));
  if (!comment) return null;
  const field = comment.slice('trusted comment: '.length).split('\t').find((f) => f.startsWith('version:'));
  return field ? field.slice('version:'.length) : null;
}

/**
 * Of two packages for the same entry, the one to serve. The two Windows MSIs differ only in the
 * language of the setup: the Italian one is served, as the app is Italian.
 */
function better(a, b) {
  const score = (n) => (n.toLowerCase().includes('it-it') ? 1 : 0);
  if (score(a) !== score(b)) return score(a) > score(b) ? a : b;
  return a < b ? a : b;
}

/**
 * Builds latest.json. `assets`: [{ id, name }] of the release; `signatures`: the text of each
 * .sig asset, by the asset's name. Throws with every problem listed when the file would be
 * incomplete or wrong: nothing half-made is ever uploaded.
 */
export function buildUpdaterJson({ version, notes, pubDate, repo, assets, signatures }) {
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`not a version: ${version}`);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`not a repository: ${repo}`);
  const problems = [];
  const byName = new Map(assets.map((a) => [a.name, a]));
  const chosen = new Map(); // "<os>-<arch>-<kind>" -> asset

  for (const asset of assets) {
    let kind;
    try {
      kind = classifyAsset(asset.name);
    } catch (error) {
      problems.push(error.message);
      continue;
    }
    if (!kind) continue;
    if (!asset.name.includes(version)) {
      problems.push(`${asset.name}: not a package of version ${version}`);
      continue;
    }
    const signature = signatures[`${asset.name}.sig`];
    if (typeof signature !== 'string' || signature.trim() === '') {
      problems.push(`${asset.name}: no signature (${asset.name}.sig)`);
      continue;
    }
    const signed = signedVersion(signature);
    if (signed !== version) {
      problems.push(`${asset.name}: signature bound to ${signed === null ? 'no version' : `version ${signed}`}, not ${version}`);
      continue;
    }
    const key = `${kind.os}-${kind.arch}-${kind.kind}`;
    const current = chosen.get(key);
    chosen.set(key, current ? byName.get(better(current.name, asset.name)) : asset);
  }
  for (const sigName of Object.keys(signatures)) {
    if (!byName.has(sigName.replace(/\.sig$/, ''))) problems.push(`${sigName}: signature without its package`);
  }

  const platforms = {};
  const entry = (asset) => ({
    signature: signatures[`${asset.name}.sig`].trim(),
    url: `https://api.github.com/repos/${repo}/releases/assets/${asset.id}`,
  });
  for (const [key, asset] of [...chosen].sort(([a], [b]) => a.localeCompare(b))) platforms[key] = entry(asset);
  for (const [os, kinds] of Object.entries(GENERIC)) {
    for (const arch of ['x86_64', 'aarch64']) {
      const kind = kinds.find((k) => chosen.has(`${os}-${arch}-${k}`));
      if (kind) platforms[`${os}-${arch}`] = entry(chosen.get(`${os}-${arch}-${kind}`));
    }
  }
  const missing = REQUIRED_PLATFORMS.filter((p) => !platforms[p]);
  if (missing.length) problems.push(`missing platforms: ${missing.join(', ')}`);
  if (problems.length) throw new Error(`latest.json not written:\n- ${problems.join('\n- ')}`);

  const sorted = Object.fromEntries(Object.entries(platforms).sort(([a], [b]) => a.localeCompare(b)));
  return { version, notes, pub_date: pubDate, platforms: sorted };
}

function main(argv) {
  const opt = (flag) => {
    const at = argv.indexOf(flag);
    if (at === -1 || argv[at + 1] === undefined) throw new Error(`missing ${flag}`);
    return argv[at + 1];
  };
  const assets = JSON.parse(readFileSync(opt('--assets'), 'utf8')).map(({ id, name }) => ({ id, name }));
  const dir = opt('--sigs');
  const signatures = {};
  for (const { name } of assets) {
    if (name.endsWith('.sig') && existsSync(join(dir, name))) signatures[name] = readFileSync(join(dir, name), 'utf8');
  }
  const json = buildUpdaterJson({
    version: opt('--version').replace(/^v/, ''),
    notes: readFileSync(opt('--notes-file'), 'utf8').trim(),
    pubDate: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    repo: opt('--repo'),
    assets,
    signatures,
  });
  writeFileSync(opt('--out'), `${JSON.stringify(json, null, 2)}\n`);
  console.log(`latest.json: ${Object.keys(json.platforms).join(', ')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error title=latest.json::${String(error.message).replaceAll('\n', '%0A')}`);
    process.exit(1);
  }
}
