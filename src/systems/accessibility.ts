import { SCREW } from '../game/constants'
import type { Vec2 } from '../game/types'

/**
 * Anything that can hide a screw: the outline of a plate plus the layer it lives on.
 *
 * `BoardShape` satisfies this interface, and keeping it structural (instead of importing the
 * class) leaves this module free of Phaser and easy to exercise head-less.
 */
export interface BlockingShape {
  /** Layer of the plate; only a higher layer can block. */
  readonly layer: number
  /** `false` once the plate is falling/cleared - a plate that left the scene blocks nothing. */
  readonly blocksScrews: boolean
  /** World-space outline of the plate. */
  readonly vertices: readonly Vec2[]
}

/**
 * A screw as the blocking rule sees it: where it sits, on which layer, and where it sits in
 * the draw order of that layer.
 *
 * `order` is the position of the screw in the build order of the board, which is the very same
 * order Phaser draws them in (the scene adds the plates layer by layer and the screws of a plate
 * in order). That is what makes "the screw on top owns the tap" a rule and not a coincidence.
 */
export interface BlockingScrew {
  /** World position of the centre of the head, at rest. */
  readonly point: Vec2
  /** Layer of the plate the screw is screwed into. */
  readonly layer: number
  /** Position in the draw order; only compared between screws of the same layer. */
  readonly order: number
}

/**
 * Radius of the area that answers a tap on a screw.
 *
 * The head plus its rim plus the slack that makes a finger comfortable. It is the number the
 * blocked-by-a-screw rule uses: a screw whose own tap point is inside this circle of another
 * screw can never receive the tap, because Phaser hands it to the one drawn on top.
 */
export const SCREW_TAP_RADIUS = SCREW.radius + SCREW.hitPadding

/**
 * Point in polygon test using the ray casting algorithm.
 *
 * The point is tested against the real outline of the plate (not against a bounding box and
 * not against the render order), which is what makes the blocking rule geometry based.
 */
export function pointInPolygon (point: Vec2, verts: readonly Vec2[]): boolean {
  let inside = false

  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const current = verts[i]
    const previous = verts[j]

    const straddles = current.y > point.y !== previous.y > point.y

    if (straddles) {
      const crossingX =
        ((previous.x - current.x) * (point.y - current.y)) / (previous.y - current.y) + current.x

      if (point.x < crossingX) {
        inside = !inside
      }
    }
  }

  return inside
}

/** `true` when `front` is drawn on top of `back`. */
export function isInFront (front: BlockingScrew, back: BlockingScrew): boolean {
  return front.layer > back.layer || (front.layer === back.layer && front.order > back.order)
}

/**
 * Radius of the drawn head of a screw, rim included.
 *
 * The blocking rule measures with this radius, not with the tap radius and not with the bare
 * head: the rim is part of the picture the player reads as "the screw", so a plate that eats even
 * a sliver of the rim makes the screw look - and be - buried.
 */
export const SCREW_HEAD_RADIUS = SCREW.radius + SCREW.rimWidth

/**
 * Smallest overlap, in pixels, that counts as covering a screw.
 *
 * A plate whose edge is exactly tangent to the head touches it at one point and hides nothing,
 * so the comparison is strict and keeps a millimetre of slack for floating point noise.
 */
const COVER_EPSILON = 0.001

/** Shortest distance between `point` and the segment `from`-`to`. */
function distanceToSegment (point: Vec2, from: Vec2, to: Vec2): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const lengthSquared = dx * dx + dy * dy

  if (lengthSquared === 0) {
    return Math.hypot(point.x - from.x, point.y - from.y)
  }

  const raw = ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared
  const t = Math.max(0, Math.min(1, raw))
  const closestX = from.x + t * dx
  const closestY = from.y + t * dy

  return Math.hypot(point.x - closestX, point.y - closestY)
}

