# Pomodoro Kitty Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A cat-themed Pomodoro timer in Rust (Tauri 2) for Windows, Linux, macOS, Android, iOS and the browser, with SQLite history, GitHub-style heatmap, stats, daily goal, per-pomodoro task, customizable characters and an always-on-top mini window.

**Architecture:** All domain logic lives once in the pure-Rust crate `pk-core` behind a single JSON entry point (`Engine::handle`). The Tauri host runs it over SQLite; the browser runs the same crate compiled to WebAssembly over localStorage. The Vue 3 UI only talks to a `Backend` interface with those two implementations.

**Tech Stack:** Rust 1.100, Tauri 2, rusqlite (bundled), wasm-bindgen via wasm-pack, Vue 3 + vue-router + Vite + TypeScript, Web Audio, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-09-pomodoro-kitty-design.md` (requirements source: `prompt.md`).

## Global Constraints

- Product name appears in exactly two places: `src/config.ts` (`APP_NAME`) and `src-tauri/tauri.conf.json` (`productName`, window titles). Everything else imports it.
- Defaults: focus 25 min, short break 5 min, long break 15 min, long break after 4 focus sessions.
- Presets: Classico 25/5/15, Deep Work 50/10/30, Studio leggero 15/3/10.
- Timer drift ≤ 1 s after tab change / return: remaining time is always `ends_at_ms - now`.
- Reset asks for confirmation when a session is running or paused.
- Settings persist and apply immediately.
- UI copy is Italian and lives in `src/i18n/it.ts`. Empty state: "Il gatto è pronto. Premi Start quando lo sei anche tu."
- Palette: cream, peach pink, sage, soft orange, warm gray; green accent for focus, blue/lilac for breaks. Rounded sans font, tabular numerals for the timer.
- Accessibility: keyboard reachable, complete aria-labels, AA contrast, `prefers-reduced-motion` respected, visible focus. Lighthouse performance and accessibility ≥ 90.
- Privacy: no network requests at runtime, no tracking, history deletable in one click.
- All assets original; credits in About. No text, logo or asset copied from other apps.
- `tz_offset_min` is minutes **east** of UTC (`-new Date().getTimezoneOffset()`); local day = `(utc_ms + offset*60000)` floored to days.
- The contract files written in Task 0 (`crates/pk-core/src/model.rs`, `crates/pk-core/src/api.rs`, `src/types.ts`, `src/backend/backend.ts`, `src/stores/app.ts` signatures, `src/styles/tokens.css`) are shared. Do not change a shared type on one side without the other; record any change in the task report.
- Every task ends with a commit.

## Review Focus

1. Machine sleeps or app is closed past `ends_at_ms`, then resumes hours later → the phase completes exactly once, the recorded session has `actual_ms == planned_ms` and `ended_at_ms == ends_at_ms`, never the wake-up time. (Task 1 test `tick_long_after_end_completes_once`)
2. Import of malformed JSON, a foreign file, or a newer `version` → `ImportReport.errors` non-empty and **nothing** written. (Task 1 test `import_rejects_bad_files_atomically`)
3. A session that crosses local midnight, and users in non-UTC zones → the session counts on the local day it **started**; streak does not break. (Task 1 tests `day_key_uses_local_offset`, `streak_survives_midnight_session`)
4. Settings changed while a session is running → the running session keeps its duration; an idle timer picks up the new duration at once; out-of-range values are clamped (1–180 min, 1–12 cycles). (Task 1 test `settings_change_applies_only_when_idle`)
5. Task text that is very long, empty, or contains HTML → trimmed, capped at 120 chars, rendered as text. (Task 1 test `task_is_trimmed_and_capped`; Task 6 component test renders `<b>` literally)

---

### Task 0: Scaffold and contracts (done by the orchestrator before fan-out)

**Files:** root `Cargo.toml` workspace, `crates/pk-core` (contract types + `todo!()` engine), `crates/pk-wasm`, `src-tauri`, `package.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `src/config.ts`, `src/types.ts`, `src/backend/backend.ts`, `src/stores/app.ts`, `src/styles/tokens.css`, `src/i18n/it.ts`, `src/router.ts`, `src/main.ts`, `src/App.vue`.

