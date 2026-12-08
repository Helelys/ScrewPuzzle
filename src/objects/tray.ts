import Phaser from 'phaser'
import { COLORS, GAME_WIDTH, LAYOUT, TRAY_CAPACITY, traySlotCenter } from '../game/constants'
import type { ScrewColorId, Vec2 } from '../game/types'

/** Display depth of the tray: above the board, in the same band as the box row. */
export const TRAY_DEPTH = 620

/** Scale of a screw stored in the tray: it has to fit inside one hole. */
export const TRAY_SCREW_SCALE = 0.68

const HOLE_STROKE = 3
const BAR_STROKE = 3

/**
 * The storage bar under the floor: six holes, side by side.
 *
 * It draws nothing but the bar and its holes - which hole holds a screw is a rule of
 * `systems/storage`, and this class only renders that state. Keeping the two apart is what
 * lets the scene animate a reservation the instant it happens, without the animation ever being
 * able to disagree with the model.
 */
export class StorageTray {
  private readonly scene: Phaser.Scene
  private readonly bar: Phaser.GameObjects.Graphics
  private readonly holes: Phaser.GameObjects.Graphics[] = []
  private contents: (ScrewColorId | null)[] = []

  constructor (scene: Phaser.Scene) {
    this.scene = scene

    this.bar = scene.add
      .graphics({ x: GAME_WIDTH / 2, y: LAYOUT.tray.centerY })
      .setDepth(TRAY_DEPTH)

    for (let slot = 0; slot < TRAY_CAPACITY; slot++) {
      const centre = traySlotCenter(slot)

      this.holes.push(
        scene.add.graphics({ x: centre.x, y: centre.y }).setDepth(TRAY_DEPTH + 1)
      )
    }

    this.paint(new Array<ScrewColorId | null>(TRAY_CAPACITY).fill(null))
  }

  /** Centre of one hole, in design pixels. */
  slotCenter (slot: number): Vec2 {
    return traySlotCenter(slot)
  }

  /** Repaints the bar and the six holes from the contents of the tray. */
  paint (tray: readonly (ScrewColorId | null)[]): void {
    const { width, height, corner } = LAYOUT.tray
    const used = tray.filter((slot) => slot !== null).length

    this.contents = [...tray]

    this.bar.clear()
    this.bar.fillStyle(COLORS.tray, 0.96)
    this.bar.fillRoundedRect(-width / 2, -height / 2, width, height, corner)
    this.bar.lineStyle(
      BAR_STROKE,
      used === TRAY_CAPACITY ? COLORS.trayFullEdge : COLORS.trayEdge
    )
    this.bar.strokeRoundedRect(-width / 2, -height / 2, width, height, corner)

    tray.forEach((slot, index) => {
      this.drawHole(index, slot !== null)
    })
  }

  /** Pop on the hole that just received a screw: the "click" of a piece falling into place. */
  pulse (slot: number): void {
    const hole = this.holes[slot]

    if (hole === undefined) {
      return
    }

    this.scene.tweens.add({
      targets: hole,
      scale: { from: 1.22, to: 1 },
      duration: 220,
      ease: 'Back.easeOut'
    })
  }

  /**
   * Shake plus red border: there is no hole left for the screw the player just tapped.
   *
   * The warning is drawn on top of the current contents and taken back right after, so the
   * player always ends up looking at the real state of the tray - the feedback never lies about
   * what is stored where.
   */
  flashFull (): void {
    const { width, height, corner } = LAYOUT.tray

    this.bar.lineStyle(BAR_STROKE + 3, COLORS.trayFullEdge, 1)
    this.bar.strokeRoundedRect(-width / 2, -height / 2, width, height, corner)

    this.scene.tweens.add({
      targets: this.bar,
      x: { from: this.bar.x - 8, to: this.bar.x },
      duration: 55,
      yoyo: true,
      repeat: 2,
      ease: 'Quad.easeInOut'
    })

    this.scene.time.delayedCall(340, () => this.paint(this.contents))
  }

  /** One hole: a dark well that lights up when a screw is stored in it. */
  private drawHole (slot: number, filled: boolean): void {
    const hole = this.holes[slot]
    const radius = LAYOUT.tray.holeRadius

    hole.clear()

    hole.fillStyle(COLORS.trayHole, 1)
    hole.fillCircle(0, 0, radius)

    hole.lineStyle(HOLE_STROKE, filled ? COLORS.trayHoleActiveEdge : COLORS.trayHoleEdge)
    hole.strokeCircle(0, 0, radius)

    if (!filled) {
      // A dim centre dot keeps an empty hole readable against the bar without adding clutter.
      hole.fillStyle(COLORS.slotHole, 0.9)
      hole.fillCircle(0, 0, radius * 0.22)
    }
  }
}
