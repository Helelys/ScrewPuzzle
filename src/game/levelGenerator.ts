import {
  BOX_CAPACITY,
  BOX_COLORS,
  PLAY_AREA,
  PLAY_AREA_HEIGHT,
  PLAY_AREA_WIDTH,
  SCREW
} from './constants'
import { getDifficulty } from './difficulty'
import type { DifficultyConfig } from './difficulty'
import { createRng, mixSeed, normalizeSeed } from './rng'
import type { Rng } from './rng'
import { plateOutline, radiusForExtent } from './shapeTemplates'
import type {
  LevelDefinition,
  ScrewColorId,
  ScrewSpec,
  ShapeKind,
  ShapeSpec,
  Vec2
} from './types'
import {
  isPointInOutline,
  outlineBounds,
  outlineClearance,
  screwPoint,
  shapeOutline,
  shapeWorldOutline
} from '../systems/boardRules'
import { validateLevel } from '../systems/levelValidator'
import type { ValidationResult } from '../systems/levelValidator'

/**
 * Procedural level generator.
 *
 * A phase is a `LevelDefinition` - plain data - and this module is the only place that invents
 * one. It takes a stage number (which decides the difficulty targets), a seed (which decides
 * every random choice) and returns a board that the validator has already accepted, so the scene
 * never has to think about solvability.
 *
 * The pipeline for a single attempt is:
 *
 * 1. lay the plates out with a seeded rejection sampler that keeps them inside the play area and
 *    makes them overlap (and therefore block each other);
 * 2. place the screws, spreading them as far apart as the spacing rules allow;
 * 3. colour the screws in groups of `BOX_CAPACITY` along the natural removal order and build the
 *    queue of boxes from those groups, shuffling a couple of boxes forward so their screws have
 *    to wait in the tray - the colours and the queue are the decision, not decoration;
 * 4. simulate the result with `systems/levelValidator` - a board that fails is dropped and the
 *    same seed is retried with a deterministic variation, up to `MAX_ATTEMPTS`.
 *
 * Nothing here reads a clock, a global or `Math.random`, so the same seed always rebuilds the
 * same phase - on any device.
 */

/** A plate before its screws are known: a `ShapeSpec` that has none yet. */
type PlateDraft = ShapeSpec

/** Result of one generation call. */
export interface GeneratedLevel {
  definition: LevelDefinition
  validation: ValidationResult
  /** How many attempts it took (1 = the first layout was already solvable). */
  attempts: number
  /** `true` when the safe hand-made board had to be used. */
  usedFallback: boolean
}

/**
 * Layout attempts before falling back to the safe board.
 *
 * An attempt is cheap (a few milliseconds, and only the failing seeds ever use more than two), so
 * the budget is generous: most of the early fallbacks came from seeds that gave up one or two
 * attempts short of a board that existed. Twelve keeps the worst seed well under a phone frame and
 * makes the target reachable on nearly every one of them.
 */
export const MAX_ATTEMPTS = 12

/**
 * Colourings tried on one accepted layout.
 *
 * Positions and colours are drawn from the same generator, so dyeing again is a new phase for the
 * price of one validation - and the queue is where late phases break: a board with the full palette
 * strands screws whenever its first boxes sit far from the first screws.
 */
const DYE_TRIES = 6

/** A layout that survived colouring, with the validation that accepted it. */
interface Attempt {
  definition: LevelDefinition
  validation: ValidationResult
}

/** Distinct rotations are drawn from this many evenly spaced fan angles per plate. */
const ROTATION_FANS = 24

/** Screws are never closer than this to each other, with a little slack over the hard rule. */
const SCREW_GAP = SCREW.minGap + 6

/** Air kept between a plate and the border of the play area, so its screws stay reachable. */
const BORDER_PAD = 6

/** Smallest plate the generator will ever place. */
const MIN_EXTENT = 90

/** Distance from the centre of a plate to its farthest vertex, in design pixels. */
function boundingRadius (outline: readonly Vec2[]): number {
  let radius = 0

  for (const vert of outline) {
    radius = Math.max(radius, Math.hypot(vert.x, vert.y))
  }

  return radius
}

/** `[min, max]` projection of a polygon on a unit axis, the building block of the overlap test. */
function projectOnAxis (
  outline: readonly Vec2[],
  axisX: number,
  axisY: number
): { min: number; max: number } {
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY

  for (const vert of outline) {
    const value = vert.x * axisX + vert.y * axisY

    min = Math.min(min, value)
    max = Math.max(max, value)
  }

  return { min, max }
}

/**
 * Depth of the overlap between two convex outlines, `0` when they are apart.
 *
 * This is the separating axis test, which also says *how much* the plates overlap - the
 * generator uses the depth to keep a stack readable instead of piling every plate on the same
 * spot, and the value doubles as the "these two really do block each other" signal.
 */
