# Mini Window Foreground Options Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two settings decide whether the mini window stays on top and whether it follows the user on every desktop and over full-screen apps (macOS), both on by default.

**Architecture:** The two booleans live in the prefs (`prefs.mini`), are edited in a new section of the settings page and are sent to the host with `mini_show`. The host applies them to the existing mini window every time it is shown; on macOS it also sets the native collection behaviour and makes the app Accessory while the mini is on screen.

**Tech Stack:** Vue 3 + TypeScript (vitest), Tauri 2 host in Rust (`src-tauri/src/windows.rs`), `objc2` / `objc2-app-kit` on macOS only.

**Spec:** `docs/superpowers/specs/2026-12-12-mini-window-foreground-design.md`

## Global Constraints

- Both options default to `true`; with the defaults nothing changes for existing users except that on macOS the mini now also covers full-screen apps.
- UI copy is Italian, in `src/i18n/it/settings.ts`; code, comments, tests and commits are English.
- No new dependency except `objc2` and `objc2-app-kit`, macOS only, at the versions already in `Cargo.lock` (check with `cargo tree -i objc2`).
- The browser Picture-in-Picture mini view is untouched.
- The app must never be left Accessory without the mini on screen.
- Commits end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. Prefs saved by an older version, or damaged (`mini: null`, `mini: { alwaysOnTop: 'no' }`): both options read as `true`. Test in Task 1.
2. `mini_show` called with no `options` (a page cached from the previous version): behaves as both `true`. Test in Task 3.
3. The mini is closed in any way (expand button, Cmd+W / close request): the Dock icon is back. Test in Task 3 (source-order test on `swap_back_to_main`).
4. A second launch while the mini is shown with "always on top" off: `reveal` must not turn it back on. Test in Task 3.
5. Linux: the second switch is shown with the short label and no Dock hint; Windows: it is not shown. Test in Task 2.

---

### Task 1: Prefs and the call to the host

**Files:**
- Modify: `src/types.ts`, `src/prefs.ts`, `src/mini.ts`
- Test: `src/prefs.test.ts`, `src/__tests__/mini.test.ts`

**Interfaces:**
- Produces:
  - `interface MiniPrefs { alwaysOnTop: boolean; allDesktops: boolean }` in `src/types.ts`; `Prefs.mini: MiniPrefs`.
  - `defaultMiniPrefs(): MiniPrefs` in `src/prefs.ts` → `{ alwaysOnTop: true, allDesktops: true }`.
  - `miniWindowSupport(): { alwaysOnTop: boolean; allDesktops: boolean; dock: boolean }` in `src/mini.ts`.
  - `openMini()` invokes `mini_show` with `{ options: { alwaysOnTop, allDesktops } }`.

- [ ] **Step 1: Failing tests in `src/prefs.test.ts`** (new `describe('mini window options')`):

```ts
expect(defaultPrefs().mini).toEqual({ alwaysOnTop: true, allDesktops: true });
expect(normalizePrefs({ theme: 'dark' }).mini).toEqual({ alwaysOnTop: true, allDesktops: true });
expect(normalizePrefs({ mini: { alwaysOnTop: false, allDesktops: false } }).mini)
  .toEqual({ alwaysOnTop: false, allDesktops: false });
expect(normalizePrefs({ mini: { alwaysOnTop: false } }).mini).toEqual({ alwaysOnTop: false, allDesktops: true });
for (const raw of [null, [], 'x', { alwaysOnTop: 'no', allDesktops: 0 }]) {
  expect(normalizePrefs({ mini: raw }).mini).toEqual({ alwaysOnTop: true, allDesktops: true });
}
```

- [ ] **Step 2: Failing tests in `src/__tests__/mini.test.ts`**, following the mocks already in that file:
  - with `app.prefs.mini = { alwaysOnTop: false, allDesktops: true }`, `openMini()` in the Tauri build calls `invoke('mini_show', { options: { alwaysOnTop: false, allDesktops: true } })`;
  - with `app.prefs.mini` undefined it sends both `true`;
  - `miniWindowSupport()` (Tauri build, user agent stubbed): Windows NT → `{ alwaysOnTop: true, allDesktops: false, dock: false }`; Macintosh with `maxTouchPoints` 0 → all `true`; `X11; Linux x86_64` → `{ alwaysOnTop: true, allDesktops: true, dock: false }`; browser build → all `false`.

