import type { ShapeKind, ShapeTemplate, Vec2 } from './types'

/** Builds a regular polygon with `sides` vertices, the first one at 0 radians. */
function regularPolygon (sides: number): Vec2[] {
  const verts: Vec2[] = []

  for (let i = 0; i < sides; i++) {
    const angle = (Math.PI * 2 * i) / sides

    verts.push({ x: Math.cos(angle), y: Math.sin(angle) })
  }

  return verts
}

/** Regular polygon centred on the origin with `sides` vertices and the given `offset` in radians. */
function tiltedPolygon (sides: number, offset: number): Vec2[] {
  const verts: Vec2[] = []

  for (let i = 0; i < sides; i++) {
    const angle = (Math.PI * 2 * i) / sides + offset

    verts.push({ x: Math.cos(angle), y: Math.sin(angle) })
  }

  return verts
}

/**
 * Unit polygons used by the level data.
 *
 * Every template is convex and centred on its own **centroid** (the mean of its vertices). That
 * is the origin Matter uses when it builds a hull with `fromVerts`, so a plate only has to draw
 * its outline around its own position for the picture, the blocking math and the collision hull
 * to share one origin - symmetric or not.
 *
 * (`Phaser.GameObjects.Polygon` pivots on the centre of the bounding box, which only matches the
 * centroid for centrally symmetric shapes; the plate renderer therefore sets a centroid based
 * origin on it - see `objects/boardShape`.)
 */
export const SHAPE_TEMPLATES: Record<ShapeKind, ShapeTemplate> = {
  rect: {
    label: 'rect',
    verts: [
      { x: -1.15, y: -0.72 },
      { x: 1.15, y: -0.72 },
      { x: 1.15, y: 0.72 },
      { x: -1.15, y: 0.72 }
    ]
  },
  square: {
    label: 'square',
    verts: [
      { x: -1, y: -1 },
      { x: 1, y: -1 },
      { x: 1, y: 1 },
      { x: -1, y: 1 }
    ]
  },
  hexagon: { label: 'hexagon', verts: regularPolygon(6) },
  diamond: {
    label: 'diamond',
    verts: [
      { x: 0, y: -1 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: -1, y: 0 }
    ]
  },
  octagon: { label: 'octagon', verts: regularPolygon(8) },
  triangle: { label: 'triangle', verts: tiltedPolygon(3, -Math.PI / 2) },
  trapezoid: {
    label: 'trapezoid',
    verts: [
      { x: -1, y: 0.675 },
      { x: 1, y: 0.675 },
      { x: 0.55, y: -0.675 },
      { x: -0.55, y: -0.675 }
    ]
  }
}

/** Rotates a set of centred vertices around the origin. */
export function rotateVerts (verts: readonly Vec2[], rotation: number): Vec2[] {
  if (rotation === 0) {
    return verts.map((vert) => ({ x: vert.x, y: vert.y }))
  }

  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)

  return verts.map((vert) => ({
    x: vert.x * cos - vert.y * sin,
    y: vert.x * sin + vert.y * cos
  }))
}

/** Scales a unit template to `radius` design pixels, still centred on (0, 0). */
export function scaleTemplate (kind: ShapeKind, radius: number): Vec2[] {
  return SHAPE_TEMPLATES[kind].verts.map((vert) => ({ x: vert.x * radius, y: vert.y * radius }))
}

/** Distance from the centroid to the farthest vertex of the unit template. */
export function templateExtent (kind: ShapeKind): number {
  let extent = 0

  for (const vert of SHAPE_TEMPLATES[kind].verts) {
    extent = Math.max(extent, Math.hypot(vert.x, vert.y))
  }

  return extent
}

/**
 * Radius that makes `kind` reach `extent` design pixels from its centre.
 *
 * Templates have very different proportions (a `rect` is wider than a `square`, a `triangle`
 * is taller than it is wide), so the generator picks the *size on screen* and lets this convert
 * it to the scale of whichever template was drawn.
 */
export function radiusForExtent (kind: ShapeKind, extent: number): number {
  return extent / templateExtent(kind)
}

/**
 * Outline of a plate, centred on its own origin.
 *
 * One array feeds three consumers - the drawing, the blocking math and the Matter hull - so
 * there is no way for the picture and the collision to drift apart.
 */
export function plateOutline (kind: ShapeKind, radius: number, rotation: number): Vec2[] {
  return rotateVerts(scaleTemplate(kind, radius), rotation)
}

/** World-space outline of a plate placed at (x, y) with the given rotation. */
export function worldVertices (
  kind: ShapeKind,
  radius: number,
  x: number,
  y: number,
  rotation: number
): Vec2[] {
  return plateOutline(kind, radius, rotation).map((vert) => ({ x: vert.x + x, y: vert.y + y }))
}