export function overlapDepth (a: readonly Vec2[], b: readonly Vec2[]): number {
  let depth = Number.POSITIVE_INFINITY

  for (const outline of [a, b]) {
    for (let i = 0; i < outline.length; i++) {
      const from = outline[i]
      const to = outline[(i + 1) % outline.length]
      const axisX = -(to.y - from.y)
      const axisY = to.x - from.x
      const length = Math.hypot(axisX, axisY)

      if (length === 0) {
        continue
      }

      const unitX = axisX / length
      const unitY = axisY / length
      const first = projectOnAxis(a, unitX, unitY)
      const second = projectOnAxis(b, unitX, unitY)
      const overlap = Math.min(first.max, second.max) - Math.max(first.min, second.min)

      if (overlap <= 0) {
        return 0
      }

      depth = Math.min(depth, overlap)
    }
  }

  return Number.isFinite(depth) ? depth : 0
}

/** `true` when the whole outline fits inside the play area. */
function fitsInPlayArea (outline: readonly Vec2[]): boolean {
  for (const vert of outline) {
    if (
      vert.x < PLAY_AREA.left + BORDER_PAD ||
      vert.x > PLAY_AREA.right - BORDER_PAD ||
      vert.y < PLAY_AREA.top + BORDER_PAD ||
      vert.y > PLAY_AREA.bottom - BORDER_PAD
    ) {
      return false
    }
  }

  return true
}

/** A rotation snapped to a 24-step fan, so plates look deliberately tilted rather than noisy. */
function pickRotation (rng: Rng): number {
  const step = (Math.PI * 2) / ROTATION_FANS

  return rng.int(0, ROTATION_FANS - 1) * step
}

/**
 * Layer of the plate that sits in `slot` of the shuffled build order.
 *
 * Round-robin over the slots spreads the plates across the layers instead of leaving one layer
 * empty, and the number of layers only grows with the stage (see `getDifficulty`).
 */
function pickLayer (slot: number, shapeCount: number, maxLayer: number): number {
  const layers = Math.max(1, Math.min(maxLayer + 1, Math.ceil(shapeCount / 2)))

  return slot % layers
}

/** Centre samples tried per plate before the layout attempt is abandoned. */
const SPOT_TRIES = 90

/** How far apart two plates of the same layer keep their centres (share of their radii). */
const SAME_LAYER_SPREAD = 0.62

/** How far apart two plates of different layers keep their centres (share of their radii). */
const CROSS_LAYER_SPREAD = 0.2

/** Samples a centre that keeps the whole plate inside the play area. */
function sampleCentre (rng: Rng, radius: number): Vec2 {
  const inset = radius + BORDER_PAD

  return {
    x: rng.range(PLAY_AREA.left + inset, PLAY_AREA.right - inset),
    y: rng.range(PLAY_AREA.top + inset, PLAY_AREA.bottom - inset)
  }
}

/**
 * Where to put the next plate.
 *
 * Rejection sampling over the play area, with three rules:
 *
 * - the whole outline has to stay inside the play area;
 * - plates of the same layer keep their distance, so the board stays readable, and no two plates
 *   share a centre;
 * - a plate on top of others has to overlap something below it by at least `minOverlap` pixels -
 *   the `difficulty.overlap` of the phase - which is what turns `layer` into a real blocking game
 *   and what buries part of the screws of the layer below.
 *
 * `strict` asks for an overlap with the immediately lower layer; the relaxed pass accepts an
 * overlap with any lower plate, which is the escape hatch when a layer is unusually small.
 */
function findSpot (
  rng: Rng,
  outline: readonly Vec2[],
  radius: number,
  layer: number,
  minOverlap: number,
  placed: readonly PlateDraft[],
  strict: boolean
): Vec2 | null {
  for (let attempt = 0; attempt < SPOT_TRIES; attempt++) {
    const centre = sampleCentre(rng, radius)
    const candidate = outline.map((vert) => ({ x: vert.x + centre.x, y: vert.y + centre.y }))

    if (!fitsInPlayArea(candidate)) {
      continue
    }

    let blockedByRule = false
    let overlapsBelow = layer === 0

    for (const other of placed) {
      const otherOutline = shapeWorldOutline(other)
      // Local outline on purpose: `boundingRadius` measures from the centre of the shape, and a
      // world outline would report the distance to the screen origin instead of the plate size.
      const otherRadius = boundingRadius(shapeOutline(other))
      const distance = Math.hypot(other.x - centre.x, other.y - centre.y)
      const reach = radius + otherRadius
      const spread = other.layer === layer ? SAME_LAYER_SPREAD : CROSS_LAYER_SPREAD

      if (distance < reach * spread) {
        blockedByRule = true
        break
      }

      const counts = strict ? other.layer === layer - 1 : other.layer < layer

      if (layer > 0 && counts && overlapDepth(candidate, otherOutline) >= minOverlap) {
        overlapsBelow = true
      }
    }

    if (!blockedByRule && overlapsBelow) {
      return centre
    }
  }

  return null
}

