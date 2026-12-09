**English** · [Italiano](Installazione-e-build)

# Install and build

> **Status when this was written (version 0.1.0).** The first release has not been published yet,
> so there are no installers to download. The workflows that build them have never run on GitHub.
> Until the first release exists, the options are the web version and building from source.

## Where it runs

| Platform | Status |
| --- | --- |
| **Web** | Works now: nothing to install. History is kept in the browser's `localStorage`, about 5 MB. |
| **Windows** | Tried by the author: tests, build and launch of the desktop app were run on Windows 11. Installers are planned (`.exe` and `.msi`). |
| **macOS** | Same code, not tried yet. Installer planned (`.dmg`, Apple Silicon and Intel). |
| **Linux** | Same code, not tried yet on a desktop. Packages planned (`.AppImage`, `.deb`, `.rpm`). |
| **Android** | A debug APK was built on Windows and run in an Android 16 emulator; not tried on real phones or as a signed release build. An experimental `.apk` is planned. |
| **iOS** | Set up and documented, not verified. It can only be built from source, on a Mac, with an Apple developer account. |

There are no store listings (no Microsoft Store, Mac App Store, Google Play or App Store).

## The web version

Open it in a browser: it is published under `/app/` on the project's GitHub Pages site,
`https://inalto.github.io/pomodoro-paws/app/`. It is a static site, so you can also host it
yourself: build it (see below) and serve the `dist/` folder.

Your history stays in that browser, on that device. If the browser clears site data, the history is
gone; export it now and then (see [Backup, import and export](Backup-Import-Export)).

## Installers

Once the first release is published, the installers will be on the project's *Releases* page:
<https://github.com/inalto/pomodoro-paws/releases>. A release is first created as a draft and
published by hand after trying at least one installer.

The installers are **not signed** for now, so each system shows a warning the first time. See
[Troubleshooting and FAQ](Troubleshooting-and-FAQ) for what to do on each one.

On Windows there is a single `.exe` installer, in English and Italian: you pick the language at
start, preset to the system's. It installs for your user, without administrator rights. The
`.msi` files are two, one per language, and install for the whole computer.

The desktop app can update itself: it tells you when a new version is published and installs it
only when you ask, never during a session (**Impostazioni → Aggiornamenti**, Settings → Updates;
see [Privacy](Privacy)). Until a release is published the check finds nothing.

## Building from source

You need [Rust](https://rustup.rs) (stable), Node.js 20 or newer, and the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system. On Linux, the
CI workflow installs these packages (Debian and Ubuntu names):
`libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev
libayatana-appindicator3-dev librsvg2-dev`.

```bash
git clone https://github.com/inalto/pomodoro-paws.git
cd pomodoro-paws
rustup target add wasm32-unknown-unknown
npm install
```

| What | Command |
| --- | --- |
| Desktop app in development | `npm run tauri dev` |
| Desktop app, installable package | `npm run tauri build` |
| Web version in development (<http://localhost:1420>) | `npm run dev` |
| Static web version in `dist/` | `npm run build` |
| Android and iOS | see [docs/mobile.md](https://github.com/inalto/pomodoro-paws/blob/main/docs/mobile.md) (in Italian) |

`npm run build` also compiles the Rust core to WebAssembly, which the web version and the tests
need. The repository must be public for the clone command above to work for others.

### Tests

```bash
npm run build          # also compiles the core to WebAssembly (needed by the tests)
npm test               # unit tests (Vitest)
npx playwright install chromium && npm run test:e2e   # end-to-end and accessibility
cargo test --workspace # core, wasm binding, SQLite store
```

### Where the desktop app keeps its data

In the app's data folder of your system, in the file `pomodoro-paws.sqlite3`. For a portable
install, or to run a copy next to the installed app, set the environment variable
`POMODORO_PAWS_DATA_DIR` to another folder before starting it: the app then uses that folder, and
two copies on different folders can run at the same time.

## Releasing (for maintainers)

A release is made with `npm run release:version -- X.Y.Z`, a commit, a tag `vX.Y.Z` and a push; the
Release workflow builds the installers and creates a draft. The steps, the optional signing
secrets and the manual iOS steps are in
[docs/releasing.en.md](https://github.com/inalto/pomodoro-paws/blob/main/docs/releasing.en.md).
