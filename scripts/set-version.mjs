#!/usr/bin/env node
// One version for the whole project, kept in sync from a single command.
//
//   node scripts/set-version.mjs 0.2.0           write the version everywhere
//   node scripts/set-version.mjs --check v0.2.0  fail if any file disagrees (used by release.yml)
//   node scripts/set-version.mjs --print         print the version found in each file
//
// Files (edited as text, so formatting and comments are preserved):
//   package.json                      "version"
//   package-lock.json                 root "version" and packages[""].version
//   Cargo.toml                        [workspace.package] version (pk-core, pk-wasm and the app inherit it)
//   Cargo.lock                        the three workspace packages (cargo would rewrite them anyway)
//   src-tauri/tauri.conf.json         "version", only if the key is present. When it is absent Tauri
//                                     uses the Cargo version.
//   src/config.ts                     APP_VERSION, the version the UI shows (Settings, About)
// Add --root <dir> to work on another copy of the repository (used to test the script).

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const WORKSPACE_PACKAGES = ['pk-core', 'pk-wasm', 'pomodoro-paws'];

const args = process.argv.slice(2);
let root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rootAt = args.indexOf('--root');
if (rootAt !== -1) {
  root = resolve(args[rootAt + 1] ?? '');
  args.splice(rootAt, 2);
}
const mode = args[0] === '--check' ? 'check' : args[0] === '--print' ? 'print' : 'set';
const wanted = (mode === 'set' ? args[0] : args[1])?.replace(/^v/, '');

const fail = (message) => {
  console.error(`set-version: ${message}`);
  process.exit(1);
};

const path = (relative) => join(root, relative);
const read = (relative) => readFileSync(path(relative), 'utf8');

// Each entry reads the current version(s) of one file and knows how to rewrite them.
const targets = [
  {
    file: 'package.json',
    find: (text) => [text.match(/^  "version":\s*"([^"]+)"/m)?.[1]],
    replace: (text, v) => text.replace(/^(  "version":\s*")[^"]+(")/m, `$1${v}$2`),
  },
  {
    file: 'package-lock.json',
    optional: true,
    // The first two "version" keys of the lock are the root package, the rest are dependencies.
    find: (text) => {
      const lock = JSON.parse(text);
      return [lock.version, lock.packages?.['']?.version];
    },
    replace: (text, v) => {
      let seen = 0;
      return text.replace(/^(\s*"version":\s*")[^"]+(")/gm, (m, a, b) => (seen++ < 2 ? `${a}${v}${b}` : m));
    },
  },
  {
    file: 'Cargo.toml',
    find: (text) => [text.match(/\[workspace\.package\][^[]*?^version\s*=\s*"([^"]+)"/ms)?.[1]],
    replace: (text, v) =>
      text.replace(/(\[workspace\.package\][^[]*?^version\s*=\s*")[^"]+(")/ms, `$1${v}$2`),
  },
  {
    file: 'Cargo.lock',
    optional: true,
    find: (text) =>
      WORKSPACE_PACKAGES.map((name) => text.match(new RegExp(`^name = "${name}"\r?\nversion = "([^"]+)"`, 'm'))?.[1]),
    replace: (text, v) =>
      WORKSPACE_PACKAGES.reduce(
        (t, name) => t.replace(new RegExp(`(^name = "${name}"\r?\nversion = ")[^"]+(")`, 'm'), `$1${v}$2`),
        text,
      ),
  },
  {
    file: 'src-tauri/tauri.conf.json',
    // Absent key: nothing to keep in sync (Tauri falls back to Cargo.toml).
    find: (text) => [text.match(/^  "version":\s*"([^"]+)"/m)?.[1] ?? null],
    replace: (text, v) => (/^  "version":/m.test(text) ? text.replace(/^(  "version":\s*")[^"]+(")/m, `$1${v}$2`) : text),
  },
  {
    file: 'src/config.ts',
    find: (text) => [text.match(/^export const APP_VERSION = '([^']+)';/m)?.[1]],
    replace: (text, v) => text.replace(/^(export const APP_VERSION = ')[^']+(';)/m, `$1${v}$2`),
  },
];

const found = [];
for (const t of targets) {
  if (!existsSync(path(t.file))) {
    if (t.optional) continue;
    fail(`${t.file} not found under ${root}`);
  }
  const versions = t.find(read(t.file));
  if (versions.some((v) => v === undefined)) fail(`could not find the version in ${t.file}`);
  found.push({ file: t.file, versions: versions.filter((v) => v !== null) });
}

if (mode === 'print') {
  for (const { file, versions } of found) console.log(`${file}: ${versions.join(', ') || '(none, uses Cargo.toml)'}`);
  process.exit(0);
}

if (!wanted || !SEMVER.test(wanted)) fail(`give a version like 1.2.3 (got "${wanted ?? ''}")`);

if (mode === 'check') {
  const wrong = found.flatMap(({ file, versions }) => versions.filter((v) => v !== wanted).map((v) => `${file} has ${v}`));
  if (wrong.length) fail(`expected ${wanted} everywhere but ${wrong.join('; ')}`);
  console.log(`All version fields are ${wanted}.`);
  process.exit(0);
}

for (const t of targets) {
  if (!existsSync(path(t.file))) continue;
  const before = read(t.file);
  const after = t.replace(before, wanted);
  if (after !== before) writeFileSync(path(t.file), after);
}
console.log(`Version set to ${wanted}. Review with git diff, then commit and tag v${wanted}.`);