/**
 * Places every plate of the attempt.
 *
 * The plates are walked in build order and each one is checked against the plates already down.
 * `pickLayer` hands out layers round-robin, so by the time a plate of layer `L` is placed there
 * is always at least one plate of layer `L - 1` already on the board - which is exactly what the
 * strict overlap rule needs. Returns `null` when the sampler cannot find room for the whole
 * board; the caller then retries with a different seed variation.
 */
function layoutPlates (rng: Rng, difficulty: DifficultyConfig): PlateDraft[] | null {
  const kinds = rng.shuffle(difficulty.kinds)
  const drafts: PlateDraft[] = []

  for (let index = 0; index < difficulty.shapeCount; index++) {
    const kind = kinds[index % kinds.length]
    const extent = Math.max(
      MIN_EXTENT,
      Math.round(rng.range(difficulty.extent.min, difficulty.extent.max))
    )
    const radius = radiusForExtent(kind, extent)
    const rotation = pickRotation(rng)
    const layer = pickLayer(index, difficulty.shapeCount, difficulty.maxLayer)
    const outline = plateOutline(kind, radius, rotation)
    const spot =
      findSpot(rng, outline, radius, layer, difficulty.overlap, drafts, true) ??
      findSpot(rng, outline, radius, layer, difficulty.overlap, drafts, false)

    if (spot === null) {
      return null
    }

    drafts.push({
      id: `${kind}-${index}`,
      kind,
      color: rng.pick(BOX_COLORS),
      radius,
      rotation,
      x: Math.round(spot.x * 10) / 10,
      y: Math.round(spot.y * 10) / 10,
      layer,
      screws: []
    })
  }

  return drafts
}

/** Candidates a plate can offer, already respecting the edge clearance of the screws. */
function screwCandidates (rng: Rng, plate: PlateDraft): ScrewSpec[] {
  const outline = shapeOutline(plate)
  const box = outlineBounds(outline)
  // Fine grid on purpose: a coarse one leaves too few legal spots on a small plate, and the
  // separation rule then cannot reach the screw target at all.
  const step = SCREW_GAP / 3
  const candidates: ScrewSpec[] = []
  const offsetX = rng.range(0, step)
  const offsetY = rng.range(0, step)

  const firstX = box.minX + SCREW.edgeClearance + offsetX
  const firstY = box.minY + SCREW.edgeClearance + offsetY

  for (let localX = firstX; localX <= box.maxX - SCREW.edgeClearance; localX += step) {
    for (let localY = firstY; localY <= box.maxY - SCREW.edgeClearance; localY += step) {
      const point = { x: localX, y: localY }

      if (!isPointInOutline(point, outline)) {
        continue
      }

      if (outlineClearance(point, outline) < SCREW.edgeClearance) {
        continue
      }

      candidates.push({ u: localX / plate.radius, v: localY / plate.radius, color: 'yellow' })
    }
  }

  return rng.shuffle(candidates)
}

/**
 * Takes the next screw for a plate out of its candidate pool.
 *
 * The whole pool is scored - not just its head - because a shuffled head can be entirely too
 * close to the screws already placed and would report a false "no room left". The candidate that
 * ends up farthest from every screw already on the board wins, which is what spreads the screws
 * over the plate instead of building a cluster; anything closer than {@link SCREW_GAP} to an
 * existing screw is refused, so no two tap areas ever overlap, whichever plates they belong to.
 */
function takeCandidate (
  pool: ScrewSpec[],
  plate: PlateDraft,
  placed: readonly Vec2[]
): ScrewSpec | null {
  let bestIndex = -1
  let bestScore = 0

  for (let i = 0; i < pool.length; i++) {
    const point = screwPoint(plate, pool[i])

    let nearest = Number.POSITIVE_INFINITY

    for (const other of placed) {
      nearest = Math.min(nearest, Math.hypot(other.x - point.x, other.y - point.y))
    }

    if (nearest < SCREW_GAP) {
      continue
    }

    if (nearest > bestScore) {
      bestScore = nearest
      bestIndex = i
    }
  }

  if (bestIndex < 0) {
    return null
  }

  return pool.splice(bestIndex, 1)[0]
}

/**
 * Spreads the screws over the plates.
 *
 * Every plate gets one first - a plate without a single screw would never come off the board -
 * and the remaining screws are dealt round after round, so the density grows evenly instead of
 * filling one plate at a time. Returns `null` when the board simply cannot hold the target.
 */