- [ ] **Step 3: Run `npx vitest run src/prefs.test.ts src/__tests__/mini.test.ts`** — the new tests fail.

- [ ] **Step 4: Implement.** `MiniPrefs` and `Prefs.mini` in `types.ts`; in `prefs.ts` `defaultMiniPrefs()`, `mini: defaultMiniPrefs()` in `defaultPrefs()`, and in `normalize()` `p.mini = miniPrefs(stored.mini)` where each field is the stored value only when it is a boolean, otherwise `true`. In `mini.ts`: `miniWindowSupport()` (desktop app = `IS_TAURI && !isMobileDevice()`; `allDesktops` = desktop app on macOS or Linux, `dock` = desktop app on macOS; detect with `/Macintosh/` and `/Linux/` on `navigator.userAgent`), and `openMini()` reads `app.prefs.mini ?? defaultMiniPrefs()` from `@/stores/app`.

- [ ] **Step 5: Run the two test files and `npm run typecheck`** — all pass.

- [ ] **Step 6: Commit** `feat: mini window options in the prefs, sent to the host when it opens`.

### Task 2: The settings section

**Files:**
- Modify: `src/i18n/it/settings.ts`, `src/pages/SettingsPage.vue`
- Test: `src/pages/__tests__/SettingsPage.test.ts`

**Interfaces:**
- Consumes: `MiniPrefs`, `defaultMiniPrefs()`, `miniWindowSupport()` from Task 1; the page's existing `savePref` and `isChecked`.

- [ ] **Step 1: Copy** — add to `settings` in `src/i18n/it/settings.ts`:

```ts
mini: {
  title: 'Mini finestra',
  onTop: 'Sempre in primo piano',
  onTopHint: 'La mini finestra resta sopra le altre finestre.',
  allDesktops: 'Su tutte le scrivanie',
  /** macOS, where it also covers apps in full screen. */
  allDesktopsMac: 'Su tutte le scrivanie e sopra le app a schermo intero',
  allDesktopsMacHint: 'Mentre la mini finestra è aperta, l’icona dell’app non compare nel Dock.',
},
```

- [ ] **Step 2: Failing tests in `SettingsPage.test.ts`** (mock `miniWindowSupport` from `@/mini`, as the file mocks other modules):
  - support all `false` → no `[data-testid="mini-section"]`;
  - support `{ alwaysOnTop: true, allDesktops: false, dock: false }` → section shown, `switch-mini-on-top` checked, no `switch-mini-all-desktops`;
  - support all `true` → the second row shows `allDesktopsMac` and `allDesktopsMacHint`; with `dock: false` it shows `allDesktops` and no hint;
  - unchecking `switch-mini-on-top` saves `{ mini: { alwaysOnTop: false, allDesktops: true } }`; unchecking `switch-mini-all-desktops` saves `{ mini: { alwaysOnTop: true, allDesktops: false } }`.

- [ ] **Step 3: Run `npx vitest run src/pages/__tests__/SettingsPage.test.ts`** — the new tests fail.

- [ ] **Step 4: Implement** a `<section class="card section" aria-labelledby="set-mini" data-testid="mini-section">` right after the appearance section, shown when `support.alwaysOnTop`, with two `SettingRow`s holding `input type="checkbox" role="switch"` exactly like `switch-shortcuts` (`data-testid` `switch-mini-on-top` and `switch-mini-all-desktops`, `aria-labelledby` / `aria-describedby` from the slot).

- [ ] **Step 5: Run `npx vitest run` and `npm run typecheck`** — all pass.

- [ ] **Step 6: Commit** `feat: settings section for the mini window (always on top, all desktops)`.

### Task 3: The host applies the options

**Files:**
- Modify: `src-tauri/src/windows.rs`, `src-tauri/Cargo.toml`
- Test: the `tests` module of `src-tauri/src/windows.rs`

