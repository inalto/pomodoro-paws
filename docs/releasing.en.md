# Releasing Pomodoro Paws

Italian version: [releasing.md](releasing.md).

> **Status:** the workflows in `.github/workflows` were written from the current Tauri and
> GitHub documentation and checked with `actionlint` and a YAML parser, but **they have never
> run on GitHub**. Expect to fix a few things on the first run, most likely the Linux AppImage
> step, the Android job and the signing steps (see "First run" at the end).

## Cut a release

1. Make sure `main` is green (the **CI** workflow).
2. Set the version everywhere, with one command:

   ```bash
   npm run release:version -- 0.2.0
   ```

   It updates `package.json`, `package-lock.json`, the Cargo workspace version in `Cargo.toml`
   (pk-core, pk-wasm and the app inherit it), the three workspace entries in `Cargo.lock`,
   `"version"` in `src-tauri/tauri.conf.json` and `APP_VERSION` in `src/config.ts` (the version
   the app shows in Info and Impostazioni; a Rust test compares it with Cargo).
   `npm run release:version -- --print` shows what each file contains, `--check 0.2.0` fails when
   something differs (the release workflow uses it). Optional: write the notes of the update
   notice in `release-notes/0.2.0.md` (plain text, see below).
3. Commit and tag:

   ```bash
   git commit -am "chore: release 0.2.0"
   git tag v0.2.0
   git push origin main v0.2.0
   ```

4. The **Release** workflow starts on the tag. It first checks that tag and versions agree and
   fails with a clear message if not (fix, delete the tag with
   `git tag -d v0.2.0 && git push origin :refs/tags/v0.2.0`, tag again).
5. Wait for the matrix: Windows x64 (NSIS `.exe` and two `.msi`, below), macOS arm64 and x64
   (`.dmg`), Linux x64 (`.AppImage`, `.deb`, `.rpm`), the update packages with their `.sig`
   signatures, then `latest.json` (written once by the **Update manifest** job, below), and the
   experimental Android job (`.apk`, `.aab`).
6. Open *Releases*: there is a **draft** named "Pomodoro Paws v0.2.0" with generated notes (the
   **Draft release** job creates it once; the matrix jobs upload to it by id, so no duplicate
   drafts; a re-run reuses it).
   Download and try at least one installer, edit the notes, then press **Publish**.
   Running the workflow by hand (*Actions > Release > Run workflow*) also creates a draft,
   using the version in `package.json`.
7. **Only after Publish** do installed apps see the new version (below, "In-app updates").

One-time repository settings: *Settings > Actions > General > Workflow permissions*: "Read and
write permissions" (needed to create the draft), and *Settings > Pages > Source*: "GitHub
Actions" (for the website workflow).

## Windows installers

- **NSIS** (`Pomodoro Paws_0.2.0_x64-setup.exe`): a single installer in English and Italian. It
  opens with a language choice, preset to the system language (Italian on an Italian Windows,
  English on any other). It installs for the current user, without administrator rights
  (`installMode: currentUser`), and shows the MIT licence.
- **MSI**: one per language, `Pomodoro Paws_0.2.0_x64_it-IT.msi` and
  `Pomodoro Paws_0.2.0_x64_en-US.msi`; same app, only the language of the setup differs.
- In *Settings > Installed apps* (or *Programs and Features*) the app is listed as "Pomodoro
  Paws", publisher "Alain Martini", with its version and the repository link. Descriptions,
  copyright, category and licence come from `bundle` in `src-tauri/tauri.conf.json`.

## In-app updates

The desktop app checks
`https://github.com/inalto/pomodoro-paws/releases/latest/download/latest.json` at start and then
once a day (it can be turned off in *Impostazioni → Aggiornamenti*). The life of a version:

