import Phaser from 'phaser'
import {
  BOX_CAPACITY,
  BOX_SLOTS,
  COLORS,
  COLOR_TINTS,
  FONT_FAMILY,
  LAYOUT,
  boxCenterX,
  boxSlotCenter
} from '../game/constants'
import type { ScrewColorId, Vec2 } from '../game/types'
import type { Screw } from './screw'
import type { StorageState } from '../systems/storage'

/** Display depth of the box row; the scene uses it to float its feedback on top. */
export const BOX_DEPTH = 600

/** Scale of a stored screw: three of them have to fit side by side inside one box. */
export const STORED_SCREW_SCALE = 0.58

/**
 * How long a full box stays full - and keeps refusing screws - before it empties.
 *
 * A box is complete the moment its third slot is filled, so it is only ever *full* during this
 * short window: it is the only state in which a screw can find no space. The box announces it
 * (red border plus `CHEIA` in the caption) exactly so that tapping that colour during the hold
 * is a deliberate act and never a surprise.
 */
const FULL_HOLD = 380

const BOX_CORNER = 20
const BOX_STROKE = 4
const SLOT_CORNER = 10
const SLOT_STROKE = 2

/** Shown on a box that is full and waiting to empty; it is the "no room" warning. */
const CHEIA_LABEL = 'CHEIA'

/** One position of the row: its picture, plus the box that is on it right now. */
interface Position {
  /** Position in the row, left to right. */
  index: number
  frame: Phaser.GameObjects.Graphics
  caption: Phaser.GameObjects.Text
  slots: Phaser.GameObjects.Graphics[]
  /** Colour of the box on screen, or `null` while the position holds no box. */
  color: ScrewColorId | null
  /** Screws that already landed here, in slot order. */
  contents: Screw[]
  /** `true` while the box is full and its screws are on their way out. */
  holding: boolean
}

/**
 * The row of coloured boxes at the top of the screen - the *view* of the final storage.
 *
 * The row has a fixed number of positions ({@link BOX_SLOTS}) and a phase only shows the boxes it
 * declares: a position either holds a box, painted with the colour of the queue, or an empty
 * outline waiting for the next one. The rules are not here. Which box takes which screw, and when
 * a position is handed to the next box of the queue, is decided by `systems/storage`, so the
 * head-less validator and the running game cannot disagree. What this class owns is the picture
 * and the animation of it:
 *
 * - `sync` copies the visible row of the model: colours, and the hollow placeholders for the
 *   positions that are still waiting for a box;
 * - `adopt` takes the screw that just arrived from the tray and puts it in the slot the model
 *   reserved for it;
 * - `complete` plays the completion: the box turns red, reads `CHEIA`, keeps its three screws for
 *   a moment and only then lets them go. It then asks the scene for the next box of the queue,
 *   which is what makes "full" a state the player can see and wait out.
 */
export class StorageBoxes {
  private readonly scene: Phaser.Scene
  private readonly onCompleted: (position: number) => void
  private readonly positions: Position[] = []

  constructor (scene: Phaser.Scene, onCompleted: (position: number) => void) {
    this.scene = scene
    this.onCompleted = onCompleted

    for (let index = 0; index < BOX_SLOTS; index++) {
      this.positions.push(this.createPosition(index))
    }

    this.paintAll()
  }

  /**
   * Copies the visible row of the model into the picture.
   *
   * A position the model reports as empty is drawn as a hollow outline and forgets its screws -
   * which only ever happens after the completion animation already popped them, so nothing is
   * dropped on screen. Called after every change of the storage; the scene never repaints a box
   * by itself.
   */
  sync (state: StorageState): void {
    this.positions.forEach((position, index) => {
      position.color = state.boxes[index]?.color ?? null

      if (position.color === null) {
        position.contents.length = 0
      }
    })

    this.paintAll()
  }

  /** Centre of one slot of one position, in design pixels: where a stored screw sits. */
  slotCenter (position: number, slot: number): Vec2 {
    return boxSlotCenter(position, slot)
  }

  /**
   * Takes the screw into the box at `position` and paints the slot it landed in.
   *
   * The scene animates the flight; this only registers the arrival, so a box can never hold a
   * screw that is not already on its way to it. A screw that arrives for a position with no box
   * (impossible by construction - the model only hands over screws a visible box accepted) is
   * destroyed instead of being left floating over an empty outline.
   */
  adopt (screw: Screw, position: number, slot: number): void {
    const box = this.positions[position]

    if (box === undefined || box.color === null) {
      screw.pop()

      return
    }

    box.contents[slot] = screw
    screw.setDepth(BOX_DEPTH + 2)
    this.paint(position)
    this.pulseSlot(position, slot)
  }

  /**
   * Empties the box at `position` when it is full, and keeps it locked until it is done.
   *
   * Returns `true` when the box was full, so the scene knows the row just reacted. The three
   * screws stay visible during the whole hold (the box turns red and its caption reads `CHEIA`)
   * and only leave at the end of it; `onCompleted` then tells the scene that the position is
   * free for the next box of the queue.
   */
  complete (position: number): boolean {
    const box = this.positions[position]

    if (box === undefined || box.holding || box.color === null) {
      return false
    }

    if (box.contents.length < BOX_CAPACITY) {
      return false
    }

    box.holding = true
    this.paint(position)
    this.playCompletePulse(position)

    this.scene.time.delayedCall(FULL_HOLD, () => this.empty(position))

    return true
  }

