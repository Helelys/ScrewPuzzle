import type { CapacitorConfig } from '@capacitor/cli'

/**
 * Configuration of the Android app that wraps this web app.
 *
 * The web side is untouched: Capacitor only copies `dist/` (the production build of Vite) into
 * the APK and serves it from its own local server, so the app opens offline and the same code
 * runs in the browser. See "Android (APK)" in the README for the build commands.
 */
const config: CapacitorConfig = {
  /** Identity of the app, not of a game: Nail Sort stays one of the titles of the catalog. */
  appId: 'com.screwpuzzle.game',
  appName: 'Screw Puzzle',
  /** Folder `vite build` writes (`base: './'` in `vite.config.ts`). */
  webDir: 'dist',
  android: {
    /**
     * Background of the WebView itself, in the dark of the project (`--bg` in `style.css`). Without
     * it the WebView is white and the moment between the splash screen and the menu flashes.
     */
    backgroundColor: '#0b0e18'
  },
  plugins: {
    /**
     * System bars, handled by Capacitor's own `SystemBars` (part of `@capacitor/android`).
     *
     * - `style: 'DARK'` gives light icons on the dark bars of the app.
     * - `insetsHandling: 'css'` hands the safe-area insets to the page, which already places
     *   everything with `env(safe-area-inset-*)` (see `#app` and `.game-exit` in `style.css`).
     *   On a WebView too old for that the same plugin pads the content natively instead, so no
     *   button ever lands under the status bar or the gesture bar.
     * - `initialViewportFitValueHint: 'cover'` mirrors the `<meta name="viewport">` of
     *   `index.html`, which avoids a layout shift on the first frame.
     */
    SystemBars: {
      style: 'DARK',
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover'
    }
  }
}

export default config