- [ ] `cargo check -p pk-core` passes; `npm install` succeeds; `npx vue-tsc --noEmit` passes on the stubs; commit.

### Task 1: pk-core — timer, store, stats, transfer, engine

**Files:** `crates/pk-core/src/{timer,store,stats,transfer,engine,time}.rs`, tests inline (`#[cfg(test)]`) and `crates/pk-core/tests/engine_flow.rs`.

**Interfaces:**
- Consumes: `model.rs`, `api.rs` as scaffolded.
- Produces: `Engine::new(store: S, seed_device_id: &str) -> Result<Engine<S>>`, `Engine::handle(&mut self, req: Request, ctx: &Ctx) -> Outcome`, `Engine::handle_json(&mut self, json: &str, ctx_now_ms: i64, new_id: &str) -> String`, `Engine::next_wake_ms(&self) -> Option<i64>`, `Engine::store(&self) -> &S`, `MemoryStore` (`Default + Serialize + Deserialize`), `trait Store`.

- [ ] Tests first for each module, then implementation. Required tests, by name: the five from Review Focus, plus `full_cycle_four_focus_then_long_break`, `pause_resume_preserves_remaining`, `skip_break_returns_to_focus`, `skip_focus_records_incomplete_session`, `reset_restores_full_duration`, `auto_start_breaks_runs_next_phase`, `state_survives_engine_restart`, `heatmap_has_53_weeks_aligned_to_monday`, `streak_counts_consecutive_days`, `by_task_totals_for_day`, `merge_newer_wins_and_tombstone_deletes`, `merge_detects_duplicate_by_start_and_phase`, `export_import_roundtrip_is_noop`, `preview_import_writes_nothing`, `clear_history_removes_sessions_and_goals`.
- [ ] `cargo test -p pk-core` green; `cargo clippy -p pk-core -- -D warnings` clean; commit.

### Task 2: pk-wasm — browser binding

**Files:** `crates/pk-wasm/src/lib.rs`, `package.json` script `build:wasm` (wasm-pack, target `web`, out `src/wasm-pkg`).

**Interfaces:**
- Produces JS class `PkEngine`: `new(saved_state_json: string | undefined, seed_device_id: string)`, `call(envelope_json: string, now_ms: number, new_id: string): string` (returns `Outcome` JSON), `save(): string` (MemoryStore JSON), `next_wake_ms(): number | undefined`.

- [ ] `npm run build:wasm` produces `src/wasm-pkg/pk_wasm.js`; a Vitest (node) test loads it, runs Start → Tick past end, and sees `phase_completed`; commit.

### Task 3: src-tauri — SQLite store and desktop/mobile host

**Files:** `src-tauri/src/{lib,main,sqlite_store,host,windows}.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/*.json`, `src-tauri/Cargo.toml`.

**Interfaces:**
- Consumes: `pk_core::{Engine, Store, Ctx, Request, Outcome}`.
- Produces Tauri commands: `pk_call(envelope: serde_json::Value) -> serde_json::Value` (the `Outcome`; events are also emitted to every window as `pk://event`), `mini_show()`, `mini_hide()` (shows main), `export_to_file(path, include_settings)`, `import_read_file(path) -> String`. Window labels `main` and `mini`. Mini: 180×180, no decorations, transparent, always on top, skip taskbar, URL `index.html#/mini`, position remembered in kv `mini_pos`.
- Background wake: after every call, (re)schedule a task at `engine.next_wake_ms()` that sends `Tick`; on `phase_completed`, if `settings.notifications`, show a system notification.

- [ ] `SqliteStore` passes the same store contract test-suite as `MemoryStore` (shared generic test fn exported from pk-core behind feature `test-util`), on a temp file; `cargo test -p pomodoro-kitty` green; `cargo check` for the app green; commit.

### Task 4: Front-end backend layer and app store

**Files:** `src/backend/{index,tauri,wasm}.ts`, `src/stores/app.ts`, `src/composables/{useCountdown,useDocumentTitle,useTheme,useNotifications}.ts`, tests `src/**/__tests__`.