function placeScrews (rng: Rng, plates: PlateDraft[], target: number): PlateDraft[] | null {
  const pools = plates.map((plate) => screwCandidates(rng, plate))

  if (pools.some((pool) => pool.length === 0)) {
    return null
  }

  const placed: Vec2[] = []
  const chosen: ScrewSpec[][] = plates.map(() => [])
  const maxPerPlate = Math.max(1, Math.ceil(target / plates.length) + 1)

  const take = (index: number): boolean => {
    const screw = takeCandidate(pools[index], plates[index], placed)

    if (screw === null) {
      return false
    }

    chosen[index].push(screw)
    placed.push(screwPoint(plates[index], screw))

    return true
  }

  for (const index of rng.shuffle(plates.map((_, position) => position))) {
    if (!take(index)) {
      return null
    }
  }

  let total = plates.length
  let progress = true

  while (total < target && progress) {
    progress = false

    for (const index of rng.shuffle(plates.map((_, position) => position))) {
      if (total >= target) {
        break
      }

      if (chosen[index].length >= maxPerPlate) {
        continue
      }

      if (take(index)) {
        total += 1
        progress = true
      }
    }
  }

  return plates.map((plate, index) => ({ ...plate, screws: chosen[index] }))
}

/** Position of one screw in the flattened list the validator walks. */
interface ScrewSlot {
  shape: number
  screw: number
}

/**
 * Colour of a screw before the board is coloured for real.
 *
 * The first pass only needs to know *which* screws block which - and colours never change that - so
 * every screw is painted the same and the pass finds the natural removal order of the layout.
 */
const PLACEHOLDER_COLOR: ScrewColorId = 'yellow'

/** Boxes needed for `count` screws of {@link PLACEHOLDER_COLOR}, so the first pass has a queue. */
function placeholderBoxes (count: number): ScrewColorId[] {
  return Array.from({ length: Math.ceil(count / BOX_CAPACITY) }, () => PLACEHOLDER_COLOR)
}

/**
 * Which colour each block of the queue belongs to, in the order the board is dismantled.
 *
 * The palette of the phase is the first `difficulty.colors` entries of {@link BOX_COLORS} - the
 * colours the progression has already unlocked - and every one of them is used, because a colour
 * that unlocked has to be on the board for the phase to really play with it. The shuffle only
 * decides *which* block takes which colour, so two phases with the same palette still never read
 * the same.
 *
 * Three rules and one bias:
 *
 * - the queue is made of *blocks* of `BOX_CAPACITY` screws, so every colour always has a whole
 *   number of boxes - a box can never end the phase with empty slots;
 * - never put more than `maxColorRun` boxes of the same colour in a row, so the player cannot fill
 *   the tray on autopilot;
 * - a block goes to the colour with the fewest boxes so far, which keeps the counts even, and with
 *   probability `colorSkew` to a random colour instead - that is what makes late phases' queue
 *   lopsided and their tray pressure less predictable.
 *
 * There are always at least as many blocks as colours (the screw target of the curve guarantees
 * it), so the count of a colour is its share of the queue, never a colour left out.
 */
function pickBlockColors (rng: Rng, difficulty: DifficultyConfig, blocks: number): ScrewColorId[] {
  const unlocked = BOX_COLORS.slice(0, Math.max(1, Math.min(BOX_COLORS.length, difficulty.colors)))
  const palette = rng.shuffle(unlocked).slice(0, Math.max(1, Math.min(blocks, unlocked.length)))
  const counts = new Map<ScrewColorId, number>(palette.map((color) => [color, 1]))

  for (let left = blocks - palette.length; left > 0; left--) {
    const color = rng.chance(difficulty.colorSkew)
      ? rng.pick(palette)
      : palette.reduce((fewest, other) =>
          (counts.get(other) ?? 0) < (counts.get(fewest) ?? 0) ? other : fewest
        )

    counts.set(color, (counts.get(color) ?? 0) + 1)
  }

  const pool: ScrewColorId[] = []

  counts.forEach((count, color) => {
    for (let index = 0; index < count; index++) {
      pool.push(color)
    }
  })

  return orderBlocks(rng, pool, Math.max(1, difficulty.maxColorRun))
}

/**
 * Arranges the boxes of the queue so no colour repeats more than `maxRun` times in a row.
 *
 * When the run limit would forbid every colour the limit yields, because a queue that cannot be
 * finished is worse than a repeat; when several colours are allowed, the one with the most boxes
 * left wins, so the tail of the queue never gets stuck with a colour that may not repeat.
 */
function orderBlocks (rng: Rng, pool: readonly ScrewColorId[], maxRun: number): ScrewColorId[] {
  const left = [...pool]
  const ordered: ScrewColorId[] = []

  let previous: ScrewColorId | null = null
  let run = 0

  while (left.length > 0) {
    const available = [...new Set(left)]
    const allowed = available.filter((color) => !(color === previous && run >= maxRun))
    const choices = allowed.length > 0 ? allowed : available

    let best = rng.pick(choices)

    for (const color of choices) {
      if (left.filter((item) => item === color).length > left.filter((item) => item === best).length) {
        best = color
      }
    }

    ordered.push(best)
    left.splice(left.indexOf(best), 1)
    run = best === previous ? run + 1 : 1
    previous = best
  }

  return ordered
}

