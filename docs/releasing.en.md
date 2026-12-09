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
   (pk-core, pk-wasm and the app inherit it), the three workspace entries in `Cargo.lock`, and
   `src-tauri/tauri.conf.json` if it has a `"version"` key (today it has none, so Tauri uses the
   Cargo version). `npm run release:version -- --print` shows what each file contains,
   `--check 0.2.0` fails when something differs (the release workflow uses it).
3. Commit and tag:

   ```bash
   git commit -am "chore: release 0.2.0"
   git tag v0.2.0
   git push origin main v0.2.0
   ```

4. The **Release** workflow starts on the tag. It first checks that tag and versions agree and
   fails with a clear message if not (fix, delete the tag with
   `git tag -d v0.2.0 && git push origin :refs/tags/v0.2.0`, tag again).
5. Wait for the matrix: Windows x64 (NSIS `.exe` and `.msi`), macOS arm64 and x64 (`.dmg`),
   Linux x64 (`.AppImage`, `.deb`, `.rpm`) and the experimental Android job (`.apk`, `.aab`).
6. Open *Releases*: there is a **draft** named "Pomodoro Paws v0.2.0" with generated notes.
   Download and try at least one installer, edit the notes, then press **Publish**.
   Running the workflow by hand (*Actions > Release > Run workflow*) also creates a draft,
   using the version in `package.json`.

One-time repository settings: *Settings > Actions > General > Workflow permissions*: "Read and
write permissions" (needed to create the draft), and *Settings > Pages > Source*: "GitHub
Actions" (for the website workflow).

## Website (Pages)

On every push to `main` the **Pages** workflow publishes `site/` (the landing page) at the
root and the browser version of the app under `/app/`. While `site/` does not exist the app is
published at the root.

## Secrets

All optional. A missing secret never fails the build: that platform just gets an unsigned
build. Add them in *Settings > Secrets and variables > Actions*.

| Secret | Used for | Where it comes from |
| --- | --- | --- |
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

The Android project (`src-tauri/gen/android`) is not committed, so the job runs
`tauri android init` each time, copies the icons from `src-tauri/icons/android` and adds the
`USE_EXACT_ALARM` permission described in [mobile.md](mobile.md). Tauri's documentation
recommends committing the generated folder; once the build works on a runner, do that and remove
the init and patch steps. The job is `continue-on-error`: it cannot block a release.

## iOS (manual, not in CI)

iOS needs a paid Apple Developer account, so CI does not build it. On a Mac with Xcode:

1. `npx tauri ios init` (once), then `npx tauri icon src-tauri/app-icon.svg --ios-color "#fbf3e6"`.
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
certificate import and `--config` argument; the macOS keychain steps done by tauri-action; the
`generateReleaseNotes` + draft combination; Pages on the first deploy (enable the source in
settings first). Try it first with a throwaway tag such as `v0.0.1-test` on a branch, and delete
the draft afterwards.
