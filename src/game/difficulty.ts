import { BOX_CAPACITY } from './constants'
import type { ShapeKind } from './types'

/**
 * Everything the generator needs to know about how hard a phase should be.
 *
 * The values are *targets*, not hard limits: the generator keeps retrying until it has a board
 * that respects them and that the validator accepts, and falls back to a hand-made board when
 * it cannot. Keeping them in one structure means the progression lives in one place - tuning the
 * game never means touching the generator.
 */
export interface DifficultyConfig {
  /** Phase the configuration was derived from. */
  stage: number
  /** Name of the band the phase belongs to, for debug output and documentation. */
  band: string
  /**
   * Distinct screw colours the phase uses, and therefore the number of boxes it shows over time.
   *
   * It comes straight from {@link colorsForStage} and is the *only* source of the colour count:
   * the generator takes the first `colors` entries of the palette (`BOX_COLORS`) and never
   * decides a count of its own. A colour only exists on the board through a whole box, so this
   * is also a floor for {@link screwTarget}.
   */
  colors: number
  /** Plates on the board. */
  shapeCount: number
  /** Screws the board should end up with - always a whole number of boxes, at least one per colour. */
  screwTarget: number
  /** Highest layer index a plate may use (`0` = a single flat layer). */
  maxLayer: number
  /** Plates kinds available in this phase. */
  kinds: readonly ShapeKind[]
  /** Range of the plate half-size (distance from centre to the farthest vertex), in pixels. */
  extent: { min: number; max: number }
  /**
   * Share of the screws that should still be reachable when the phase starts.
   *
   * Lower means more of the board is buried under higher plates, which is the main source of
   * difficulty: the player has fewer choices, so the order in which the plates come off matters.
   * It is the *target* of the phase - `npm run report` prints how close the generator got - and
   * {@link overlap} is the knob that produces it.
   */
  accessibleShare: number
  /**
   * Smallest overlap, in pixels, that a plate on a higher layer has to have with a plate below it.
   *
   * This is the geometric lever of the curve: a deeper required overlap forces the stack to sit
   * on top of its own plates instead of next to them, which is what buries screws partially and
   * makes the removal order a decision. It grows slowly on purpose - a board that starts fully
   * buried is a puzzle nobody can read.
   */
  overlap: number
  /** How many boxes of one colour may appear in a row along the natural play order. */
  maxColorRun: number
  /** `0` = colours split evenly, `1` = counts may drift far from the mean. */
  colorSkew: number
  /**
   * Pairs of groups of three screws whose boxes are swapped along the natural play order.
   *
   * `0` keeps every box in the exact order the board is dismantled, so the tray is never needed;
   * each swap sends the colour of one group far ahead in the queue, which forces the player to
   * park those screws in the tray until their box comes up. The tray is the real puzzle here.
   */
  boxSwaps: number
}

/**
 * Plate kinds, from the easiest to read to the busiest.
 *
 * A phase uses a *prefix* of this list, so the first phases only ever show rectangles and
 * squares and the variety grows with the stage number.
 */
export const KIND_ORDER: readonly ShapeKind[] = [
  'rect',
  'square',
  'hexagon',
  'diamond',
  'octagon',
  'triangle',
  'trapezoid'
]

/**
 * How many colours a phase plays with, by stage.
 *
 * This table is the *entire* colour progression of the game: `getDifficulty` reads it, the
 * generator paints the board with exactly this many colours, and nothing else picks a number.
 * The steps are coarse on purpose - a new colour arrives with a whole phase, never somewhere in
 * the middle of one - and the last one is where the curve settles: seven colours is as many as a
 * row of two boxes can ask a player to keep track of.
 */
export const COLOR_CURVE: readonly { upTo: number; colors: number }[] = [
  { upTo: 3, colors: 3 },
  { upTo: 6, colors: 4 },
  { upTo: 10, colors: 5 },
  { upTo: 15, colors: 6 },
  { upTo: Number.POSITIVE_INFINITY, colors: 7 }
]

/** Colours a phase at `stage` plays with (3 to 7), read straight from {@link COLOR_CURVE}. */
export function colorsForStage (stage: number): number {
  const clamped = Math.max(1, Math.trunc(stage))
  const step = COLOR_CURVE.find((entry) => clamped <= entry.upTo) ?? COLOR_CURVE[COLOR_CURVE.length - 1]

  return step.colors
}

