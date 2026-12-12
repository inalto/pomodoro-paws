# Mini window: foreground and all desktops, configurable (design)

Date: 2026-12-12. Status: approved by Alain in conversation.

## Intent

The mini window (the small always-on-top square with the character and the time) must stay
visible on macOS when the user switches desktop (Space) and over apps in full screen, and the
user must be able to turn this, and "always on top", off from the settings.

## Today

- `tauri.conf.json` declares the mini with `alwaysOnTop: true` and `visibleOnAllWorkspaces: true`;
  `windows.rs` re-applies always-on-top every time the mini is shown. Nothing is configurable.
- On macOS those flags give a floating window that joins all Spaces, but it does not appear over
  another app's full-screen Space: that needs the `fullScreenAuxiliary` collection behaviour, and
  (to be confirmed on a Mac) an app whose activation policy is Accessory.
- With "Displays have separate Spaces" (the default) a window lives on one display only.

## Goals

- Settings → new section "Mini finestra" (desktop app only), two switches, both on by default:
  1. "Sempre in primo piano": Windows, macOS, Linux. Off = the mini behaves as a normal window.
  2. "Su tutte le scrivanie e sopra le app a schermo intero": shown on macOS and Linux
     (on Linux it only means all workspaces).
- The choices live in the prefs next to the opacities (`appearance`), normalized like them, and
  are passed to the host when the mini is opened. The main window is hidden while the mini is
  shown, so nothing has to be applied live.
- macOS with switch 2 on: collection behaviour `canJoinAllSpaces | fullScreenAuxiliary`
  (+ `stationary`), a window level above normal windows, and the app becomes Accessory (no Dock
  icon, not in Cmd+Tab) while the mini is shown. Regular again when the mini is hidden.

## Non-goals

- One mini on several displays at once (would be a second window).
- Windows virtual desktops (Tauri has no support).
- Changing the browser Picture-in-Picture mini view.

## Anti-goals

- The app ending up with no Dock icon and no window (Accessory must always be undone when the
  mini goes away, including on errors and on a second launch).
- Existing users seeing any change with the defaults, other than the mini now also covering
  full-screen apps on macOS.

## Approaches

1. **Chosen: native flags on the existing window + Accessory policy while the mini is shown.**
   No new dependency; small macOS-only block in `windows.rs`. Cost: the Dock icon disappears
   while the mini is open.
2. NSPanel via `tauri-nspanel`: keeps the Dock icon, but adds a macOS-only dependency and more
   native code. Fallback if 1 does not work over full-screen apps.
3. Only expose the two existing Tauri flags as settings: does not fix full screen on macOS.

## Left to the builder

- Exact prefs field names, the command signature, how macOS calls are made (objc2 via the
  window's `ns_window`, on the main thread).
- Tests: Rust unit tests for the pure parts, Vue tests for the settings and the prefs
  normalization. Behaviour over full-screen apps is checked by hand on a Mac.