1. Besides the installers, the release workflow builds the **update packages**
   (`bundle.createUpdaterArtifacts`: the NSIS `.exe` and the `.msi` files on Windows,
   `.app.tar.gz` on macOS, the `.AppImage`, `.deb` and `.rpm` on Linux), each with its `.sig`
   signature. Signing uses the private key in the `TAURI_SIGNING_PRIVATE_KEY` secret (below).
   When all four desktop jobs have succeeded, the **Update manifest** job writes `latest.json`
   once, from the final list of files in the draft (`scripts/updater-json.mjs`): version, notes,
   date and, for each platform, the package address and signature. It fails, and writes nothing,
   if `windows-x86_64`, `darwin-aarch64`, `darwin-x86_64` or `linux-x86_64` is missing, if a
   package has no signature, or if a signature is not bound to the release version. (The four
   jobs do not write it themselves: rewriting the same file in turn, one could silently drop
   another's platform.) If a desktop job fails, there is no `latest.json`: do not publish.
2. Everything stays in the **draft**: `…/releases/latest/download/latest.json` always points at
   the latest *published* release, and a draft is not one. Until you press **Publish** no
   installed app sees the new version: that is the intended gate.
3. After **Publish**, every installed app with the check on finds it at its next start or within
   24 hours. The Timer page shows "È disponibile Pomodoro Paws 0.2.0" with **Novità** (notes),
   **Aggiorna ora** (update now), **Più tardi** (later) and **Salta questa versione** (skip this
   version); if the user turned notifications on, a notification arrives too (one per version).
4. **Aggiorna ora** downloads the package, verifies its signature with the public key built into
   the app (`plugins.updater.pubkey`), installs it and restarts the app. During a session it asks
   first and installs when the timer is idle. A package with a wrong signature is never installed.

Details that matter:

- **Notes ("Novità").** They are the workflow's `releaseBody`, taken from
  `release-notes/<version>.md` when it exists (one generic line otherwise). The app shows them as
  plain text: no Markdown, no HTML. GitHub's generated notes live on the release page only.
- **Windows.** In `latest.json` the generic `windows-x86_64` entry is the NSIS installer; MSI
  installs get the Italian MSI (`windows-x86_64-msi`: only the language of the small progress
  window differs). Installs run in `passive` mode, with a progress bar and no setup questions.
  The NSIS install is per user and asks nothing else; the MSI installs for the whole computer,
  so Windows asks for administrator approval (UAC) when an MSI install updates.
- **Stable versions only.** The app ignores pre-releases (`0.3.0-beta.1`) and never offers an
  older version. To try a pre-release, download it by hand. A version with a hyphen is also
  created as a GitHub **pre-release**, so even if it is published it never becomes the "latest"
  release that installed apps read.
- **A bad release that is already published** cannot be withdrawn from apps that installed it:
  publish a fixed newer version right away. Turning the bad release back into a draft stops those
  who have not taken it yet (`latest` goes back to the previous one, which is not newer than what
  they run: nothing is offered).

## Update signing key

A minisign key pair. The **public** key is in `src-tauri/tauri.conf.json`
(`plugins.updater.pubkey`) and inside every installed app; the **private** key signs the packages
and never goes into the repository. The current one has no password and lives on the
maintainer's computer as `~/.tauri/pomodoro-paws.key`.

**Secret.** In *Settings > Secrets and variables > Actions* create `TAURI_SIGNING_PRIVATE_KEY`
with the **content** of the `.key` file (one base64 line), and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
if the key has a password. Without `TAURI_SIGNING_PRIVATE_KEY` a tag build **stops at once** with a
clear error: unsigned update packages are never published. A manual run without the key builds
the installers but no update packages and no `latest.json`.

**Backup.** Keep the `.key` file (and its password, if any) outside the repository, in two places:
for example a password manager and an encrypted drive. **If the key is lost, installed apps can no
longer update themselves**: they only accept packages signed with that key. Users would have to
download a new installer by hand.

**Signing locally** (tests): `TAURI_SIGNING_PRIVATE_KEY` also accepts the path of the file.

```bash
TAURI_SIGNING_PRIVATE_KEY=~/.tauri/pomodoro-paws.key TAURI_SIGNING_PRIVATE_KEY_PASSWORD= npx tauri build
```

(`tauri build` does not read `TAURI_SIGNING_PRIVATE_KEY_PATH`: tried, the build ends with "A
public key has been found, but no private key". Only `tauri signer sign` reads it.) The app
requires the signature to carry the version (`requireSignedVersion`). The build writes it there;
to sign a package by hand, pass it yourself:
`npx tauri signer sign --app-version 0.2.0 <file>`. A signature without a version, or with
another version than the one in `latest.json`, is refused.

**Replacing the key (rotation).** What it breaks: every installed app knows only the public key it
was built with. A release signed with a new key is **refused** by every installed copy ("invalid
signature"), which then stays on its version until the user reinstalls by hand. To change keys
without losing anyone:

1. Generate the new pair, this time **with a password** (the command asks for it; a password
   cannot be added to the current key: a key with a password is a new key):

   ```bash
   npx tauri signer generate -w ~/.tauri/pomodoro-paws-2.key
   ```

2. Publish **one last release signed with the old key** that already carries the **new** public
   key in `plugins.updater.pubkey` (also update the test
   `updates_come_only_from_the_published_releases_and_must_be_signed_by_us` in
   `src-tauri/src/lib.rs`). In practice: change `pubkey` in the repository, but keep the old
   private key in the secrets for this release.
3. Once users have had time to update, put the new private key in `TAURI_SIGNING_PRIVATE_KEY` and
   its password in `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: releases from then on are signed with it.
   Anyone still on a version older than step 2 must reinstall by hand.

If the private key is **compromised** (someone can sign packages the apps accept), do steps 1–3
at once and tell users to reinstall from the releases page.

## Website (Pages)

On every push to `main` the **Pages** workflow publishes `site/` (the landing page) at the
root and the browser version of the app under `/app/`. While `site/` does not exist the app is
published at the root.

## Secrets

Add them in *Settings > Secrets and variables > Actions*. `TAURI_SIGNING_PRIVATE_KEY` is
**required** for tag builds (above). The others are optional: a missing one never fails the
build, that platform just gets an unsigned build.

| Secret | Used for | Where it comes from |
| --- | --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | signing the update packages (**required** on tags) | The content of the private key file (`~/.tauri/pomodoro-paws.key`), above |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | same | The key's password; leave it empty (or do not create it) for the current key, which has none |
| `WINDOWS_CERTIFICATE` | Windows signing | Your `.pfx` code-signing certificate, base64: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx"))` (PowerShell) |
| `WINDOWS_CERTIFICATE_PASSWORD` | Windows signing | Password chosen when exporting the `.pfx` |
| `APPLE_CERTIFICATE` | macOS signing | "Developer ID Application" certificate exported from Keychain Access as `.p12`, then `openssl base64 -A -in cert.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | macOS signing | Password set during the `.p12` export |
| `APPLE_SIGNING_IDENTITY` | macOS signing | The certificate name, e.g. `Developer ID Application: Your Name (TEAMID)` (`security find-identity -v -p codesigning`) |
| `APPLE_ID` | notarisation | Your Apple ID email |
| `APPLE_PASSWORD` | notarisation | An **app-specific password** from account.apple.com > Sign-In and Security |
| `APPLE_TEAM_ID` | notarisation | 10-character Team ID, developer.apple.com > Membership |
| `ANDROID_KEYSTORE_BASE64` | Android signing | The upload keystore, base64 (see below) |
| `ANDROID_KEYSTORE_PASSWORD` | Android signing | Keystore password |
| `ANDROID_KEY_ALIAS` | Android signing | Key alias (`upload` in the commands below) |
| `ANDROID_KEY_PASSWORD` | Android signing | Optional; defaults to the keystore password |

macOS signing needs the paid Apple Developer Program ($99/year); notarisation too. Windows
certificates are sold by certificate authorities; since 2024 even EV certificates do not give
instant SmartScreen reputation. Alternative for Windows: Azure Artifact Signing (formerly
Trusted Signing), set up as in <https://v2.tauri.app/distribute/sign/windows/> with a
`bundle.windows.signCommand`; the workflow does not wire it yet.

## What unsigned builds look like

- **Windows:** SmartScreen shows "Windows protected your PC". Click *More info*, then *Run
  anyway*. With Smart App Control on (Windows 11), an unsigned installer may be blocked
  outright. The MSI shows "Unknown publisher".
- **macOS without certificate:** the workflow signs ad hoc (otherwise Apple Silicon says the
  app is "damaged"). On first launch Gatekeeper refuses: open *System Settings > Privacy &
  Security* and press *Open Anyway* (or right-click the app > *Open*). Signed but not notarised
  builds behave the same.
- **Linux:** no warning. Make the AppImage executable (`chmod +x`).
- **Android:** the unsigned build is a *debug* APK, labelled "DEBUG-unsigned-for-testing-only"
  in the file name. The phone asks to allow installs from unknown sources. It cannot go to
  Google Play.

## Android keystore

```bash
keytool -genkey -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
base64 -w0 upload-keystore.jks     # macOS: base64 -i upload-keystore.jks
```

Paste the base64 into `ANDROID_KEYSTORE_BASE64`, the passwords and `upload` into the other
secrets. **Back up the `.jks` and its passwords** outside the repository: losing it means no more
updates for the same app (Play App Signing can reset an *upload* key, but only through Google).
The job signs after the build with `zipalign` + `apksigner` (APK) and `jarsigner` (AAB) instead
of editing `build.gradle.kts`, which the generated project would overwrite.

The Android project (`src-tauri/gen/android`) is committed, with its hand-made changes
(permissions for the on-time notification, system bar insets, icons: see [mobile.md](mobile.md)),
so the job does **not** run `tauri android init`: it installs the SDK platform, build-tools and
NDK at the versions of the build verified locally, makes `gradlew` executable (Git on Windows may
not record the bit) and runs `tauri android build`. With the keystore it builds a release APK and
AAB and signs them; without it, a debug APK. The same kind of build (debug APK) was built and run
in an emulator on Windows; the job itself has never run on GitHub, hence `continue-on-error`: it
cannot block a release. Android apps do not check for updates (the store does that).

## iOS (manual, not in CI)

iOS needs a paid Apple Developer account, so CI does not build it. On a Mac with Xcode:

1. `npx tauri ios init` (once), then copy the ready-made icons:
   `cp src-tauri/icons/ios/AppIcon-*.png src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/`
   (same file names; they come from the logo in `design/`, see the *Regenerating* section of
   [`design/README.md`](../design/README.md)). Do not run `npx tauri icon` without `-o`: it
   overwrites the custom Windows and Android icons.
2. In `src-tauri/tauri.conf.json` set `bundle.iOS.developmentTeam` (or the `APPLE_DEVELOPMENT_TEAM`
   environment variable) to your Team ID.
3. `npx tauri ios build` produces an `.ipa` (with `--export-method app-store-connect` for the
   store).
4. Upload to App Store Connect with Transporter, or `xcrun altool --upload-app --type ios -f
   path/to/app.ipa --apiKey KEY_ID --apiIssuer ISSUER_ID`.
5. In App Store Connect open *TestFlight*, add internal testers, and answer the export
   compliance question (the app uses no encryption beyond the system's: "exempt").

Details and the unproven iOS notification time-zone fix: [mobile.md](mobile.md).

## First run

Most likely to need a fix, in this order: the Android job (SDK/NDK versions, `tauri android
build --apk --aab` together, output file names); Linux AppImage bundling; the Windows
certificate import and the `--config` arguments; the macOS keychain steps done by tauri-action;
the **Draft release** job (`generate_release_notes` on a draft created through the API); the **Update manifest** job (the names of the
files tauri-action uploads, which `scripts/updater-json.mjs` must recognise: it stops with the
list of what it could not match); Pages on the first deploy (enable the source in settings first).

Try it first with a pre-release. The tag must match the version in the files (the workflow checks
it), and the MSI accepts only a numeric pre-release (`0.2.0-1`, not `0.2.0-test`):

```bash
git switch -c release-test
npm run release:version -- 0.2.0-1
git commit -am "chore: release test 0.2.0-1"
git tag v0.2.0-1
git push origin release-test v0.2.0-1
```

Afterwards delete the draft, the tag and the branch. A version with a hyphen is a
pre-release both for the app, which never offers it, and on GitHub, where it never becomes the
"latest" release; **do not publish it** anyway. Or use the manual run (*Actions > Release > Run
workflow*), which does not check a tag and makes a draft for the version in `package.json`.

To try an update without GitHub (local server, debug build): see
[src-tauri/README.md](../src-tauri/README.md#aggiornamenti-solo-desktop) (Italian).