  /** Builds one position: the rounded container, its caption and its three slots. */
  private createPosition (index: number): Position {
    const { centerY, height } = LAYOUT.boxes
    const x = boxCenterX(index)

    const frame = this.scene.add.graphics({ x, y: centerY }).setDepth(BOX_DEPTH)

    const caption = this.scene.add
      .text(x, centerY - height / 2 + 18, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '16px',
        fontStyle: 'bold',
        color: COLORS.title
      })
      .setOrigin(0.5)
      .setDepth(BOX_DEPTH + 1)

    const slots: Phaser.GameObjects.Graphics[] = []

    for (let slot = 0; slot < BOX_CAPACITY; slot++) {
      const centre = boxSlotCenter(index, slot)

      slots.push(this.scene.add.graphics({ x: centre.x, y: centre.y }).setDepth(BOX_DEPTH + 1))
    }

    return { index, frame, caption, slots, color: null, contents: [], holding: false }
  }

  private paintAll (): void {
    this.positions.forEach((position) => this.paint(position.index))
  }

  /**
   * Repaints one position from the box it holds.
   *
   * A position with no box keeps its place in the row - a hollow outline with dim slots - so the
   * player reads "a box is coming" instead of a hole in the furniture, and a box that appears
   * later never shifts its neighbour sideways.
   */
  private paint (index: number): void {
    const box = this.positions[index]
    const { width, height } = LAYOUT.boxes
    const used = box.contents.length
    const color = box.color

    box.frame.clear()

    if (color === null) {
      box.frame.fillStyle(COLORS.slot, 0.35)
      box.frame.fillRoundedRect(-width / 2, -height / 2, width, height, BOX_CORNER)
      box.frame.lineStyle(BOX_STROKE, COLORS.slotEdge, 0.6)
      box.frame.strokeRoundedRect(-width / 2, -height / 2, width, height, BOX_CORNER)
      box.caption.setText('')
      box.slots.forEach((slot) => this.drawSlot(slot, false))

      return
    }

    const tint = COLOR_TINTS[color]
    const edge = box.holding ? COLORS.boxFullEdge : tint.edge

    box.frame.fillStyle(tint.fill, 0.95)
    box.frame.fillRoundedRect(-width / 2, -height / 2, width, height, BOX_CORNER)
    box.frame.lineStyle(BOX_STROKE, edge)
    box.frame.strokeRoundedRect(-width / 2, -height / 2, width, height, BOX_CORNER)

    box.caption.setText(box.holding ? CHEIA_LABEL : `${used}/${BOX_CAPACITY}`)
    box.caption.setColor(`#${edge.toString(16).padStart(6, '0')}`)

    box.slots.forEach((slot, slotIndex) => {
      this.drawSlot(slot, slotIndex < used)
    })
  }

  /** Draws one slot; a filled slot loses the placeholder dot and gets a brighter border. */
  private drawSlot (graphic: Phaser.GameObjects.Graphics, filled: boolean): void {
    const { size } = LAYOUT.boxSlot
    const half = size / 2

    graphic.clear()

    graphic.fillStyle(COLORS.slot, 1)
    graphic.fillRoundedRect(-half, -half, size, size, SLOT_CORNER)

    graphic.lineStyle(SLOT_STROKE, filled ? COLORS.slotActiveEdge : COLORS.slotEdge)
    graphic.strokeRoundedRect(-half, -half, size, size, SLOT_CORNER)

    if (!filled) {
      graphic.fillStyle(COLORS.slotHole, 0.9)
      graphic.fillCircle(0, 0, size * 0.2)
    }
  }

  /** Quick pop on the slot that just received a screw, so the arrival is easy to follow. */
  private pulseSlot (index: number, slot: number): void {
    const graphic = this.positions[index].slots[slot]

    if (graphic === undefined) {
      return
    }

    this.scene.tweens.add({
      targets: graphic,
      scale: { from: 1.18, to: 1 },
      duration: 200,
      ease: 'Quad.easeOut'
    })
  }

  /** The box swells and its caption kicks when the third screw lands. */
  private playCompletePulse (index: number): void {
    const box = this.positions[index]

    this.scene.tweens.add({
      targets: box.frame,
      scaleX: { from: 1, to: 1.08 },
      scaleY: { from: 1, to: 1.08 },
      duration: 140,
      yoyo: true,
      ease: 'Quad.easeOut'
    })

    this.scene.tweens.add({
      targets: box.caption,
      scale: { from: 1.45, to: 1 },
      duration: 260,
      ease: 'Back.easeOut'
    })
  }

  /**
   * The three screws of a completed box leave together and the position comes back empty.
   *
   * The colour is read before the paint because the scene is about to overwrite it: the next box
   * of the queue may already be waiting for this position, and the flash belongs to the box that
   * just left.
   */
  private empty (index: number): void {
    const box = this.positions[index]
    const color = box.color

    for (const screw of box.contents) {
      screw.pop()
    }

    box.contents.length = 0
    box.holding = false
    this.paint(index)

    if (color !== null) {
      this.playClearedFlash(index, color)
    }

    // The position is free: the scene takes the next box of the queue from the model and drains
    // whatever was waiting for it in the tray.
    this.onCompleted(index)
  }

  /** Ring in the colour of the box, expanding from the position that just emptied. */
  private playClearedFlash (index: number, color: ScrewColorId): void {
    const tint = COLOR_TINTS[color]
    const { width, height, centerY } = LAYOUT.boxes
    const ring = this.scene.add
      .graphics({ x: boxCenterX(index), y: centerY })
      .setDepth(BOX_DEPTH + 3)

    ring.lineStyle(5, tint.edge, 0.9)
    ring.strokeRoundedRect(-width / 2, -height / 2, width, height, BOX_CORNER)

    this.scene.tweens.add({
      targets: ring,
      scaleX: 1.3,
      scaleY: 1.3,
      alpha: 0,
      duration: 380,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy()
    })
  }
}

