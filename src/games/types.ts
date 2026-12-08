/**
 * What the catalog needs to know about a game - and what a game has to hand back.
 *
 * The shell never imports a scene, a rule or a constant of a game just to show its card: it reads
 * the fields below and calls {@link GameDefinition.launch}. Adding a game therefore means
 * writing its own folder and one entry in `games/registry` - nothing else in the app changes.
 */

/** Whether a game can be played from the catalog yet. */
export type GameStatus = 'available' | 'coming-soon'

/** Handle on a running game: how the shell asks before leaving, and how it shuts it down. */
export interface GameHandle {
  /**
   * `true` while a match is in progress, that is, while leaving would throw a game away.
   *
   * The shell reads it before leaving the screen; a game that has nothing to lose answers
   * `false` and the player goes back to the catalog without a question.
   */
  isMatchInProgress (): boolean
  /** Stops every scene, timer and listener of the game and frees the canvas. */
  destroy (): void
}

/** One card of the catalog, plus the way to start it. */
export interface GameDefinition {
  /** Unique id, also the route of the game (`#/nail-sort`). Lowercase words and dashes. */
  id: string
  /** Name shown on the card and used by a bug report. */
  name: string
  /** One line for the player: what the game asks of them. */
  description: string
  status: GameStatus
  /** Accent colour of the card, as a CSS colour. */
  accent: string
  /** Builds the preview art of the card. Only draws - the catalog places the element. */
  preview (): HTMLElement
  /**
   * Boots the game inside `host` and resolves once it can be played.
   *
   * It is asynchronous so each game can be its own chunk: Phaser and the scenes of a game are
   * only downloaded when the player actually opens it.
   */
  launch (host: HTMLElement): Promise<GameHandle>
}
