/**
 * Where the app is, read from the hash of the URL.
 *
 * `#/` is the menu and `#/<game-id>` is a game. Using the hash means the catalog is linkable, the
 * browser's back button and the phone's swipe-back gesture both return to it, and moving between
 * menu and game needs no page reload. Only the hash is read: the query string still belongs to the
 * games (`?stage=`, `?seed=`, `?debug=`), and it is kept as it is.
 */
export type Route = { name: 'menu' } | { name: 'game'; gameId: string }

/** Hash of the menu. */
export const MENU_HASH = '#/'

/** Hash that opens `gameId`. */
export function gameHash (gameId: string): string {
  return `#/${encodeURIComponent(gameId)}`
}

/**
 * Reads a route out of a hash.
 *
 * Anything that is not a single well-formed segment is the menu: a truncated link, a hash with
 * extra path or no hash at all lead to the catalog, never to a broken screen.
 */
export function parseRoute (hash: string): Route {
  const segments = hash
    .replace(/^#+/, '')
    .split('/')
    .filter((segment) => segment !== '')

  if (segments.length !== 1) {
    return { name: 'menu' }
  }

  return { name: 'game', gameId: decodeSegment(segments[0]) }
}

/** `%20` back to a space; a malformed escape is kept as typed instead of throwing. */
function decodeSegment (segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** The route the page is on right now. */
export function currentHash (): string {
  return typeof window === 'undefined' ? '' : window.location.hash
}

/** Navigates to `hash`; a hash the page is already on is left alone (no extra history entry). */
export function navigateTo (hash: string): void {
  if (typeof window === 'undefined' || window.location.hash === hash) {
    return
  }

  window.location.hash = hash
}

/**
 * Calls `listener` on every change of the hash and returns the unsubscribe.
 *
 * The shell owns exactly one subscription for the whole app run, which is what keeps listeners
 * from piling up between visits.
 */
export function onRouteChange (listener: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }

  window.addEventListener('hashchange', listener)

  return () => window.removeEventListener('hashchange', listener)
}
