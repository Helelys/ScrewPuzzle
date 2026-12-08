import Phaser from 'phaser'
import { COLOR_TINTS } from '../game/constants'
import type { ScrewColorId, ShapeSpec, Vec2 } from '../game/types'
import { screwBlockReason } from '../systems/accessibility'
import type { BlockingScrew, BlockingShape } from '../systems/accessibility'
import { screwOrder, shapeOutline, shapeWorldOutline, screwOffset } from '../systems/boardRules'
import { advanceSway, createSway, kickSway, leanFor, meanOffsetX } from '../systems/sway'
import type { Sway } from '../systems/sway'
import { Screw } from './screw'

/**
 * The polygon once Matter has been attached to it.
 *
 * `matter.add.gameObject` mixes the body components into the existing object at runtime, so
 * the type has to be widened by hand - the same trick Phaser itself uses for its factory
 * helpers.
 */
type MatterPlate = Phaser.GameObjects.Polygon &
  Phaser.Physics.Matter.Components.Transform &
  Phaser.Physics.Matter.Components.Velocity & {
    body: MatterJS.BodyType
  }

/**
 * `held` - a static plate that is still holding screws; `falling` - a dynamic body on its way
 * out; `cleared` - the plate is gone (its body was removed and the graphic destroyed).
 */
export type ShapeState = 'held' | 'falling' | 'cleared'

/** A screw and where it is screwed in, relative to the centre of its plate. */
interface ScrewMount {
  screw: Screw
  /** Rest offset, in design pixels, never affected by the sway. */
  offset: Vec2
  /** The same screw as the blocking rule sees it: fixed position plus draw order. */
  blocker: BlockingScrew
}

/** Safety limits for the released bodies: the plates must topple, not be launched. */
const MAX_FALL_SPEED = 28
const MAX_SPIN = 0.12

/** Gap between the plate and its shadow, and the width of the plate outline. */
const SHADOW_OFFSET = 11
const PLATE_STROKE = 8

/** Board layers are spaced by this much in the display list, leaving room for screws. */
const DEPTH_STEP = 10
const DEPTH_BASE = 10

/**
 * One plate of the board together with the screws screwed into it.
 *
 * The plate has no objective of its own. What matters is how many screws are left on it:
 *
 * - while at least one screw is in it, the plate hangs from that screw. It is a plain
 *   graphic, it has no body at all, and it cannot be pushed around by the physics engine;
 * - taking a screw out makes it swing (see `systems/sway`), and the swing grows as the
 *   screws it still has are fewer and further from its centre;
 * - only when the *last* screw is gone does the plate lose its support, become a Matter body
 *   and fall onto the floor, where it stops blocking the plates below.
 *
 * {@link color} is decoration. It is never compared with the colour of a screw: the scene
 * sends every screw to the box of its own colour.
 */
export class BoardShape implements BlockingShape {
  readonly id: string
  readonly layer: number
  /** Decorative colour of the plate. */
  readonly color: ScrewColorId
  /** World-space outline, cached: a held plate never moves. */
  readonly vertices: readonly Vec2[]
  /** Screws still screwed into the plate. */
  readonly screws: Screw[] = []

  state: ShapeState = 'held'

  private readonly scene: Phaser.Scene
  private readonly plate: MatterPlate
  /** Vertices around the plate position: shared by the drawing and by the Matter hull. */
  private readonly points: Vec2[]
  private readonly shadow: Phaser.GameObjects.Polygon
  /** Centre of the plate, in world space: the pivot of the sway. */
  private readonly center: Vec2
  private readonly radius: number
  /** Screws still on the plate. Kept in sync with {@link screws}, one mount each. */
  private readonly mounts: ScrewMount[] = []
  /** Balance point of the plate as it was authored, so a full plate leans by zero. */
  private readonly referenceMeanX: number
  private readonly sway: Sway = createSway()
  /** Angle the remaining screws pull the plate towards. */
  private lean = 0

