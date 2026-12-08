import { describe, expect, it } from 'vitest'
import { MENU_HASH, gameHash, parseRoute } from './router'

describe('the route of the app', () => {
  it('opens the menu when the URL asks for nothing', () => {
    expect(parseRoute('')).toEqual({ name: 'menu' })
    expect(parseRoute('#')).toEqual({ name: 'menu' })
    expect(parseRoute(MENU_HASH)).toEqual({ name: 'menu' })
    expect(parseRoute('#//')).toEqual({ name: 'menu' })
  })

  it('opens a game from its id', () => {
    expect(parseRoute('#/nail-sort')).toEqual({ name: 'game', gameId: 'nail-sort' })
    expect(parseRoute('#nail-sort')).toEqual({ name: 'game', gameId: 'nail-sort' })
  })

  it('reads back exactly the hash the catalog writes', () => {
    for (const id of ['nail-sort', 'outro-jogo', 'jogo-3']) {
      expect(parseRoute(gameHash(id))).toEqual({ name: 'game', gameId: id })
    }
  })

  it('falls back to the menu for a hash it cannot read', () => {
    // Extra path segments are not a game: the shell never sees a half-read route.
    expect(parseRoute('#/nail-sort/fase-2')).toEqual({ name: 'menu' })
    expect(parseRoute('#/jogos/nail-sort')).toEqual({ name: 'menu' })
  })

  it('decodes an escaped id and keeps a malformed one as typed', () => {
    expect(parseRoute('#/jogo%20dois')).toEqual({ name: 'game', gameId: 'jogo dois' })
    expect(parseRoute('#/100%')).toEqual({ name: 'game', gameId: '100%' })
  })
})
