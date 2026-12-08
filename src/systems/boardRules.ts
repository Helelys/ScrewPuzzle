import { plateOutline, worldVertices } from '../game/shapeTemplates'
import type { ScrewSpec, ShapeSpec, Vec2 } from '../game/types'
import { pointInPolygon } from './accessibility'
import type { BlockingShape } from './accessibility'

/**
 * Geometry shared by the game and by the validator.
 *
 * Everything here answers a question about a *level definition* (a plain data structure), not
 * about a Phaser object, so the head-less simulation in `systems/levelValidator` and the running
 * scene in `scenes/MainScene` cannot drift apart: both ask these functions where a screw is and
 * what outline a plate covers.
 */

/** Outline of a plate, centred on the plate (design pixels). */
export function shapeOutline (shape: ShapeSpec): Vec2[] {
  return plateOutline(shape.kind, shape.radius, shape.rotation)
}

/** World-space outline of a plate, the polygon the blocking rule tests against. */
export function shapeWorldOutline (shape: ShapeSpec): Vec2[] {
  return worldVertices(shape.kind, shape.radius, shape.x, shape.y, shape.rotation)
}

/** Offset of a screw from the centre of its plate, in design pixels. */
export function screwOffset (shape: ShapeSpec, screw: ScrewSpec): Vec2 {
  return { x: screw.u * shape.radius, y: screw.v * shape.radius }
}

/** World position of the centre of a screw. */
export function screwPoint (shape: ShapeSpec, screw: ScrewSpec): Vec2 {
  const offset = screwOffset(shape, screw)

  return { x: shape.x + offset.x, y: shape.y + offset.y }
}

/**
 * Position of a screw in the draw order of the board.
 *
 * The scene builds the plates layer by layer and the screws of a plate in authoring order, so
 * "plate `p`, screw `i`" is drawn after everything with a smaller key. The blocking rule uses
 * this number to know which of two overlapping screws is the one on top, and it is the only
 * thing that has to agree between the scene and the validator for that to hold.
 */
export function screwOrder (plateIndex: number, screwIndex: number): number {
  return plateIndex * 1000 + screwIndex
}

/** Bounding box of a set of vertices. */
export interface Bounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export function outlineBounds (verts: readonly Vec2[]): Bounds {
  const bounds: Bounds = {
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY
  }

  for (const vert of verts) {
    bounds.minX = Math.min(bounds.minX, vert.x)
    bounds.maxX = Math.max(bounds.maxX, vert.x)
    bounds.minY = Math.min(bounds.minY, vert.y)
    bounds.maxY = Math.max(bounds.maxY, vert.y)
  }

  return bounds
}

/**
 * The plate as the blocking rule sees it.
 *
 * `blocks` is the whole state of a plate: a plate that still holds a screw hides what is behind
 * it, a plate that was released does not. The scene derives it from the real object, the
 * validator from the screws it has already removed - same rule, same outcome.
 */
export function toBlockingShape (shape: ShapeSpec, blocks: boolean): BlockingShape {
  return { layer: shape.layer, blocksScrews: blocks, vertices: shapeWorldOutline(shape) }
}

/** `true` when `point` is inside the polygon (the block rule is geometry based, not by proximity). */
export function isPointInOutline (point: Vec2, outline: readonly Vec2[]): boolean {
  return pointInPolygon(point, outline)
}

/**
 * Distance from `point` to the outline, positive inside and negative outside.
 *
 * Only valid for convex outlines, which is every plate template: the distance to the boundary is
 * the smallest distance to any of the edges.
 */
export function outlineClearance (point: Vec2, outline: readonly Vec2[]): number {
  let distance = Number.POSITIVE_INFINITY

  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const from = outline[j]
    const to = outline[i]
    const edgeX = to.x - from.x
    const edgeY = to.y - from.y
    const length = Math.hypot(edgeX, edgeY)

    if (length === 0) {
      continue
    }

    // Perpendicular distance to the infinite line of the edge; the smallest one wins.
    const cross = (edgeX * (point.y - from.y) - edgeY * (point.x - from.x)) / length

    distance = Math.min(distance, Math.abs(cross))
  }

  if (!Number.isFinite(distance)) {
    return 0
  }

  return isPointInOutline(point, outline) ? distance : -distance
}