**Interfaces:** implements `Backend` from `src/backend/backend.ts` and the exported functions already declared in `src/stores/app.ts`. `useCountdown()` returns `remainingMs` recomputed from `ends_at_ms - Date.now()` on a 250 ms timer and on `visibilitychange`; when it reaches 0 it sends `tick`.

- [ ] Vitest: store against a fake `Backend`; countdown with fake timers shows no drift after a simulated 10-minute gap; title shows `mm:ss · Focus`; commit.

### Task 5: Characters — PKC format, engine, ten characters

**Files:** `docs/character-format.md`, `src/characters/engine.ts`, `src/characters/registry.ts`, `src/characters/<id>/{character.svg,manifest.json}` for cat, dog, bunny, fox, bear, penguin, cactus, sprout, sunflower, tomato; `src/components/CharacterView.vue`; `src/characters/__tests__/{validate,engine}.test.ts`.

**Interfaces:**
- Produces: `<CharacterView :config="CharacterConfig" :state="'idle'|'focus'|'break'|'done'" :size="number" :interactive="boolean" />`; `listCharacters(): CharacterManifest[]`; `defaultConfig(id): CharacterConfig`; `validateCharacter(svgText, manifest): string[]` (empty = valid).

- [ ] Validation test passes for all ten; engine test: pupils move toward pointer within `data-pk-eye-range`, palette and variants apply, state toggles `data-pk-state` elements, no animation when reduced motion; commit.

### Task 6: Design system, shell and Timer page

**Files:** `src/styles/{base,components}.css`, `src/App.vue`, `src/components/{AppNav,TimerDial,PhaseTabs,TimerControls,TaskInput,GoalPrompt,GoalProgress,ConfirmDialog,BackgroundLayer,ToastHost}.vue`, `src/pages/TimerPage.vue`, `src/backgrounds.ts`.

- [ ] Component tests: reset while running opens `ConfirmDialog` and resets only on confirm; goal prompt appears once per day when `askDailyGoal`; task text with HTML renders literally; Space toggles start/pause; commit.

### Task 7: Audio

**Files:** `src/audio/{engine,sounds,ambient}.ts`, `src/composables/useAudio.ts`.

**Interfaces:** `audio.play('bell'|'meow'|'tick')`, `audio.setAmbient({rain,cafe,lofi})`, `audio.setMaster(v)`, `audio.unlock()` (first user gesture), `audio.stopAll()`. Reacts to `prefs.sound` and to `phase_completed` / timer start events.

- [ ] Vitest with a stub `AudioContext`: gain values follow prefs; nothing is created before `unlock()`; commit.

### Task 8: History and Stats pages

**Files:** `src/pages/{HistoryPage,StatsPage}.vue`, `src/components/{Heatmap,DayDetail,TaskBreakdown,BarChart,StatTile}.vue`.

- [ ] Heatmap renders 53 columns × 7 rows with accessible labels per cell, keyboard navigation, click opens the day; day detail lists sessions with task editing and per-task totals; tests; commit.

### Task 9: Settings, Customize, About, export/import UI

**Files:** `src/pages/{SettingsPage,CustomizePage,AboutPage}.vue`, `src/components/{PresetPicker,VolumeSlider,ColorSwatches,VariantPicker,ImportDialog}.vue`, `src/transfer.ts`.

- [ ] Tests: changing a duration calls `saveSettings` at once; import shows the preview report before confirming; "Cancella storico" asks confirmation; commit.

### Task 10: Mini window

**Files:** `src/pages/MiniPage.vue`, `src/mini.ts` (open/close; Tauri command or Document Picture-in-Picture).

- [ ] Mini page shows character, time and progress ring only; click toggles pause; button returns to main; commit.

### Task 11: Integration, e2e, docs

**Files:** `e2e/*.spec.ts`, `playwright.config.ts`, `README.md`, `LICENSE`, `docs/mobile.md`.

- [ ] `npm run build` (wasm + vite) green; Playwright: core loop with shortened durations, drift check, reset confirmation, settings persistence across reload, export → clear → import restores; Lighthouse ≥ 90 on `dist`; `npm run tauri build -- --debug` runs on Windows and the mini window opens; README complete; commit.
