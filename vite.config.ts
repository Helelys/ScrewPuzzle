import { defineConfig } from 'vite'

/**
 * Build of the web app - the very files the Android app runs.
 *
 * - `base: './'` makes every asset path in `index.html` relative, so the same `dist/` works both
 *   behind a static host and inside the Android WebView, which serves the app from
 *   `https://localhost/` (Capacitor's local server) - no `localhost` reference is baked in.
 * - `build.target: 'es2020'` keeps the bundle readable by the WebView of older phones. Nothing
 *   here polyfills APIs: the game still needs a WebView modern enough for Phaser, but it no
 *   longer needs one that speaks the newest syntax.
 */
export default defineConfig({
  base: './',
  build: {
    target: 'es2020'
  }
})