**Interfaces:**
- Consumes: the `options` argument sent by Task 1.
- Produces: `pub fn mini_show(app: AppHandle, options: Option<MiniOptions>) -> Result<(), String>`;

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MiniOptions { pub always_on_top: bool, pub all_desktops: bool }
// Default: both true.
```

- [ ] **Step 1: Failing tests** in `mod tests`:

```rust
#[test]
fn the_mini_options_default_to_on_top_on_every_desktop() {
    let on = MiniOptions { always_on_top: true, all_desktops: true };
    assert_eq!(MiniOptions::default(), on);
    assert_eq!(serde_json::from_str::<MiniOptions>("{}").unwrap(), on);
    assert_eq!(
        serde_json::from_str::<MiniOptions>(r#"{"alwaysOnTop":false}"#).unwrap(),
        MiniOptions { always_on_top: false, all_desktops: true }
    );
}

#[test]
fn on_every_desktop_the_mini_also_joins_full_screen_spaces() {
    // NSWindowCollectionBehavior: canJoinAllSpaces 1<<0, stationary 1<<4, fullScreenAuxiliary 1<<8.
    assert_eq!(collection_behaviour(true), (1 << 0) | (1 << 4) | (1 << 8));
    assert_eq!(collection_behaviour(false), 0);
}
```

  Plus two source-order tests with the existing `function_body` helper: in `fn swap_back_to_main(` the text `set_dock_presence(app, true)` comes before `main.show()?`; in `pub fn reveal(` there is no `set_always_on_top(true)` and there is `set_always_on_top(options.always_on_top)`.

- [ ] **Step 2: Run `cargo test -p pomodoro-paws windows`** — fails to compile (missing items).

- [ ] **Step 3: Implement** in `windows.rs`:
  - `MiniOptions` (top level, `#[cfg(any(desktop, test))]`) and `fn collection_behaviour(all_desktops: bool) -> usize` (pure, `#[cfg(any(target_os = "macos", test))]`).
  - `MiniState` gains `options: Mutex<MiniOptions>`; `show_mini(app, options)` stores them, then after `mini.show()?`: `mini.set_always_on_top(options.always_on_top)?`, `let _ = mini.set_visible_on_all_workspaces(options.all_desktops)`, `apply_native(&mini, options)`, focus, hide main, and last `set_dock_presence(app, !options.all_desktops)`.
  - `reveal` reads the stored options instead of forcing `true`.
  - `swap_back_to_main` calls `set_dock_presence(app, true)` first.
  - `fn set_dock_presence(app: &AppHandle, present: bool)`: macOS → `app.set_activation_policy(Regular | Accessory)` (best effort, log on error); elsewhere a no-op.
  - `fn apply_native(mini: &WebviewWindow, options: MiniOptions)`: macOS → on the main thread (`mini.run_on_main_thread`), take `mini.ns_window()` as an `objc2_app_kit::NSWindow` and `setCollectionBehavior` to `collection_behaviour(options.all_desktops)` (after Tauri's own call, so ours wins); elsewhere a no-op. The window level is left to `set_always_on_top`.
  - `Cargo.toml`: `[target.'cfg(target_os = "macos")'.dependencies]` with `objc2` and `objc2-app-kit` (feature `NSWindow`), versions from `cargo tree -i objc2`.
  - Update the module doc comment (the rules list) with one line on the options and the Dock.

- [ ] **Step 4: Run `cargo test -p pomodoro-paws` and `cargo clippy -p pomodoro-paws -- -D warnings`** on Windows — pass.

- [ ] **Step 5: Build on the Mac** (the macOS-only block does not compile on Windows): copy the branch to the Mac build host and run `cargo test -p pomodoro-paws` and `npm run tauri build -- --debug` there — both succeed.

- [ ] **Step 6: Commit** `feat(mini): always on top and all desktops follow the settings; over full-screen apps on macOS`.

### Task 4: Whole-app checks and release note

**Files:**
- Modify: `release-notes/` (the next version's file, if one exists; otherwise leave it), `README.md` only if it describes the mini window's behaviour.

- [ ] **Step 1: Run `npm test`, `npm run typecheck`, `npm run test:rust`, `npm run test:e2e`** — all pass.
- [ ] **Step 2: Hand the Mac build to Alain** with the manual check list: mini over a full-screen app; switching desktop; Dock icon gone while the mini is open and back after; both switches off = normal window; second launch from Finder while the mini is open.
- [ ] **Step 3: Commit** any doc change.
