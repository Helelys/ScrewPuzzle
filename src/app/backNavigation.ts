/**
 * What the back button of Android does, decided without touching the platform.
 *
 * The web app already answers the browser's back through the route (`app/router`): going back to
 * the menu in the middle of a match asks before throwing it away, and the answer is what decides
 * whether the screen changes. Android's hardware button arrives through another door
 * (`app/androidBack`), so the three possible answers are decided here - in a pure function, which
 * is what makes them provable without a device attached.
 */
export type BackAction =
  /** The "leave the match?" question is on screen: back answers "no" and closes it. */
  | 'dismiss-question'
  /** A game is on screen: back returns to the catalog, through the same confirmation. */
  | 'leave-game'
  /** Nothing but the catalog: back sends the app to the background, as Android does at the root. */
  | 'minimize'

/** What is on screen when the button is pressed. */
export interface BackContext {
  /** The question of `app/dialog` is open. */
  questionOpen: boolean
  /** A game is open - booting or running. */
  gameOpen: boolean
}

/**
 * The answer of the app to a back press.
 *
 * The question comes first: while it is open nothing else may happen, or a second press would
 * stack a second dialog on top of the first. A game comes next: the match is never abandoned by a
 * slip of the finger, the player is asked. At the root of the app a back press belongs to Android
 * (it puts the task in the background), so the app gets out of the way.
 */
export function decideBack (context: BackContext): BackAction {
  if (context.questionOpen) {
    return 'dismiss-question'
  }

  if (context.gameOpen) {
    return 'leave-game'
  }

  return 'minimize'
}