/** Anchor of the difficulty curve: the values a phase gets exactly at `stage`. */
interface Anchor {
  stage: number
  shapeCount: number
  screwTarget: number
  maxLayer: number
  kindCount: number
  minExtent: number
  maxExtent: number
  accessibleShare: number
  overlap: number
  maxColorRun: number
  colorSkew: number
}

/**
 * The curve itself.
 *
 * Every column is monotone, so the difficulty only ever grows, and the anchors sit exactly on the
 * stages where {@link COLOR_CURVE} unlocks a colour: each new colour arrives together with a
 * little more geometry - one more plate, one more layer, one more plate kind, a deeper required
 * overlap - so the player learns the new colour on a board that is still readable instead of
 * being handed three new colours and a wall of plates at once.
 *
 * The screw count grows with the colours only as much as the colours *require* (one box of three
 * per colour) plus a couple of spare boxes: every colour needs a whole box to exist at all, so
 * `9 → 12 → 15 → 18 → 21` screws is the floor the progression has to walk, and past 24 screws the
 * curve flattens. Difficulty comes from *arrangement* - more layers, more overlap, fewer free
 * screws - not from filling the screen with pieces.
 */
const ANCHORS: readonly Anchor[] = [
  // 1-3: tutorial. Three colours, two plate kinds, one layer, most of the board free.
  {
    stage: 1,
    shapeCount: 3,
    screwTarget: 9,
    maxLayer: 1,
    kindCount: 2,
    minExtent: 165,
    maxExtent: 195,
    accessibleShare: 0.85,
    overlap: 28,
    maxColorRun: 3,
    colorSkew: 0.05
  },
  // 4-6: the fourth colour.
  {
    stage: 4,
    shapeCount: 4,
    screwTarget: 12,
    maxLayer: 1,
    kindCount: 3,
    minExtent: 148,
    maxExtent: 184,
    accessibleShare: 0.79,
    overlap: 32,
    maxColorRun: 3,
    colorSkew: 0.12
  },
  // 7-10: the fifth colour, a second layer and the fourth kind.
  {
    stage: 7,
    shapeCount: 5,
    screwTarget: 15,
    maxLayer: 2,
    kindCount: 4,
    minExtent: 146,
    maxExtent: 188,
    accessibleShare: 0.71,
    overlap: 36,
    maxColorRun: 3,
    colorSkew: 0.2
  },
  // 11-15: the sixth colour and the first lopsided queue (no three boxes in a row).
  {
    stage: 11,
    shapeCount: 6,
    screwTarget: 18,
    maxLayer: 2,
    kindCount: 5,
    minExtent: 145,
    maxExtent: 192,
    accessibleShare: 0.63,
    overlap: 40,
    maxColorRun: 2,
    colorSkew: 0.28
  },
  // 16+: the whole palette. From here on the board grows in arrangement, not in colours: eight
  // plates is the first board wide enough to hold a whole box for each of the seven colours.
  {
    stage: 16,
    shapeCount: 8,
    screwTarget: 21,
    maxLayer: 2,
    kindCount: 6,
    minExtent: 160,
    maxExtent: 205,
    accessibleShare: 0.55,
    overlap: 44,
    maxColorRun: 2,
    colorSkew: 0.36
  },
  // Every plate kind in play, three layers, the first spare boxes.
  {
    stage: 24,
    shapeCount: 10,
    screwTarget: 24,
    maxLayer: 3,
    kindCount: 7,
    minExtent: 170,
    maxExtent: 220,
    accessibleShare: 0.49,
    overlap: 48,
    maxColorRun: 2,
    colorSkew: 0.44
  },
  // Deep stacks: the highest layer below the cap and the deepest required overlap.
  {
    stage: 40,
    shapeCount: 10,
    screwTarget: 27,
    maxLayer: 3,
    kindCount: 7,
    minExtent: 170,
    maxExtent: 220,
    accessibleShare: 0.43,
    overlap: 52,
    maxColorRun: 2,
    colorSkew: 0.55
  },
  // 70+: high. Capped here: past ~11 plates and ~27 screws the board stops being legible (and
  // cheap enough for Matter on a phone), so the curve flattens instead of growing forever.
  {
    stage: 70,
    shapeCount: 11,
    screwTarget: 27,
    maxLayer: 4,
    kindCount: KIND_ORDER.length,
    minExtent: 170,
    maxExtent: 220,
    accessibleShare: 0.38,
    overlap: 56,
    maxColorRun: 1,
    colorSkew: 0.68
  }
]