  constructor (scene: Phaser.Scene, spec: ShapeSpec, plateIndex: number) {
    this.scene = scene
    this.id = spec.id
    this.layer = spec.layer
    this.color = spec.color
    this.center = { x: spec.x, y: spec.y }
    this.radius = spec.radius

    const tint = COLOR_TINTS[spec.color]
    const depth = DEPTH_BASE + spec.layer * DEPTH_STEP

    // The outline is already centred on the plate (and already rotated), so one array serves the
    // picture, the blocking math and the hull: `shapeOutline` for the local space, the same
    // vertices moved to the world for `systems/accessibility`.
    this.vertices = shapeWorldOutline(spec)
    this.points = shapeOutline(spec)

    // The polygon draws its points around a pivot taken from the origin, and its default origin
    // is the centre of the *bounding box* - which is not the centroid of an asymmetric outline
    // (a triangle, a trapezoid). Matter centres the hull on the centroid, so the drawing gets the
    // origin of a centroid-centred polygon: (0, 0) of the local space, that is, no shift at all.
    const pivot = { x: 0, y: 0 }

    this.shadow = scene.add
      .polygon(spec.x + SHADOW_OFFSET * 0.35, spec.y + SHADOW_OFFSET, this.points, 0x05070d, 0.32)
      .setOrigin(pivot.x, pivot.y)
      .setDepth(depth - 1)

    this.plate = scene.add
      .polygon(spec.x, spec.y, this.points, tint.fill)
      .setStrokeStyle(PLATE_STROKE, tint.edge)
      .setOrigin(pivot.x, pivot.y)
      .setDepth(depth) as MatterPlate

    spec.screws.forEach((screwSpec, screwIndex) => {
      const offset = screwOffset(spec, screwSpec)
      const point = { x: spec.x + offset.x, y: spec.y + offset.y }
      const screw = new Screw(scene, point.x, point.y, screwSpec.color)

      screw.setDepth(depth + DEPTH_STEP / 2)
      this.screws.push(screw)
      this.mounts.push({
        screw,
        offset,
        blocker: { point, layer: spec.layer, order: screwOrder(plateIndex, screwIndex) }
      })
    })

    const offsets = this.mounts.map((mount) => mount.offset)

    this.referenceMeanX = meanOffsetX(offsets)
    this.lean = leanFor(offsets, this.referenceMeanX, this.radius)
  }

  /** A plate blocks only while it is still on the board. */
  get blocksScrews (): boolean {
    return this.state === 'held'
  }

  /** `true` while at least one screw still holds the plate up. */
  get hasScrews (): boolean {
    return this.mounts.length > 0
  }

  /** `true` when the plate has nothing left to hold it. */
  get isCompleted (): boolean {
    return !this.hasScrews
  }

  /** `true` when `screw` is one of the screws still attached to this plate. */
  owns (screw: Screw): boolean {
    return this.mounts.some((mount) => mount.screw === screw)
  }

  /**
   * Detaches a screw from the plate.
   *
   * The screw leaves the plate empty-handed as far as the plate is concerned - its colour
   * only matters to the boxes. What the plate feels is where the screw was: the removal kicks
   * the sway from that lever arm, and the balance point is recomputed from the screws that are
   * still in place, so the plate leans further with every screw it loses.
   */
  removeScrew (screw: Screw): void {
    const index = this.mounts.findIndex((mount) => mount.screw === screw)

    if (index < 0) {
      return
    }

    const [mount] = this.mounts.splice(index, 1)
    const screwIndex = this.screws.indexOf(screw)

    if (screwIndex >= 0) {
      this.screws.splice(screwIndex, 1)
    }

    kickSway(this.sway, mount.offset, this.radius)
    this.lean = leanFor(
      this.mounts.map((remaining) => remaining.offset),
      this.referenceMeanX,
      this.radius
    )
  }

  /**
   * Screws still on this plate, as the blocking rule sees them.
   *
   * Only the screws that are still screwed in count: taking one out frees whatever it covered,
   * and the plate itself is part of the board by its own `blocksScrews`.
   */
  presentScrews (): readonly BlockingScrew[] {
    return this.mounts.map((mount) => mount.blocker)
  }

  /**
   * Repaints every screw of the board according to the current stacking.
   *
   * The scene calls this after anything that can change the stacking (a plate released, a screw
   * removed), so the muted "hidden" look always matches the blocking rule - one rule for the
   * whole board, because a screw can be hidden by a plate *or* by another screw.
   *
   * The test uses the *rest* position of the screw, not the position it has while the plate
   * sways: a couple of degrees of decoration must never change which screws are reachable.
   */
  static refreshAccessibility (board: readonly BoardShape[]): void {
    const shapes: readonly BlockingShape[] = board
    const peers = board.flatMap((shape) => shape.presentScrews())

    for (const shape of board) {
      shape.refreshScrews(shapes, peers)
    }
  }

