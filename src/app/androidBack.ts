import { Capacitor } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'
import { decideBack } from './backNavigation'

/**
 * The hardware back button of Android, wired to the answers of {@link decideBack}.
 *
 * Capacitor's own `App` plugin registers an `OnBackPressedCallback`, which *consumes* every back
 * press: without a listener the button would do nothing at the root of the app instead of putting
 * it in the background. Registering one gives the app the decision, and `minimizeApp()` restores
 * the Android behaviour when there is nothing to go back to.
 *
 * Two rules keep it safe:
 *
 * - it does nothing on the web (`Capacitor.isNativePlatform()`), so `npm run dev` is untouched;
 * - the plugin is imported on demand and the listener is added once, and the returned function
 *   removes it - no duplicated listener can ever stack up when a screen is reopened.
 */
export interface BackButtonHost {
  /** The "leave the match?" question is on screen. */
  isQuestionOpen (): boolean
  /** A game is on screen (opening or already running). */
  isGameOpen (): boolean
  /** Closes the question answering "no". */
  dismissQuestion (): void
  /** Walks the same path as the floating back button: asks, then returns to the catalog. */
  leaveGame (): void
}

/** The plugin module, loaded once for the whole app run. */
let appModule: Promise<typeof import('@capacitor/app')> | null = null

function loadAppPlugin (): Promise<typeof import('@capacitor/app')> {
  appModule ??= import('@capacitor/app')

  return appModule
}

/**
 * Subscribes the app to the hardware back button and returns the unsubscribe.
 *
 * A press is answered with `dismiss-question`, `leave-game` or `minimize`, in that order of
 * precedence, so the app is never closed from inside a match and a question is never left behind.
 */
export function installBackButton (host: BackButtonHost): () => void {
  if (!Capacitor.isNativePlatform()) {
    return () => {}
  }

  let listener: PluginListenerHandle | null = null
  let disposed = false

  const press = async (): Promise<void> => {
    const action = decideBack({
      questionOpen: host.isQuestionOpen(),
      gameOpen: host.isGameOpen()
    })

    if (action === 'dismiss-question') {
      host.dismissQuestion()
      return
    }

    if (action === 'leave-game') {
      host.leaveGame()
      return
    }

    // Root of the app: the task goes to the background, which is what Android does on its own and
    // what leaves the saved progress - and the player's place in the app - intact.
    const { App } = await loadAppPlugin()

    await App.minimizeApp()
  }

  void (async () => {
    const { App } = await loadAppPlugin()

    if (disposed) {
      return
    }

    const added = await App.addListener('backButton', () => {
      void press()
    })

    if (disposed) {
      // Unsubscribed while the listener was being added: nothing of it may survive.
      await added.remove()
      return
    }

    listener = added
  })().catch((error: unknown) => {
    console.error('[ScrewPuzzle] botão Voltar do Android indisponível', error)
  })

  return () => {
    disposed = true
    void listener?.remove()
    listener = null
  }
}