/**
 * Moves boxes around in the queue without touching the board.
 *
 * The screws keep the colours of the order they are dismantled in, and only the reveal queue is
 * reordered, so a box can appear *after* its screws. Those screws then wait in the tray - the only
 * source of tray pressure in the game, and the reason a phase is a puzzle instead of a list.
 *
 * The swapped boxes are kept two or three places apart: only two boxes are on screen at a time, so
 * a short gap makes the displaced screws wait for exactly one box, which is at most
 * `BOX_CAPACITY` waiting screws - half the tray. Swapping boxes of the same colour would do
 * nothing, so those pairs are skipped.
 */
function swapBoxes (rng: Rng, queue: readonly ScrewColorId[], swaps: number): ScrewColorId[] {
  const result = [...queue]

  for (let swap = 0; swap < swaps; swap++) {
    const spots: number[] = []

    for (let index = 0; index + 2 < result.length; index++) {
      if (result[index] !== result[index + 2]) {
        spots.push(index)
      }
    }

    if (spots.length === 0) {
      break
    }

    const from = rng.pick(spots)
    const to = from + rng.int(2, Math.min(3, result.length - 1 - from))
    const color = result[from]

    result[from] = result[to]
    result[to] = color
  }

  return result
}

/** A board after colouring: the plates with their colours and the queue of boxes. */
interface ColoredBoard {
  plates: PlateDraft[]
  boxes: ScrewColorId[]
}

/**
 * Colours the screws following the natural removal order.
 *
 * Colouring in play order - rather than by plate or by position - is what makes the boxes a
 * decision: the player has to choose between exposing the next plate and keeping a box from
 * filling up, instead of finding a tidy pattern of colours baked into the layout. The screws are
 * grouped in threes along that order and each group shares a box, so every colour always has a
 * whole number of boxes; the queue then shuffles some of those boxes forward, which is what sends
 * screws to wait in the tray.
 */
function colorScrews (
  rng: Rng,
  plates: readonly PlateDraft[],
  order: readonly number[],
  difficulty: DifficultyConfig
): ColoredBoard {
  const slots: ScrewSlot[] = []

  plates.forEach((plate, shape) => {
    plate.screws.forEach((_, screw) => {
      slots.push({ shape, screw })
    })
  })

  // The preview should always cover the whole board; the identity order keeps this total when a
  // level is built by hand and its order is short.
  const sequence = order.length === slots.length ? order : slots.map((_, index) => index)
  const blocks = pickBlockColors(rng, difficulty, Math.ceil(sequence.length / BOX_CAPACITY))
  const colors: (ScrewColorId | null)[][] = plates.map((plate) => plate.screws.map(() => null))

  sequence.forEach((position, step) => {
    const slot = slots[position]

    if (slot !== undefined) {
      colors[slot.shape][slot.screw] = blocks[Math.floor(step / BOX_CAPACITY)]
    }
  })

  return {
    plates: plates.map((plate, shape) => ({
      ...plate,
      screws: plate.screws.map((screw, index) => ({
        ...screw,
        color: colors[shape][index] ?? rng.pick(BOX_COLORS)
      }))
    })),
    boxes: swapBoxes(rng, blocks, difficulty.boxSwaps)
  }
}

/**
 * Plates in drawing order, lowest layer first.
 *
 * Two things depend on this order: the scene draws the plates in it, and the validator numbers every
 * screw in it and lets a later plate own the tap areas it covers. The generator therefore sorts once,
 * *before* the preview, so the removal order the preview finds refers to the same indices the
 * finished level uses - and can be handed straight back to the validator.
 */
function byLayer (plates: readonly PlateDraft[]): PlateDraft[] {
  return [...plates].sort((left, right) => left.layer - right.layer)
}

/**
 * Takes screws off the board until only whole boxes are left.
 *
 * The target is always a multiple of `BOX_CAPACITY`, but the packing can fall short by a screw or
 * two, and a leftover screw could never fill a box. The screw is taken from the plate with the
 * most of them, so no plate is ever left empty - every plate has to keep at least one screw or it
 * would never come off the board.
 */