  /** Applies the blocking rule to every screw of this plate. */
  private refreshScrews (
    shapes: readonly BlockingShape[],
    peers: readonly BlockingScrew[]
  ): void {
    for (const mount of this.mounts) {
      mount.screw.setBlocked(screwBlockReason(mount.blocker, shapes, peers) !== null)
    }
  }

  /**
   * Advances the sway of a plate that is still screwed in.
   *
   * Called every frame by the scene with the frame delta in milliseconds.
   */
  stepSway (deltaMs: number): void {
    if (this.state !== 'held') {
      return
    }

    const before = this.sway.angle

    advanceSway(this.sway, this.lean, deltaMs / 1000)

    if (this.sway.angle !== before) {
      this.applySway()
    }
  }

  /**
   * Puts the plate and its screws at the current sway angle.
   *
   * The screws are screwed into the plate, so they orbit its centre with it and turn with it.
   * Each screw keeps its own rest offset: the sway only changes where it is *drawn*.
   */
  private applySway (): void {
    const { angle } = this.sway
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)

    this.plate.setRotation(angle)

    for (const mount of this.mounts) {
      mount.screw.setPosition(
        this.center.x + mount.offset.x * cos - mount.offset.y * sin,
        this.center.y + mount.offset.x * sin + mount.offset.y * cos
      )
      mount.screw.setRotation(angle)
    }
  }

  /**
   * Hands the empty plate to the physics engine.
   *
   * `fromVerts` (instead of the `polygon` shortcut) builds the hull from the very same points
   * that are drawn, so the collision outline cannot drift from the graphic.
   *
   * The guard is the rule itself: a plate falls only when it has no screw left, so nothing can
   * release a plate that is still hanging. From here on the plate is a tumbling body that
   * collides with the plates already on the floor.
   */
  drop (): void {
    if (this.state !== 'held' || this.hasScrews) {
      return
    }

    this.state = 'falling'

    this.scene.matter.add.gameObject(this.plate, {
      shape: { type: 'fromVerts', verts: this.points },
      restitution: 0.3,
      friction: 0.6,
      frictionAir: 0.02,
      label: `plate-${this.id}`
    })

    // Phaser creates the body level, so the pose of the plate is copied over by hand: the
    // plate falls from the angle the sway left it at instead of snapping back to level.
    this.plate.setRotation(this.sway.angle)
    this.plate.setVelocity(Phaser.Math.FloatBetween(-1.6, 1.6), 0.6)
    this.plate.setAngularVelocity(Phaser.Math.FloatBetween(-MAX_SPIN, MAX_SPIN) * 0.6)

    this.scene.tweens.add({ targets: this.shadow, alpha: 0, duration: 260 })
  }

  /**
   * Keeps a released plate inside sane limits.
   *
   * Called every frame by the scene: overlapping plates can pick up a lot of energy while
   * untangling, and without the clamp they get shot out of the board.
   */
  restrictMotion (): void {
    if (this.state !== 'falling') {
      return
    }

    const velocity = this.plate.getVelocity()
    const speed = Math.hypot(velocity.x, velocity.y)

    if (speed > MAX_FALL_SPEED) {
      const scale = MAX_FALL_SPEED / speed
      this.plate.setVelocity(velocity.x * scale, velocity.y * scale)
    }

    const spin = this.plate.getAngularVelocity()

    if (Math.abs(spin) > MAX_SPIN) {
      this.plate.setAngularVelocity(Math.sign(spin) * MAX_SPIN)
    }
  }

  /** Fades the plate out once it has settled, then destroys it and releases its body. */
  clear (onCleared: () => void): void {
    if (this.state === 'cleared') {
      return
    }

    // From here on the plate is neither blocking nor moving for the rest of the frame loop.
    this.state = 'cleared'

    this.scene.tweens.add({
      targets: this.plate,
      alpha: 0,
      duration: 320,
      ease: 'Quad.easeIn',
      onComplete: () => {
        // `GameObject.destroy` does not remove an injected Matter body, so drop it first.
        if (this.plate.body) {
          this.scene.matter.world.remove(this.plate.body)
        }

        this.plate.destroy()
        this.shadow.destroy()
        onCleared()
      }
    })
  }
}