/**
 * `true` when the polygon covers any part of the circle.
 *
 * Three cases cover everything a convex outline can do to a circle, and testing them in this
 * order is the cheapest correct version:
 *
 * 1. the centre is inside the polygon - the head sits under the plate;
 * 2. an edge passes closer than `radius` to the centre - the plate slices the head in two;
 * 3. nothing of the above: a vertex sits inside the circle (the plate only pokes a corner in).
 *
 * Cases 2 and 3 overlap - a vertex inside the circle always has its two edges closer than the
 * radius to the centre - so the vertex pass is already covered by the edge pass, which is why
 * this function only needs the first two.
 *
 * This is the rule behind "a screw is only removable when the whole head is exposed": touching
 * is not covering, and a head that sticks out by one pixel is still covered.
 */
export function polygonCoversCircle (
  centre: Vec2,
  radius: number,
  verts: readonly Vec2[]
): boolean {
  if (pointInPolygon(centre, verts)) {
    return true
  }

  const limit = radius - COVER_EPSILON

  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    if (distanceToSegment(centre, verts[j], verts[i]) < limit) {
      return true
    }
  }

  return false
}

/**
 * A screw is blocked when a plate on a higher layer covers any part of its head.
 *
 * Plates on the same or on a lower layer never block - and that is not an approximation:
 * `BoardShape` draws the screws of a layer *above* every plate of that same layer, so a plate
 * can only ever hide a screw that lives on a lower layer. Plates that already fell do not block
 * anymore either, which is exactly the rule used to reveal the board as it is dismantled.
 *
 * Unlike a point-in-polygon test over the centre of the screw, this rule is absolute: a plate
 * that covers 1% of the head blocks exactly like one that buries it whole.
 */
export function isHeadBlocked (
  point: Vec2,
  layer: number,
  shapes: readonly BlockingShape[]
): boolean {
  return shapes.some(
    (shape) =>
      shape.layer > layer &&
      shape.blocksScrews &&
      polygonCoversCircle(point, SCREW_HEAD_RADIUS, shape.vertices)
  )
}

/**
 * `true` when `front` covers the tap point of `back`.
 *
 * Measured with {@link SCREW_TAP_RADIUS}, not with the head radius: the rule is about who wins
 * the tap, and a screw is out of reach the moment a screw in front of it owns that point - even
 * when a sliver of the head still peeks out from under it. The player can always take the front
 * screw first, and the screw underneath becomes available on the same frame it goes.
 */
export function coversScrew (front: BlockingScrew, back: BlockingScrew): boolean {
  const dx = front.point.x - back.point.x
  const dy = front.point.y - back.point.y

  return dx * dx + dy * dy <= SCREW_TAP_RADIUS * SCREW_TAP_RADIUS
}

/**
 * `true` when another screw in front of `target` covers it.
 *
 * `peers` must only contain the screws that are *still on the board*: a screw that was removed
 * (or that is flying into the tray) no longer covers anything, which is what frees the screw it
 * was hiding.
 */
export function isScrewBlocked (target: BlockingScrew, peers: readonly BlockingScrew[]): boolean {
  return peers.some(
    (peer) => peer !== target && isInFront(peer, target) && coversScrew(peer, target)
  )
}

/** What, if anything, keeps a screw from being taken out. */
export type BlockReason = 'plate' | 'screw' | null

/**
 * The complete accessibility rule of the game, in one call.
 *
 * A screw can only be removed when it is completely accessible, which means:
 *
 * - no plate on a higher layer covers any part of its head (`plate`);
 * - no screw drawn in front of it owns its tap point (`screw`).
 *
 * The scene uses it to grey out and to disable the hit area of a screw, and `levelValidator`
 * uses it to decide which screws a winning sequence may take - one rule, two consumers.
 */
export function screwBlockReason (
  target: BlockingScrew,
  shapes: readonly BlockingShape[],
  peers: readonly BlockingScrew[]
): BlockReason {
  if (isHeadBlocked(target.point, target.layer, shapes)) {
    return 'plate'
  }

  return isScrewBlocked(target, peers) ? 'screw' : null
}
