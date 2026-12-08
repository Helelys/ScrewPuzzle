import { GAMES, findGame } from '../games/registry'
import type { GameDefinition, GameHandle } from '../games/types'
import { installBackButton } from './androidBack'
import { askConfirmation, dismissQuestion } from './dialog'
import { renderMenu } from './menu'
import { MENU_HASH, currentHash, gameHash, navigateTo, onRouteChange, parseRoute } from './router'

/**
 * The shell of Screw Puzzle: one page, two screens.
 *
 * The menu (the catalog) and the area where a game runs are siblings of the same document. The
 * hash of the URL is the only state - `#/` is the menu, `#/nail-sort` is a game - so the browser's
 * back button, a shared link and the catalog itself all work the same way, and none of them
 * reloads the page.
 *
 * The shell knows no game. It reads `games/registry`, draws the catalog from it, and calls
 * `launch`/`destroy` on whatever the definition hands back. Leaving a game destroys the instance
 * (scenes, tweens, timers, DOM listeners and the canvas), so a second visit starts clean, and
 * asking before throwing a match away is the only rule it adds of its own.
 */
export interface App {
  destroy (): void
}

/** Element of `index.html` that holds the menu. */
const MENU_HOST_ID = 'app'

/** The one question the shell asks. */
const LEAVE_QUESTION = {
  title: 'Sair da partida?',
  message: 'A fase em andamento será abandonada. O progresso já salvo continua guardado no navegador.',
  confirmLabel: 'Sair para o menu',
  cancelLabel: 'Continuar jogando'
} as const

/** Icon of the back button that floats over a running game. */
const EXIT_ICON = `
<svg viewBox="0 0 24 24" aria-hidden="true">
  <path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
</svg>
`

/** A game that is open right now. */
interface Session {
  game: GameDefinition
  handle: GameHandle
}

/**
 * Boots the app: creates the two screens, wires the router and shows the menu.
 *
 * Called once by `main.ts`; `destroy` undoes everything it added, which is what the Vite HMR
 * hook uses so edits do not stack up instances (and listeners) on top of each other.
 */
export function startApp (): App {
  const menuHost = resolveMenuHost()

  const gameHost = document.createElement('div')
  gameHost.className = 'game-host'
  gameHost.hidden = true
  document.body.append(gameHost)

  const exitButton = createExitButton()
  document.body.append(exitButton)

  let session: Session | null = null
  /** Bumped on every launch and every close, so a boot that ends too late is thrown away. */
  let launchToken = 0
  /** `true` for the route change the player already confirmed: the guard must not ask twice. */
  let leaving = false
  /** `true` while the question of leaving is on screen: two presses never stack two dialogs. */
  let asking = false

  /** Catalog on screen, no game running. */
  function showMenu (): void {
    closeGame()
    exitButton.hidden = true
    menuHost.hidden = false
    renderMenu(menuHost, GAMES)
  }

  /** One game on screen, booting. */
  function openGame (game: GameDefinition): void {
    closeGame()
    menuHost.hidden = true
    gameHost.hidden = false
    exitButton.hidden = false
    void launch(game)
  }

  async function launch (game: GameDefinition): Promise<void> {
    const token = launchToken
    let handle: GameHandle

    try {
      handle = await game.launch(gameHost)
    } catch (error) {
      // A game that cannot boot must not leave the player looking at an empty screen.
      console.error(`[ScrewPuzzle] não foi possível abrir ${game.name}`, error)
      redirectToMenu()
      return
    }

    if (token !== launchToken) {
      // The player left while the game was booting: nothing of it should survive.
      handle.destroy()
      return
    }

    session = { game, handle }
  }

  /** Ends the running game, if any: scenes, timers, listeners and canvas. */
  function closeGame (): void {
    launchToken += 1
    session?.handle.destroy()
    session = null
    gameHost.replaceChildren()
    gameHost.hidden = true
  }

  /** Corrects the URL back to the menu; `replaceState` does not fire another hashchange. */
  function redirectToMenu (): void {
    history.replaceState(null, '', MENU_HASH)
    showMenu()
  }

  /** Paints the screen the current URL asks for. */
  function applyRoute (): void {
    const route = parseRoute(currentHash())

    if (route.name === 'menu') {
      showMenu()
      return
    }

    const game = findGame(route.gameId)

    if (game === null || game.status !== 'available') {
      // An id the catalog does not know, or a game that is not released: the menu is the answer.
      redirectToMenu()
      return
    }

    openGame(game)
  }

  /**
   * Route change handler - the only `hashchange` listener of the app.
   *
   * Going back to the menu in the middle of a match (browser back, phone swipe-back) is undone and
   * turned into a question: confirming repeats the navigation with `leaving` set, cancelling puts
   * the player back on the board they were playing.
   */
  function handleRouteChange (): void {
    const route = parseRoute(currentHash())
    const open = session

    if (route.name === 'menu' && !leaving && open !== null && open.handle.isMatchInProgress()) {
      history.replaceState(null, '', gameHash(open.game.id))
      void requestLeave()
      return
    }

    leaving = false
    applyRoute()
  }

  /** Back button of the game: asks when there is a match on the board, then returns to the menu. */
  async function requestLeave (): Promise<void> {
    if (asking) {
      // The question is already on screen; a second press (the back button, a double tap) must not
      // put another one on top of it.
      return
    }

    const open = session

    if (open !== null && open.handle.isMatchInProgress()) {
      asking = true
      const confirmed = await askConfirmation(LEAVE_QUESTION)
      asking = false

      if (!confirmed) {
        return
      }
    }

    leaving = true

    if (currentHash() === MENU_HASH) {
      leaving = false
      showMenu()
      return
    }

    navigateTo(MENU_HASH)
  }

  exitButton.addEventListener('click', () => {
    void requestLeave()
  })

  const unsubscribe = onRouteChange(handleRouteChange)

  /**
   * Hardware back button of the app (a no-op in the browser).
   *
   * It follows the same rules as the discreet button over the canvas: a question on screen is
   * closed, a game returns to the catalog, and at the root of the app the press is handed back to
   * Android, which puts the app in the background - the saved progress is never touched.
   */
  const removeBackButton = installBackButton({
    isQuestionOpen: () => asking,
    isGameOpen: () => session !== null,
    dismissQuestion,
    leaveGame: () => {
      void requestLeave()
    }
  })

  // First paint: whatever the URL asks for - the menu, when it asks for nothing.
  applyRoute()

  return {
    destroy (): void {
      unsubscribe()
      removeBackButton()
      closeGame()
      exitButton.remove()
      menuHost.replaceChildren()
    }
  }
}

/** The menu host declared by `index.html`, created on the fly if the page changed. */
function resolveMenuHost (): HTMLElement {
  const existing = document.getElementById(MENU_HOST_ID)

  if (existing !== null) {
    return existing
  }

  const host = document.createElement('div')
  host.id = MENU_HOST_ID
  document.body.append(host)

  return host
}

/** Discreet "back to the catalog" button, floating over the canvas of a running game. */
function createExitButton (): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'game-exit'
  button.hidden = true
  button.title = 'Voltar para o menu'
  button.setAttribute('aria-label', 'Voltar para o menu')
  button.innerHTML = EXIT_ICON

  return button
}
