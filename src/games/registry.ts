import { nailSortPreview } from './nailSort/preview'
import type { GameDefinition } from './types'

/**
 * The catalog of Screw Puzzle, in the order the cards appear.
 *
 * This array is the *only* place a game is announced: the menu is written against
 * {@link GameDefinition} and never against a concrete game, so adding one means writing its folder
 * and appending one entry here - no menu change, no navigation change.
 *
 * Nail Sort is the first (and, for now, only) game. Its `launch` imports the game module on
 * demand: Phaser and the scene are downloaded when the player opens the card, not on first load.
 */
export const GAMES: readonly GameDefinition[] = [
  {
    id: 'nail-sort',
    name: 'Nail Sort',
    description:
      'Organize os pregos por cor, encontre as peças acessíveis e complete as caixas antes que a bandeja fique cheia.',
    status: 'available',
    accent: '#f5b942',
    preview: nailSortPreview,
    launch: async (host) => {
      const { launchNailSort } = await import('./nailSort')

      return launchNailSort(host)
    }
  }
]

/** Whether the catalog can open the game right now. */
export function isPlayable (game: GameDefinition): boolean {
  return game.status === 'available'
}

/** The game registered under `id`, or `null` when the catalog does not know it. */
export function findGame (id: string): GameDefinition | null {
  return GAMES.find((game) => game.id === id) ?? null
}

/** The games a player can actually open, in catalog order. */
export function playableGames (games: readonly GameDefinition[] = GAMES): readonly GameDefinition[] {
  return games.filter(isPlayable)
}
