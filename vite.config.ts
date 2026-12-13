/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
import { APP_NAME } from './src/config.ts';

// Tauri expects a fixed port and ignores src-tauri when watching.
const host = process.env.TAURI_DEV_HOST;

// The browser build ships the same policy the desktop app gets from src-tauri/tauri.conf.json
// (there it is a response header, so this tag is left out of builds made by the Tauri CLI).
// Nothing is loaded from anywhere but the app itself: even a URL that slipped through the
// character sanitizer would never be requested. `blob:` workers are the store's heartbeat,
// `wasm-unsafe-eval` is the Rust core, inline styles are what Vue and the characters write.
// Build only: the dev server needs inline scripts and a websocket for hot reload.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  plugins: [
    vue(),
    // The product name lives in src/config.ts: index.html only carries a placeholder.
    { name: 'pk-app-name', transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', APP_NAME) },
    {
      name: 'pk-csp',
      apply: 'build',
      transformIndexHtml: (html) =>
        process.env.TAURI_ENV_PLATFORM
          ? html
          : {
              html,
              tags: [{
                tag: 'meta',
                attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
                injectTo: 'head-prepend',
              }],
            },
    },
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  base: './',
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/target/**'] },
  },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    outDir: 'dist',
    // The recorded meows (src/audio/meows.ts) stay separate files, fetched when needed: never
    // inlined into the bundle as data URLs, whatever their size.
    assetsInlineLimit: (file) => (file.endsWith('.mp3') ? false : undefined),
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    globals: false,
  },
});
