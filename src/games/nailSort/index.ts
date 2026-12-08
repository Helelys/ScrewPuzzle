import Phaser from 'phaser'
import { createGameConfig } from '../../app/phaser'
import { MAIN_SCENE_KEY, MainScene } from '../../scenes/MainScene'
import type { GameHandle } from '../types'

/** Dev-only handle kept on `window.game`, the same one the project had before the catalog. */
interface DevWindow {
  game?: Phaser.Game
}

/**
 * Starts Nail Sort: the very game the project already had.
 *
 * There is no second gameplay here. This module is the *adapter* between the catalog and the
 * existing scene: it boots Phaser with `MainScene`, answers "is a match in progress?" for the
 * shell (the board rules stay where they are, the scene only exposes a boolean) and knows how to
 * shut everything down. Campaign progress is untouched - it lives in `game/campaign`, saved on
 * every phase, so leaving to the menu and coming back resumes exactly where the player was.
 */
export function launchNailSort (host: HTMLElement): GameHandle {
  const game = new Phaser.Game(createGameConfig({ scenes: [MainScene], parent: host }))

  if (import.meta.env.DEV) {
    ;(window as unknown as DevWindow).game = game
  }

  return {
    isMatchInProgress (): boolean {
      const manager: Phaser.Scenes.SceneManager | undefined = game.scene

      // Phaser boots on the next DOM-ready tick: until then there is no scene to ask, and no
      // match to lose either.
      if (manager === undefined || !manager.isActive(MAIN_SCENE_KEY)) {
        return false
      }

      return manager.getScene<MainScene>(MAIN_SCENE_KEY)?.isMatchInProgress === true
    },

    destroy (): void {
      if (import.meta.env.DEV) {
        delete (window as unknown as DevWindow).game
      }

      // `true` removes the canvas from the host and closes every scene, tween, timer and DOM
      // listener Phaser attached, so the next visit starts from a clean instance.
      game.destroy(true)
    }
  }
}
