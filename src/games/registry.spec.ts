import { describe, expect, it } from 'vitest'
import { GAMES, findGame, isPlayable, playableGames } from './registry'
import type { GameDefinition, GameHandle } from './types'

/** A game that never boots: enough to exercise the catalog, no DOM and no Phaser involved. */
function fakeGame (overrides: Partial<GameDefinition> = {}): GameDefinition {
  return {
    id: 'fake-game',
    name: 'Fake Game',
    description: 'Um jogo que existe só para o teste.',
    status: 'available',
    accent: '#4ade80',
    // The art is never built here: the catalog is the one that calls `preview`.
    preview: () => document.createElement('div'),
    launch: async (): Promise<GameHandle> => ({ isMatchInProgress: () => false, destroy: () => {} }),
    ...overrides
  }
}

describe('the game catalog', () => {
  it('starts with Nail Sort as the only playable game', () => {
    expect(playableGames().map((game) => game.id)).toEqual(['nail-sort'])
    expect(findGame('nail-sort')?.name).toBe('Nail Sort')
  })

  it('describes Nail Sort well enough to build its card', () => {
    const game = findGame('nail-sort')

    expect(game).not.toBeNull()
    expect(game?.status).toBe('available')
    expect(game?.description).toContain('cor')
    expect(typeof game?.preview).toBe('function')
    expect(typeof game?.launch).toBe('function')
  })

  it('gives every game a unique id, and an id that is also a clean route', () => {
    const ids = GAMES.map((game) => game.id)

    expect(new Set(ids).size).toBe(ids.length)

    for (const id of ids) {
      expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    }
  })

  it('never returns a game for an id it does not know', () => {
    expect(findGame('')).toBeNull()
    expect(findGame('nail')).toBeNull()
    expect(findGame('Nail Sort')).toBeNull()
    expect(findGame('#/nail-sort')).toBeNull()
  })

  it('ships no card without the fields a card shows', () => {
    for (const game of GAMES) {
      expect(game.name.trim()).not.toBe('')
      expect(game.description.trim().length).toBeGreaterThan(20)
      expect(game.accent).toMatch(/^#[0-9a-f]{6}$/i)
    }
  })

  it('leaves an unreleased game out of the playable list', () => {
    const games = [
      fakeGame({ id: 'chega-depois', status: 'coming-soon' }),
      fakeGame({ id: 'ja-saiu', status: 'available' })
    ]

    expect(isPlayable(games[0])).toBe(false)
    expect(playableGames(games).map((game) => game.id)).toEqual(['ja-saiu'])
  })
})
