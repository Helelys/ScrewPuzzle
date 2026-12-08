/**
 * Game domain types shared by the level data, the entities and the systems.
 *
 * The module is types only, so importing it never creates a runtime dependency: the pure
 * helpers (`shapeTemplates`, `systems/*`) and the Phaser side (`objects/*`, `scenes/*`) can
 * both use it without a cycle.
 */

/**
 * Colours of the screws, and therefore of the boxes of the row.
 *
 * The colour of a screw answers exactly one question: which box takes it. Every entry here can
 * be painted on a box, so a screw can never be authored in a colour that has nowhere to go; how
 * many boxes of each colour a phase shows is a decision of the level (`systems/storage`).
 *
 * The list is the whole palette of the game, not the palette of one phase: `BOX_COLORS` decides
 * the order the colours *unlock* in and `difficulty` decides how many of them a phase uses -
 * three at the first phase, seven from the sixteenth on.
 */
export type ScrewColorId =
  | 'red'
  | 'blue'
  | 'green'
  | 'yellow'
  | 'purple'
  | 'orange'
  | 'cyan'

/** Fill and stroke used to draw one screw colour. */
export interface ScrewColorStyle {
  /** Screw head colour. */
  fill: number
  /** Metal rim colour, a darker shade of `fill`. */
  edge: number
}

/** A 2D point, in design pixels unless stated otherwise. */
export interface Vec2 {
  x: number
  y: number
}

/**
 * Shape kinds available for level authoring.
 *
 * Every kind is a convex polygon, because the plates are handed to Matter with `fromVerts` and
 * drawn with `fillPoints`: one outline, two consumers, no per-kind special case. The list is
 * ordered from the simplest outline to the busiest one, and `difficulty` uses a prefix of it so
 * early phases only ever see rectangles and squares.
 */
export type ShapeKind =
  | 'rect'
  | 'square'
  | 'hexagon'
  | 'diamond'
  | 'octagon'
  | 'triangle'
  | 'trapezoid'

/** A unit polygon (circumradius 1) centred on its own centroid. */
export interface ShapeTemplate {
  /** Human readable name, used in comments and debug dumps. */
  label: string
  /** Unit vertices, centred on the centroid (which is also the bounding box centre). */
  verts: readonly Vec2[]
}

/**
 * Position of a screw inside its shape.
 *
 * `u` and `v` are offsets from the shape centre measured in radii, so `(0, 0)` is the centre
 * and `(0, -1)` is the top of the circumcircle. Keeping the screws in shape-local units means
 * the whole board can be moved or resized without re-authoring the screws.
 */
export interface ScrewSpec {
  color: ScrewColorId
  u: number
  v: number
}

/**
 * One plate of the board.
 *
 * A plate has no objective of its own: it is taken off the board when its very last screw
 * leaves, whatever the colours of those screws were.
 */
export interface ShapeSpec {
  /** Stable id, used for debugging and to label the Matter body. */
  id: string
  kind: ShapeKind
  /** Decorative colour of the plate. It never decides where a screw goes. */
  color: ScrewColorId
  /** Scale applied to the unit template, in design pixels. */
  radius: number
  /**
   * Rotation of the outline, in radians, baked into the plate.
   *
   * It is *not* applied at runtime: the drawing, the blocking outline and the Matter hull are
   * all built from the same already-rotated vertices, so no consumer can disagree about it.
   * Screws use the same rotated frame (`u`, `v` are offsets in radii of the rotated outline).
   */
  rotation: number
  /** Centre of the plate, in design pixels. */
  x: number
  y: number
  /** Higher layers are drawn on top of lower ones and can block their screws. */
  layer: number
  screws: readonly ScrewSpec[]
}

/** Everything the scene needs to build a playable level. */
export interface LevelDefinition {
  /** Phase number, shown in the HUD and used to derive the difficulty. */
  stage: number
  /**
   * Seed the phase was generated from.
   *
   * The same seed plus the same stage always produces the very same board, which is what makes
   * a restart reproducible and a reported phase debuggable.
   */
  seed: number
  shapes: readonly ShapeSpec[]
  /**
   * Colours of the boxes the phase needs, in reveal order.
   *
   * One entry per group of `BOX_CAPACITY` screws of a colour: the first `BOX_SLOTS` boxes of the
   * list start on screen and every completed box hands its place over to the next one. A phase
   * therefore declares exactly the boxes it can fill - never a box that would end the phase
   * empty, and never a colour without a box.
   */
  boxes: readonly ScrewColorId[]
}