function trimToBoxes (plates: readonly PlateDraft[]): PlateDraft[] {
  const total = plates.reduce((sum, plate) => sum + plate.screws.length, 0)
  const extra = total % BOX_CAPACITY
  const trimmed = plates.map((plate) => ({ ...plate, screws: [...plate.screws] }))

  if (extra === 0) {
    return trimmed
  }

  const busiest = trimmed
    .map((plate, index) => ({ index, count: plate.screws.length }))
    .sort((left, right) => right.count - left.count || left.index - right.index)
    .map((entry) => entry.index)

  for (let drop = 0; drop < extra; drop++) {
    const target = busiest.find((index) => trimmed[index].screws.length > 1)

    if (target === undefined) {
      break
    }

    trimmed[target].screws.pop()
  }

  return trimmed
}

/**
 * One full generation attempt: layout, screws, colours, self-check.
 *
 * Returns `null` for anything the validator would reject, so the caller can move on to the next
 * variation without ever building a scene around a bad board. The accepted board comes back with
 * the validation that accepted it, so the caller never has to run the walk twice.
 */
function buildAttempt (stage: number, seed: number, attempt: number): Attempt | null {
  const difficulty = getDifficulty(stage)
  const rng = createRng(mixSeed(seed, attempt))
  const layout = layoutPlates(rng, difficulty)

  if (layout === null) {
    return null
  }

  const packed = placeScrews(rng, layout, difficulty.screwTarget)

  if (packed === null) {
    return null
  }

  const withScrews = byLayer(trimToBoxes(packed))
  const total = withScrews.reduce((sum, plate) => sum + plate.screws.length, 0)
  // The floor a board has to reach: every plate with a screw, the tolerance of the curve, and a
  // whole box for each colour of the palette. A colour only reaches the board through a box of its
  // screws, so a board that came up short is not a phase with fewer colours - it is a broken phase.
  const floor = Math.max(
    withScrews.length,
    difficulty.colors * BOX_CAPACITY,
    Math.ceil(difficulty.screwTarget * 0.8)
  )

  if (total < floor) {
    return null
  }

  // A first pass with placeholder colours teaches the natural removal order; colours do not
  // change what blocks what, and boxes of a single colour never fill the tray, so what the walk
  // sees is the pure blocking order of the layout - exactly the order the real colours follow.
  // The preview also runs the structural checks and the box checks, which is why a layout that
  // breaks one of them (screw outside its plate, two screws on one tap area, a colour that does
  // not fill whole boxes) is dropped before it is coloured.
  const preview = validateLevel({
    stage,
    seed,
    shapes: withScrews,
    boxes: placeholderBoxes(total)
  })

  if (!preview.solvable) {
    return null
  }

  // The layout is what costs time, so an unlucky colouring does not throw it away: the screws keep
  // their positions and only the colours and the queue are drawn again. This is what makes the
  // seven-colour phases reachable - with seven boxes over three screws each, a queue drawn at random
  // can strand more than `TRAY_CAPACITY` screws at once, and a single colouring that did used to
  // cost a whole layout.
  //
  // The colouring follows `preview.removalOrder`, so that order is known to be playable and is
  // handed to the validator as `preferredOrder`. Otherwise the walk would have to *rediscover* an
  // order of its own on every dye, and on a full palette a good order is rare enough that most
  // re-dyes would be thrown away.
  for (let dye = 0; dye < DYE_TRIES; dye++) {
    const coloured = colorScrews(rng, withScrews, preview.removalOrder, difficulty)
    const definition: LevelDefinition = {
      stage,
      seed,
      shapes: byLayer(coloured.plates),
      boxes: coloured.boxes
    }
    const validation = validateLevel(definition, { preferredOrder: preview.removalOrder })

    if (validation.solvable) {
      return { definition, validation }
    }
  }

  return null
}

/** Plate kinds the fallback uses: simple, convex and easy to read. */
const FALLBACK_KINDS: readonly ShapeKind[] = ['rect', 'square', 'hexagon']

/**
 * Plates of the safe board: the smallest board that can be *legal*.
 *
 * Every plate has to keep at least one screw (a bare plate would never come off the board) and a
 * colour has to fill whole boxes, so the screw count has to be a multiple of `BOX_CAPACITY`.
 * Below three plates the board could not reach three screws without leaving a plate bare.
 */
const FALLBACK_MIN_PLATES = 3

/**
 * Most plates the safe board uses.
 *
 * The fallback has to show the palette of its phase - a phase of last resort that played with two
 * colours would break the progression - and a colour needs a whole box of screws on a plate. Seven
 * plates of three screws is the board that covers the full palette and still fits in two rows of a
 * size that can hold them.
 */
const FALLBACK_MAX_PLATES = 7

/**
 * Smallest extent of a fallback plate, in design pixels.
 *
 * Two rules meet here. The screw sampler walks a grid of about `SCREW_GAP / 3` pixels and refuses
 * any point closer than `SCREW.edgeClearance` to the outline, so a plate under ~100px across can
 * end up with no legal screw spot at all - and a plate without a screw blocks the board forever.
 * On top of that, the fallback has to hold a whole box (three screws) per plate to cover the
 * palette of its phase, and the separation rule only allows that from ~150px on: a `rect` reaches
 * two screws at 150 and four at 180, while every other simple kind reaches four. 170 is the size
 * where the widest range of kinds clears three screws with room to spare.
 */
