import Phaser from 'phaser'
import { COLORS, SCREW, SCREW_COLORS } from '../game/constants'
import type { ScrewColorId } from '../game/types'

/** Emitted by a screw when it is tapped while it is reachable. */
export const SCREW_SELECTED = 'screw-selected'

/**
 * A removable screw.
 *
 * It is a single `Graphics` object on purpose: the whole head (rim, shine and slot) is drawn
 * with primitives, so the level needs no external image at all, and the object can be tweened
 * from the board into a storage slot without re-parenting anything.
 */
export class Screw extends Phaser.GameObjects.Graphics {
  /** Colour used by the combination rule. */
  readonly color: ScrewColorId

  private blocked = false

  /** `true` once the screw left the board; from then on it is only an animated sprite. */
  private detached = false

  constructor (scene: Phaser.Scene, x: number, y: number, color: ScrewColorId) {
    super(scene, { x, y })

    this.color = color

    scene.add.existing(this)

    this.draw()
    this.setInteractive(
      new Phaser.Geom.Circle(0, 0, SCREW.radius + SCREW.hitPadding),
      Phaser.Geom.Circle.Contains
    )

    this.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, this.handlePointerDown, this)
  }

  /** `true` while a plate above it, or a screw in front of it, keeps it out of reach. */
  get isBlocked (): boolean {
    return this.blocked
  }

  /**
   * Updates the reachability state of the screw.
   *
   * A blocked screw is not just painted with the muted palette: its hit area is switched off as
   * well, so a tap on the spot it occupies is handed to whatever is drawn there instead of
   * removing a screw the player cannot even see. That is the whole difference between "looks
   * unavailable" and "is unavailable".
   */
  setBlocked (blocked: boolean): void {
    if (this.blocked === blocked || this.detached) {
      return
    }

    this.blocked = blocked

    if (this.input) {
      this.input.enabled = !blocked
    }

    this.draw()
  }

  /**
   * Animates the screw from the board into a storage slot.
   *
   * `scale` is the size the screw should have when it arrives, so the tray and the boxes can
   * keep their stored screws small enough to fit their slots. From here on the screw is out of
   * the game: it can no longer be tapped and the accessibility refresh ignores it.
   */
  flyTo (x: number, y: number, scale: number, onArrived: () => void): void {
    this.detach()
    this.scene.tweens.killTweensOf(this)

    this.scene.tweens.add({
      targets: this,
      x,
      y,
      scale,
      duration: 220,
      ease: 'Cubic.easeIn',
      onComplete: () => onArrived()
    })
  }

  /** Shrinks and destroys the screw (used when a box is complete, or a plate is cleared). */
  pop (onRemoved?: () => void): void {
    this.detach()
    // The screw may still be on its way into the box: the pop takes over from where it is.
    this.scene.tweens.killTweensOf(this)

    this.scene.tweens.add({
      targets: this,
      scale: 0,
      alpha: 0,
      duration: 220,
      ease: 'Back.easeIn',
      onComplete: () => {
        this.destroy()
        onRemoved?.()
      }
    })
  }

  /** Leaves the board for good: no more taps, no more accessibility refreshes. */
  private detach (): void {
    this.detached = true
    this.disableInteractive()
  }

  private handlePointerDown (): void {
    if (this.detached) {
      return
    }

    if (this.blocked) {
      this.playRejectedFeedback()
      return
    }

    this.emit(SCREW_SELECTED, this)
  }

  /** Small shake that tells "this one is under a plate" without changing the game state. */
  private playRejectedFeedback (): void {
    this.scene.tweens.add({
      targets: this,
      x: this.x + 7,
      duration: 45,
      yoyo: true,
      repeat: 1
    })
  }

  private draw (): void {
    const style = SCREW_COLORS[this.color]
    const radius = SCREW.radius
    const head = this.blocked ? COLORS.screwBlockedHead : style.fill
    const rim = this.blocked ? COLORS.screwBlockedEdge : style.edge

    this.clear()

    // Metal rim.
    this.fillStyle(rim, 1)
    this.fillCircle(0, 0, radius + SCREW.rimWidth)

    // Head.
    this.fillStyle(head, 1)
    this.fillCircle(0, 0, radius)

    // Soft shine on the top left.
    this.fillStyle(0xffffff, this.blocked ? 0.05 : 0.2)
    this.fillCircle(-radius * 0.28, -radius * 0.3, radius * 0.34)

    // Flat head slot, drawn diagonally.
    this.lineStyle(SCREW.slotWidth, 0x0b1020, this.blocked ? 0.3 : 0.55)
    this.lineBetween(-radius * 0.5, -radius * 0.5, radius * 0.5, radius * 0.5)

    this.lineStyle(2, 0x05070d, 0.35)
    this.strokeCircle(0, 0, radius + SCREW.rimWidth)
  }
}
