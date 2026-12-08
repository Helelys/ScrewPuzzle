import Phaser from 'phaser'
import { COLORS, GAME_HEIGHT, GAME_WIDTH } from '../game/constants'

/**
 * What a game has to hand in so Phaser can be booted for it.
 *
 * The canvas host is an element the shell owns and passes in (never an id), so a game cannot
 * grow a dependency on the markup of the page.
 */
export interface GameBootOptions {
  /** Scenes of the game, in start order: the first one is the one Phaser starts. */
  scenes: Phaser.Types.Scenes.SceneType | Phaser.Types.Scenes.SceneType[]
  /** Element that hosts the canvas. */
  parent: HTMLElement | string
  /** Design width; defaults to the resolution the Screw Puzzle games are drawn in. */
  width?: number
  height?: number
  backgroundColor?: number
}

/**
 * Builds the Phaser game configuration.
 *
 * - `Phaser.AUTO` lets Phaser pick WebGL and fall back to Canvas automatically.
 * - `Phaser.Scale.FIT` + `autoCenter` keep the 9:16 design area fully visible and centered,
 *   re-fitting it whenever the window is resized or the device is rotated.
 * - `physics.default: 'matter'` enables Matter.js and exposes it in every scene as
 *   `this.matter`.
 *
 * Only the platform settings live here. Which scenes a game has is the game's decision, which is
 * why they come in as an argument instead of being imported: this module must stay usable by any
 * game of the collection.
 */
export function createGameConfig (options: GameBootOptions): Phaser.Types.Core.GameConfig {
  return {
    type: Phaser.AUTO,
    parent: options.parent,
    width: options.width ?? GAME_WIDTH,
    height: options.height ?? GAME_HEIGHT,
    backgroundColor: options.backgroundColor ?? COLORS.background,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: options.width ?? GAME_WIDTH,
      height: options.height ?? GAME_HEIGHT
    },
    render: {
      antialias: true,
      roundPixels: false
    },
    physics: {
      default: 'matter',
      matter: {
        gravity: { x: 0, y: 1 },
        // Set this to `true` to overlay the Matter body wireframes on top of the scene.
        debug: false
      }
    },
    scene: options.scenes
  }
}
