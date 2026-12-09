## What and why

<!-- Cosa cambia e perché. / What changes and why. -->

## How to check

- [ ] `cargo test --workspace` and `cargo clippy --workspace --all-targets -- -D warnings`
- [ ] `npm run build`, `npx vitest run`, `npx playwright test`
- [ ] New or changed UI text is Italian and lives in `src/i18n`
- [ ] Keyboard, visible focus, contrast and reduced motion checked for UI changes
- [ ] No new network requests at runtime (the desktop update check is the only one), no CDN assets