/**
 * Bands of the progression, used for reporting and documentation.
 *
 * The first five boundaries are the stages where a colour unlocks, so a band is exactly "the run
 * with N colours" and the report can be read colour by colour; the last two split the long tail,
 * where the palette is complete and only the arrangement keeps growing.
 */
export const STAGE_BANDS: readonly { upTo: number; label: string }[] = [
  { upTo: 3, label: 'tutorial' },
  { upTo: 6, label: 'fácil' },
  { upTo: 10, label: 'intermediária' },
  { upTo: 15, label: 'avançada' },
  { upTo: 40, label: 'elevada' },
  { upTo: Number.POSITIVE_INFINITY, label: 'máxima' }
]

/** Name of the band `stage` belongs to. */
export function stageBand (stage: number): string {
  const clamped = Math.max(1, Math.trunc(stage))

  return STAGE_BANDS.find((band) => clamped <= band.upTo)?.label ?? 'máxima'
}

/** The two anchors that surround `stage`, plus how far between them the stage sits. */
function bracket (stage: number): { from: Anchor; to: Anchor; t: number } {
  if (stage <= ANCHORS[0].stage) {
    return { from: ANCHORS[0], to: ANCHORS[0], t: 0 }
  }

  for (let i = 1; i < ANCHORS.length; i++) {
    const to = ANCHORS[i]

    if (stage <= to.stage) {
      const from = ANCHORS[i - 1]
      const width = to.stage - from.stage

      return { from, to, t: width === 0 ? 0 : (stage - from.stage) / width }
    }
  }

  const last = ANCHORS[ANCHORS.length - 1]

  return { from: last, to: last, t: 0 }
}

function lerp (from: number, to: number, t: number): number {
  return from + (to - from) * t
}

/**
 * Rounds a screw count up to a whole number of boxes.
 *
 * A box only ever takes `BOX_CAPACITY` screws, so a phase asking for eight would ship a box with
 * two empty slots and two screws with no box at all. Rounding up here keeps the target of the
 * curve and the boxes of the level the same number.
 */
export function wholeBoxes (count: number): number {
  return Math.max(BOX_CAPACITY, Math.ceil(count / BOX_CAPACITY) * BOX_CAPACITY)
}

/**
 * Difficulty of a phase.
 *
 * The stage is clamped to `[1, infinity)`; past the last anchor the curve stays flat, so a
 * player who keeps going gets more *variety* (new seeds) rather than a board so dense it stops
 * being playable.
 */
export function getDifficulty (stage: number): DifficultyConfig {
  const clamped = Math.max(1, Math.trunc(stage))
  const { from, to, t } = bracket(clamped)
  const kindCount = Math.round(lerp(from.kindCount, to.kindCount, t))
  const colorSkew = Math.round(lerp(from.colorSkew, to.colorSkew, t) * 1000) / 1000
  const colors = colorsForStage(clamped)

  return {
    stage: clamped,
    band: stageBand(clamped),
    colors,
    shapeCount: Math.round(lerp(from.shapeCount, to.shapeCount, t)),
    // The colours are a floor, not a hint: a colour only reaches the board through a whole box of
    // its screws, so the curve can never ask for fewer screws than its palette needs. Rounding is
    // the same as everywhere else, up to whole boxes.
    screwTarget: wholeBoxes(
      Math.max(colors * BOX_CAPACITY, Math.round(lerp(from.screwTarget, to.screwTarget, t)))
    ),
    maxLayer: Math.round(lerp(from.maxLayer, to.maxLayer, t)),
    kinds: KIND_ORDER.slice(0, Math.min(KIND_ORDER.length, Math.max(1, kindCount))),
    extent: {
      min: Math.round(lerp(from.minExtent, to.minExtent, t)),
      max: Math.round(lerp(from.maxExtent, to.maxExtent, t))
    },
    accessibleShare: Math.round(lerp(from.accessibleShare, to.accessibleShare, t) * 1000) / 1000,
    overlap: Math.round(lerp(from.overlap, to.overlap, t)),
    maxColorRun: Math.round(lerp(from.maxColorRun, to.maxColorRun, t)),
    colorSkew,
    // Two swaps at most: the tray holds six screws, and two barrels of waiting is already the
    // most a hand can keep track of without the board becoming bookkeeping.
    boxSwaps: Math.min(2, Math.round(colorSkew * 3))
  }
}