const FALLBACK_MIN_EXTENT = 170

/** A safe board the fallback can build: how many plates, how big, how much they lean. */
interface FallbackPlan {
  plates: number
  extent: number
  overlap: number
}

/**
 * Grid a safe board of `count` plates uses: the one whose cells are the squarest.
 *
 * The play area is portrait, so seven plates become two columns of four cells instead of a row of
 * slivers - and a bigger cell is a bigger plate, which is the only thing that lets the board of
 * last resort hold a whole palette of screws at `SCREW.minGap` apart.
 */
function fallbackGrid (count: number): { columns: number; rows: number } {
  let best = { columns: count, rows: 1 }
  let bestCell = 0

  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns)
    const cell = Math.min(PLAY_AREA_WIDTH / columns, PLAY_AREA_HEIGHT / rows)

    if (cell > bestCell) {
      bestCell = cell
      best = { columns, rows }
    }
  }

  return best
}

/**
 * Boards the safe path tries, most phase-like first.
 *
 * One plate per colour is the board that reads like a real phase, so it comes first; after it,
 * fewer and bigger plates. A colour does not own a plate - the palette only needs a whole box of
 * screws somewhere on the board - so a smaller board that fits the same screws is just as valid,
 * and on a phone-sized play area it is often the only one that packs the 21 screws of a full
 * palette.
 */
function fallbackPlans (stage: number): FallbackPlan[] {
  const difficulty = getDifficulty(stage)
  const widest = Math.min(
    FALLBACK_MAX_PLATES,
    Math.max(FALLBACK_MIN_PLATES, difficulty.colors)
  )
  const plans: FallbackPlan[] = []

  for (let plates = widest; plates >= FALLBACK_MIN_PLATES; plates--) {
    const { columns, rows } = fallbackGrid(plates)
    // A plate may spill a little out of its cell - that lean is the blocking of the safe board -
    // but not far enough to steal the screw spots of the plate next to it.
    const cap = Math.min(PLAY_AREA_WIDTH / columns, PLAY_AREA_HEIGHT / rows) / 1.55
    const sizes = [
      ...new Set(
        [difficulty.extent.max, 220, 200, FALLBACK_MIN_EXTENT].map((extent) =>
          Math.round(Math.min(extent, cap))
        )
      )
    ]

    for (const extent of sizes) {
      for (const overlap of [0.35, 0]) {
        plans.push({ plates, extent, overlap })
      }
    }
  }

  return plans
}

/**
 * Keeps a plate centre far enough from a border that the whole outline stays inside.
 *
 * No template reaches farther than `extent` from its centre (that is how `radiusForExtent`
 * picks the radius), so clamping the centre by `extent` is enough for every kind - and it makes
 * the fallback board safe even when the cell math would put the last plate half outside.
 */
function clampCentre (value: number, extent: number, min: number, max: number): number {
  return Math.min(max - extent, Math.max(min + extent, value))
}

/**
 * The safe board for one plan: hand-made layout, no rejection sampling.
 *
 * The board has `plan.plates` plates in the squarest grid the play area allows, each `plan.extent`
 * across, and gives it a whole box of screws per colour of the phase - so the palette of a board
 * of last resort is the same palette of the real phase, and the progression never quietly
 * disappears.
 *
 * Inside a cell the layout is fixed. When `plan.overlap` is above zero every second plate is pulled
 * towards its neighbour and put one layer up, which gives the fallback a little of the real game's
 * blocking without ever risking an unsolvable board - and the result is validated like any other
 * phase.
 *
 * Returns `null` when even this board does not pass, so the caller can try the next plan.
 */
