import { describe, expect, it } from 'vitest'
import { decideBack } from './backNavigation'

describe('the back button of Android', () => {
  it('answers "no" while the question of leaving is on screen', () => {
    // The question wins over the game: a second press closes it instead of opening another.
    expect(decideBack({ questionOpen: true, gameOpen: true })).toBe('dismiss-question')
    expect(decideBack({ questionOpen: true, gameOpen: false })).toBe('dismiss-question')
  })

  it('returns to the catalog when a game is open', () => {
    expect(decideBack({ questionOpen: false, gameOpen: true })).toBe('leave-game')
  })

  it('lets Android put the app in the background at the root', () => {
    expect(decideBack({ questionOpen: false, gameOpen: false })).toBe('minimize')
  })

  it('never leaves the app from inside a game', () => {
    // Whatever else is true, a game on screen is never answered with "minimize": leaving the app
    // from there would look like a crash to the player, with the match still on the board.
    for (const questionOpen of [true, false]) {
      expect(decideBack({ questionOpen, gameOpen: true })).not.toBe('minimize')
    }
  })
})
