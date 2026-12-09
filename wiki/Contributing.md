**English** · [Italiano](Contribuire)

# Contributing

Thank you for wanting to help. This page says where things go and what is checked. You can write
issues and pull requests in Italian or in English.

## Reporting a problem or suggesting something

Open an issue at <https://github.com/inalto/pomodoro-paws/issues>. There are two forms,
**Bug report** and **Feature request**; blank issues are turned off. For a bug it helps to say what
you did, what you expected and what happened, where you use the app (Windows, macOS, Linux,
Android, iOS or the browser), and the version, which is on the **Info** page. Please do not paste
personal data: the app stores everything on your device, and there is nothing to share.

A request has to fit the project's rules: the app has no accounts, no tracking and no network use
while running, except the desktop app's update check (one request to GitHub, no user data, can be
turned off), and proposals should respect that.

## Changing the code

The repository is <https://github.com/inalto/pomodoro-paws>. To build and test it, see
[Install and build](Install-and-Build).

How it is organised:

| Folder | What is in it |
| --- | --- |
| `crates/pk-core` | The rules, in plain Rust with no I/O: timer, history, statistics, import and export. |
| `crates/pk-wasm` | The same core compiled to WebAssembly for the browser. |
| `src-tauri` | The native app: SQLite, windows, notifications, files. |
| `src` | The interface: Vue 3, TypeScript, Vite. |
| `src/characters` | The character engine and validator, and the bundled characters. |
| `e2e` | Playwright tests. |

All the rules of the app live once, in `pk-core`, behind a single entry point. The native app runs
it on SQLite and the browser runs the same code as WebAssembly on `localStorage`; the interface
talks to both through one `Backend` interface. So a rule change goes in `pk-core`, not in the
interface.

### What a pull request is checked against

The template asks you to confirm:

- `cargo test --workspace` and `cargo clippy --workspace --all-targets -- -D warnings` pass;
- `npm run build`, `npx vitest run` and `npx playwright test` pass;
- new or changed text in the interface is Italian and lives in `src/i18n`;
- keyboard use, visible focus, contrast and reduced motion were checked for interface changes;
- there are no new network requests at runtime (the update check of the desktop app is the only
  one) and no assets from a CDN.

The **CI** workflow runs on pushes to `main` and on pull requests: `cargo fmt --all -- --check`,
Clippy and the Rust tests on one job, and the web build, the unit tests and the end-to-end tests on
another. Run `cargo fmt --all` before you push.

Commit messages in the history follow the `type(scope): summary` form, with types such as `feat`,
`fix`, `docs`, `style`, `test`, `ci` and `chore`, in English.

## Characters

New characters do not go in the app's repository: they go in the community repository,
<https://github.com/inalto/pomodoro-paws-characters>. Its contributing page (in English and
Italian) explains it in full. In short:

- one character per pull request, in a folder `characters/<id>/` with exactly two files,
  `character.svg` and `manifest.json`;
- it must be your own original work, copying nobody, friendly for work and school, and published
  under **CC BY 4.0** with your name as `"author"`;
- the repository's own checker passes, and the generated files are included in the pull request;
- it is still charming at 220 px and readable at 64 px;
- a person reviews it before it is published.

To only suggest a character for someone else to draw, open a character request in that repository.
To learn how to draw one, read [Creating characters](Creating-Characters).

## Improving this wiki

The wiki is Markdown, kept in the `wiki/` folder of the repository and copied to the GitHub wiki by
hand; its `README.md` explains how. Pages exist in English and Italian, and the two should say the
same thing. Please check anything you write against the app or the code.

## Licence

The code is MIT. Characters in the community repository are CC BY 4.0, with the author named in
the manifest.