function fallbackBoard (stage: number, seed: number, plan: FallbackPlan): Attempt | null {
  const difficulty = getDifficulty(stage)
  const count = plan.plates
  const { columns, rows } = fallbackGrid(count)
  const cellWidth = PLAY_AREA_WIDTH / columns
  const cellHeight = PLAY_AREA_HEIGHT / rows
  const extent = plan.extent
  const overlap = plan.overlap
  const plates: PlateDraft[] = []

  for (let index = 0; index < count; index++) {
    const row = Math.floor(index / columns)
    const step = index % columns
    // Alternate rows run right to left, so the plate an odd one leans on is always its own
    // neighbour inside the row.
    const column = row % 2 === 1 ? columns - 1 - step : step
    const layer = overlap > 0 ? index % 2 : 0
    const cellX = PLAY_AREA.left + cellWidth * (column + 0.5)
    const cellY = PLAY_AREA.top + cellHeight * (row + 0.5)
    const below = plates[index - 1]
    const leans = overlap > 0 && layer === 1 && below !== undefined
    const centreX = leans ? below.x + (cellX - below.x) * (1 - overlap) : cellX
    const centreY =
      (leans ? below.y + (cellY - below.y) * (1 - overlap) : cellY) +
      (layer === 0 ? -extent * 0.1 : extent * 0.2)

    plates.push({
      id: `fallback-${index}`,
      kind: FALLBACK_KINDS[index % FALLBACK_KINDS.length],
      color: BOX_COLORS[index % BOX_COLORS.length],
      radius: radiusForExtent(FALLBACK_KINDS[index % FALLBACK_KINDS.length], extent),
      rotation: 0,
      x: clampCentre(centreX, extent, PLAY_AREA.left, PLAY_AREA.right),
      y: clampCentre(centreY, extent, PLAY_AREA.top, PLAY_AREA.bottom),
      layer,
      screws: []
    })
  }

  const rng = createRng(mixSeed(seed, 0xfa11))
  // The palette of the phase is the goal, exactly: one box per colour and nothing to trim. A board
  // of last resort earns its keep by being *possible*, not by being generous.
  const goal = difficulty.colors * BOX_CAPACITY
  // Screws are packed on the plates as the scene will draw them, so the removal order below refers
  // to the indices of the finished level.
  const packed = trimToBoxes(
    placeScrews(rng, byLayer(plates), goal) ??
      byLayer(plates).map((plate) => ({ ...plate, screws: [{ u: 0, v: 0, color: PLACEHOLDER_COLOR }] }))
  )
  const total = packed.reduce((sum, plate) => sum + plate.screws.length, 0)

  // The palette of the phase has to be on the board, so a board that came up short of one box per
  // colour is not a smaller phase - it is a broken one.
  if (total < difficulty.colors * BOX_CAPACITY) {
    return null
  }

  const preview = validateLevel({ stage, seed, shapes: packed, boxes: placeholderBoxes(total) })

  if (!preview.solvable) {
    return null
  }

  // Coloured exactly like a generated phase, except that the queue stays in the order the board is
  // dismantled (`boxSwaps: 0`): the board of last resort must never need the tray. That also means
  // `preview.removalOrder` is playable with the real colours, so it is offered to the validator
  // instead of making the walk gamble on finding another one.
  const coloured = colorScrews(rng, packed, preview.removalOrder, { ...difficulty, boxSwaps: 0 })

  // Same contract as the generated boards: the plates arrive in layer order, so the scene can
  // draw them in a single pass.
  const definition: LevelDefinition = {
    stage,
    seed,
    shapes: byLayer(coloured.plates),
    boxes: coloured.boxes
  }
  const validation = validateLevel(definition, { preferredOrder: preview.removalOrder })

  if (!validation.solvable) {
    return null
  }

  return { definition, validation }
}

/**
 * The safe board for `stage`, already validated.
 *
 * Nothing in the normal path needs it: it exists so a phase can always be played, even if a
 * platform quirk or a future tuning change made every random layout fail. It is exported because
 * it is the board of last resort - the specs prove it is valid for every stage, and the scene
 * never has to care where a level came from.
 */
export function generateFallbackLevel (stage: number, seed: number): GeneratedLevel {
  const safeStage = Math.max(1, Math.trunc(stage))
  const safeSeed = normalizeSeed(seed)

  for (const plan of fallbackPlans(safeStage)) {
    const built = fallbackBoard(safeStage, safeSeed, plan)

    if (built === null) {
      continue
    }

    return {
      definition: built.definition,
      validation: built.validation,
      attempts: MAX_ATTEMPTS,
      usedFallback: true
    }
  }

  throw new Error(`nenhuma fase reserva vÃ¡lida para a fase ${safeStage} (seed ${safeSeed})`)
}

/**
 * Builds the phase for `stage` from `seed`.
 *
 * Up to {@link MAX_ATTEMPTS} layouts are tried, each one a deterministic variation of the same
 * seed, and only a board the validator accepts is returned. If even the last attempt fails, the
 * hand-made fallback takes over - the caller always gets a phase that can actually be finished.
 */
export function generateLevel (stage: number, seed: number): GeneratedLevel {
  const safeStage = Math.max(1, Math.trunc(stage))
  const safeSeed = normalizeSeed(seed)

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const built = buildAttempt(safeStage, safeSeed, attempt)

    if (built === null) {
      continue
    }

    return {
      definition: built.definition,
      validation: built.validation,
      attempts: attempt + 1,
      usedFallback: false
    }
  }

  return generateFallbackLevel(safeStage, safeSeed)
}

/** Convenience wrapper for callers that only need the data. */
export function generateLevelDefinition (stage: number, seed: number): LevelDefinition {
  return generateLevel(stage, seed).definition
}

