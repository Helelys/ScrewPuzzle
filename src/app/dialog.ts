/**
 * A small yes/no modal for the one question the shell has to ask: "leave the match?".
 *
 * It is built with plain DOM (no dependency) and resolves with the player's answer, so the caller
 * reads as a sequence: ask, and go on only when the answer was yes.
 */

export interface DialogOptions {
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
}

/** How to answer "no" to the question on screen; `null` when there is no question open. */
let dismissOpenQuestion: (() => void) | null = null

/**
 * Answers "no" to the question on screen and closes it; `false` when nothing was open.
 *
 * This is what the back button of Android uses: while a question is on screen, back cancels it
 * instead of reaching the screen behind it (see `app/backNavigation`).
 */
export function dismissQuestion (): boolean {
  if (dismissOpenQuestion === null) {
    return false
  }

  dismissOpenQuestion()

  return true
}

/**
 * Opens the dialog and resolves `true` when the player confirms.
 *
 * Escape, a click outside the panel and the cancel button all answer "no", and the element that
 * had the focus gets it back when the panel closes - which matters when the dialog was opened by
 * the back button of the game.
 */
export function askConfirmation (options: DialogOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement
    const backdrop = document.createElement('div')
    backdrop.className = 'dialog-backdrop'

    const dialog = document.createElement('div')
    dialog.className = 'dialog'
    dialog.setAttribute('role', 'alertdialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('aria-labelledby', 'dialog-title')
    dialog.setAttribute('aria-describedby', 'dialog-message')

    const title = document.createElement('h2')
    title.className = 'dialog-title'
    title.id = 'dialog-title'
    title.textContent = options.title

    const message = document.createElement('p')
    message.className = 'dialog-message'
    message.id = 'dialog-message'
    message.textContent = options.message

    const actions = document.createElement('div')
    actions.className = 'dialog-actions'

    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'dialog-button dialog-button--ghost'
    cancel.textContent = options.cancelLabel

    const confirm = document.createElement('button')
    confirm.type = 'button'
    confirm.className = 'dialog-button dialog-button--danger'
    confirm.textContent = options.confirmLabel

    actions.append(cancel, confirm)
    dialog.append(title, message, actions)
    backdrop.append(dialog)

    let closed = false

    const close = (answer: boolean): void => {
      if (closed) {
        return
      }

      closed = true
      dismissOpenQuestion = null
      document.removeEventListener('keydown', handleKey)
      backdrop.remove()

      if (previousFocus instanceof HTMLElement) {
        previousFocus.focus()
      }

      resolve(answer)
    }

    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(false)
      }
    }

    cancel.addEventListener('click', () => close(false))
    confirm.addEventListener('click', () => close(true))
    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop) {
        close(false)
      }
    })
    document.addEventListener('keydown', handleKey)

    // From here on the question is on screen: the back button of Android answers it with "no".
    dismissOpenQuestion = () => close(false)

    document.body.append(backdrop)
    cancel.focus()
  })
}
