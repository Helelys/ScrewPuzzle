import { BOX_CAPACITY, BOX_COLORS, SCREW, TRAY_CAPACITY } from '../game/constants'
import type { LevelDefinition, ScrewColorId, Vec2 } from '../game/types'
import { coversScrew, isInFront, polygonCoversCircle, SCREW_HEAD_RADIUS } from './accessibility'
import type { BlockingScrew } from './accessibility'
import {
  isPointInOutline,
  outlineClearance,
  screwOrder,
  screwPoint,
  shapeOutline,
  toBlockingShape
} from './boardRules'
import {
  boxAccepts,
  completeBox,
  createStorage,
  drainTray,
  requiredBoxes,
  reserveTraySlot,
  trayHasSpace,
  trayUsage
} from './storage'
import type { StorageState } from './storage'

/**
 * Solvability check for a level definition.
 *
 * The validator plays the level head-less, with the very same rules the scene enforces:
 *
 * - a screw can only be removed while it is completely accessible: no plate on a higher layer
 *   covers any part of its head and no screw drawn in front of it owns its tap point
 *   (`systems/accessibility`, shared with the game);
 * - removing the last screw of a plate takes that plate off the board, so it stops blocking;
 * - the removed screw goes to a hole of the six-hole tray, and from there to a visible box
 *   painted with its own colour; a full box completes, leaves the row and hands its place over
 *   to the next box of the level queue;
 * - a screw whose colour has no box on screen waits in the tray - nothing is ever discarded,
 *   it is stored until a box of its colour appears;
 * - a move that finds all six tray holes taken loses the phase (`tray-full`).
 *
 * Why the walk branches now. With a fixed row of four boxes the greedy simulation was enough:
 * removing a screw only ever *unblocks* other screws, so any order ended up clearing the board.
 * A box queue breaks that argument, because taking a screw whose box is not on screen costs a
 * tray hole - two orders of the same screws can now end in "clear" and in "tray full". The walk
 * below is therefore a depth-first search over the *sets* of removed screws, which stay small
 * (one integer) and which are memoised once they are known to fail.
 *
 * The walk plays the real storage - `systems/storage`, the module the scene runs - so it is exact
 * rather than optimistic: a branch that would overflow the tray simply does not exist. It prefers
 * the screws a box on screen already paints, which is the order a player takes, so the first
 * branch is the answer in practically every generated phase and `maxNodes` makes sure the search
 * always ends.
 */

/** One screw of the level, flattened out of its plate. */
export interface LevelScrew extends BlockingScrew {
  /** Position in the flattened list, also the id used by {@link ValidationResult.removalOrder}. */
  index: number
  shapeIndex: number
  /** World centre of the screw. */
  point: Vec2
  color: ScrewColorId
  /** Layer of the plate it is screwed into. */
  layer: number
  /** Position in the draw order of the board (`screwOrder`). */
  order: number
}

/** How the simulation ended. */
export type ValidationReason = 'cleared' | 'dead-end' | 'tray-full' | 'step-budget'

export interface ValidationResult {
  /** `true` only when the board is clear *and* free of structural problems. */
  solvable: boolean
  reason: ValidationReason
  totalScrews: number
  removedScrews: number
  /** Screws the player can reach on the first move, ignoring the tray. */
  accessibleAtStart: number
  /** A concrete winning order, referencing {@link LevelScrew.index}. */
  removalOrder: readonly number[]
  /** Boxes the phase declares, one per group of `BOX_CAPACITY` screws of a colour. */
  boxesNeeded: number
  /** Most screws the winning sequence keeps waiting in the tray at the same time. */
  peakTrayUsage: number
  /** Structural problems (empty plate, screw off its plate, colour without a box...). */
  problems: readonly string[]
}

/** Knobs of the simulation; the defaults are the rules of the game. */
export interface ValidationOptions {
  /**
   * Ceiling of search nodes.
   *
   * The walk is exponential in the worst case, and a phase is worth nothing if it makes the
   * game stutter while generating it. The default (`200 * screws`, never less than 2000) is far
   * above what a solvable board needs - a board that hits it is reported as `step-budget` and
   * rejected, which keeps the generator honest.
   */
  maxNodes?: number
  /**
   * Order the caller already believes is playable, referencing {@link LevelScrew.index}.
   *
   * The generator knows a dismantling order before it colours the board - it builds the plates
   * top-down - so it can hand that order over instead of letting the walk discover one. The order
   * is played first, under the same blocking rules and the same tray as the rest of the game, and
   * only if it fails does the walk run. A caller that has no preferred order simply omits it.
   */
  preferredOrder?: readonly number[]
}

/** Screws whose centres are closer than this put two tap areas under the same finger. */
const MIN_GAP = SCREW.minGap

/** Screws have to keep their head (plus rim) inside their plate. */
const MIN_CLEARANCE = SCREW.edgeClearance

/**
 * Most screws the walk can handle.
 *
 * The set of removed screws lives in one integer (`1 << index`), so a board with more screws
 * than this cannot be simulated with the fast paths - and a phase that big would not fit the
 * screen anyway.
 */
export const MAX_SEARCH_SCREWS = 30

/** Flattens the screws of a level into one list, in a stable order. */
export function collectScrews (level: LevelDefinition): LevelScrew[] {
  const screws: LevelScrew[] = []

  level.shapes.forEach((shape, shapeIndex) => {
    shape.screws.forEach((screw, screwIndex) => {
      const point = screwPoint(shape, screw)

      screws.push({
        index: screws.length,
        shapeIndex,
        point,
        color: screw.color,
        layer: shape.layer,
        order: screwOrder(shapeIndex, screwIndex)
      })
    })
  })

  return screws
}

/** A record with every colour of the palette at zero. */
function emptyCounts (): Record<ScrewColorId, number> {
  const counts = {} as Record<ScrewColorId, number>

  for (const color of BOX_COLORS) {
    counts[color] = 0
  }

  return counts
}

/** How many screws of each colour the level has; every colour of the palette is present. */
export function countScrews (screws: readonly LevelScrew[]): Record<ScrewColorId, number> {
  const counts = emptyCounts()

  for (const screw of screws) {
    counts[screw.color] = (counts[screw.color] ?? 0) + 1
  }

  return counts
}

/**
 * Who hides whom, precomputed once, as bitsets.
 *
 * `screws` holds the screws drawn in front of one screw that own its tap point, `plates` holds
 * every screw of every plate that covers part of its head. Both are masks over
 * {@link LevelScrew.index}, which turns the whole accessibility rule into two integer ANDs per
 * screw and move - the difference between a walk of a few hundred states and one of a few
 * thousand. A plate is part of the mask by its screws: the moment its last screw is gone the
 * plate is released and the mask clears itself, exactly like `BoardShape.blocksScrews`.
 *
 * The plate test uses the real geometry (`polygonCoversCircle`): a plate blocks a screw when it
 * covers *any* part of the head, not only its centre.
 */
interface Cover {
  screws: number
  plates: number
}

function buildCovers (level: LevelDefinition, screws: readonly LevelScrew[]): Cover[] {
  const covers: Cover[] = screws.map(() => ({ screws: 0, plates: 0 }))
  const plateMasks = level.shapes.map(() => 0)
  const outlines = level.shapes.map((shape) => toBlockingShape(shape, true).vertices)

  for (const screw of screws) {
    plateMasks[screw.shapeIndex] |= 1 << screw.index
  }

  for (const screw of screws) {
    for (const peer of screws) {
      if (peer.index !== screw.index && isInFront(peer, screw) && coversScrew(peer, screw)) {
        covers[screw.index].screws |= 1 << peer.index
      }
    }

    level.shapes.forEach((shape, index) => {
      const coversHead = polygonCoversCircle(screw.point, SCREW_HEAD_RADIUS, outlines[index])

      if (shape.layer > screw.layer && coversHead) {
        covers[screw.index].plates |= plateMasks[index]
      }
    })
  }

  return covers
}

/** `true` when nothing that hides the screw with `index` is still on the board. */
function isReachable (covers: readonly Cover[], removed: number, index: number): boolean {
  const cover = covers[index]

  return (cover.screws & ~removed) === 0 && (cover.plates & ~removed) === 0
}

/**
 * A storage state copied for a branch of the walk.
 *
 * The search plays the *real* storage model, so a branch that has to be abandoned has to put the
 * tray and the boxes back exactly as they were. The state is tiny (six holes, two boxes, a queue of
 * at most nine colours), so a plain copy per node is cheaper than any bookkeeping.
 */
function cloneStorage (state: StorageState): StorageState {
  return {
    tray: [...state.tray],
    boxes: state.boxes.map((box) => (box === null ? null : { ...box })),
    queue: [...state.queue]
  }
}

/** Puts `state` back to `snapshot`, in place - the search keeps one object, not one per branch. */
function restoreStorage (state: StorageState, snapshot: StorageState): void {
  snapshot.tray.forEach((slot, index) => {
    state.tray[index] = slot
  })
  snapshot.boxes.forEach((box, index) => {
    state.boxes[index] = box === null ? null : { ...box }
  })
  state.queue.length = 0
  state.queue.push(...snapshot.queue)
}

/** One move the walk can take. */
interface Move {
  index: number
  /**
   * `0` when a box on screen already paints the colour of the screw, `1` when the screw has to wait.
   *
   * This is the whole heuristic of the walk, and it is the one a player uses: taking a screw whose
   * box is in the row costs nothing, taking any other one parks it in the tray. Everything else is
   * left to the search.
   */
  penalty: number
}

/** Everything a walk over one board needs, gathered once. */
interface SearchContext {
  screws: readonly LevelScrew[]
  covers: readonly Cover[]
  /** Screws already removed, as a bitmask over {@link LevelScrew.index}. */
  removed: number
  /** The branch being explored, from the first move to the last. */
  order: number[]
  /** Tray and boxes of the branch being explored - the real model, not a projection. */
  storage: StorageState
  /** Sets of removed screws already proven to fail. */
  failed: Set<number>
  nodes: number
  budget: number
  exhausted: boolean
  deadEnd: boolean
  trayFull: boolean
}

/**
 * Moves available right now, best first.
 *
 * A move is available when the screw is completely accessible *and* the tray has a hole left for it:
 * the screw lands there before it travels to its box, so a settled tray with six screws in it means
 * the next removal loses the phase. The order is the one that keeps the player out of trouble: first
 * the screws a box on screen can take straight away, then the highest plate (so the sequence reads
 * top-down like a human dismantling the stack), then the board order.
 *
 * When nothing is available the walk records *why*, which is what turns a failed branch into a
 * readable `reason`: `dead-end` when no screw can be reached at all, `tray-full` when screws are
 * reachable but the tray cannot take one more.
 */
function movesOf (context: SearchContext): Move[] {
  const moves: Move[] = []
  let reachable = 0
  const room = trayHasSpace(context.storage)

  for (const screw of context.screws) {
    if ((context.removed & (1 << screw.index)) !== 0) {
      continue
    }

    if (!isReachable(context.covers, context.removed, screw.index)) {
      continue
    }

    reachable += 1

    if (room) {
      moves.push({ index: screw.index, penalty: boxAccepts(context.storage, screw.color) ? 0 : 1 })
    }
  }

  if (moves.length === 0) {
    if (reachable === 0) {
      context.deadEnd = true
    } else {
      context.trayFull = true
    }
  }

  return moves.sort(
    (left, right) =>
      left.penalty - right.penalty ||
      context.screws[right.index].layer - context.screws[left.index].layer ||
      left.index - right.index
  )
}

/**
 * Depth-first walk over the sets of removed screws.
 *
 * Every node plays the move through `systems/storage` - the very module the scene runs - so a branch
 * only exists while the tray can hold it: the search never has to *discover* that an order overflows,
 * it simply never takes the seventh screw.
 *
 * Failed sets are memoised, which is sound because the storage a set of removed screws leaves behind
 * does not depend on the order they were removed in: the tray drains greedily into the boxes on
 * screen and the queue only ever advances one full box at a time, so the same set always reaches the
 * same tray and the same box fills.
 */
function walk (context: SearchContext): boolean {
  if (context.order.length === context.screws.length) {
    return true
  }

  if (context.failed.has(context.removed)) {
    return false
  }

  context.nodes += 1

  if (context.nodes > context.budget) {
    context.exhausted = true
    return false
  }

  for (const move of movesOf(context)) {
    const snapshot = cloneStorage(context.storage)

    reserveTraySlot(context.storage, context.screws[move.index].color)
    settleStorage(context.storage)
    context.removed |= 1 << move.index
    context.order.push(move.index)

    if (walk(context)) {
      return true
    }

    context.order.pop()
    context.removed &= ~(1 << move.index)
    restoreStorage(context.storage, snapshot)

    if (context.exhausted) {
      return false
    }
  }

  context.failed.add(context.removed)

  return false
}

/** How the tray behaved during the winning sequence. */
interface StorageReplay {
  /** Most screws the tray held at the same time. */
  peak: number
  /** `true` when a move found all six holes taken - the losing move of the real game. */
  lost: boolean
}

/**
 * Plays an order through `systems/storage`, the very module the scene runs.
 *
 * The walk already plays this model, so a replay is a second, independent pass over a final answer:
 * it is what proves that the sequence handed out is playable on screen, and it reports the peak of
 * the tray for the tests that keep an eye on the difficulty.
 *
 * `settleStorage` is where the replay differs from the scene: every completed box leaves at once
 * instead of waiting for its animation, which is the state the scene always reaches between two taps.
 */
function replayStorage (level: LevelDefinition, order: readonly number[], screws: readonly LevelScrew[]): StorageReplay {
  const state = createStorage(level.boxes ?? [])
  let peak = 0

  for (const index of order) {
    if (reserveTraySlot(state, screws[index].color) === null) {
      return { peak: TRAY_CAPACITY, lost: true }
    }

    settleStorage(state)
    peak = Math.max(peak, trayUsage(state))
  }

  return { peak, lost: false }
}

/**
 * Hands the tray to the boxes until nothing else can move.
 *
 * Each round moves at least one screw out of the tray (otherwise it stops), so the loop is bounded
 * by `TRAY_CAPACITY` rounds; the guard only exists to make that explicit.
 */
function settleStorage (state: StorageState): void {
  for (let guard = 0; guard <= TRAY_CAPACITY; guard++) {
    const transfers = drainTray(state)

    if (transfers.length === 0) {
      return
    }

    for (const transfer of transfers) {
      if (transfer.completes) {
        completeBox(state, transfer.box)
      }
    }
  }
}

/** Structural checks that do not depend on the move order. */
function findProblems (level: LevelDefinition, screws: readonly LevelScrew[]): string[] {
  const problems: string[] = []
  const outlines = level.shapes.map(shapeOutline)

  level.shapes.forEach((shape) => {
    if (!BOX_COLORS.includes(shape.color)) {
      problems.push(`plate ${shape.id}: decorative colour "${shape.color}" has no box`)
    }

    if (shape.screws.length === 0) {
      problems.push(`plate ${shape.id}: no screws, it would block the board forever`)
    }

    for (const screw of shape.screws) {
      if (!BOX_COLORS.includes(screw.color)) {
        problems.push(`plate ${shape.id}: screw colour "${screw.color}" has no box`)
      }
    }
  })

  for (const screw of screws) {
    const plate = level.shapes[screw.shapeIndex]
    const outline = outlines[screw.shapeIndex]
    const offset = { x: screw.point.x - plate.x, y: screw.point.y - plate.y }

    if (!isPointInOutline(offset, outline)) {
      problems.push(`screw ${screw.index}: outside its plate`)
      continue
    }

    if (outlineClearance(offset, outline) < MIN_CLEARANCE) {
      problems.push(`screw ${screw.index}: too close to the edge of its plate`)
    }
  }

  for (let i = 0; i < screws.length; i++) {
    for (let j = i + 1; j < screws.length; j++) {
      const gap = Math.hypot(
        screws[i].point.x - screws[j].point.x,
        screws[i].point.y - screws[j].point.y
      )

      if (gap < MIN_GAP) {
        problems.push(`screws ${i} and ${j}: only ${Math.round(gap)}px apart`)
      }
    }
  }

  findBoxProblems(level, countScrews(screws), problems)

  return problems
}

/**
 * Checks that every screw has exactly one box - and that the phase declares no box it cannot fill.
 *
 * A box holds `BOX_CAPACITY` screws of a single colour, so a colour may only appear a multiple of
 * `BOX_CAPACITY` times, and the level has to declare one box per group of those screws. A box too
 * many would end the phase with an empty box, a box too few would leave screws with nowhere to
 * go: both are bugs the generator must never ship, and both are invisible to the blocking
 * simulation.
 */
function findBoxProblems (
  level: LevelDefinition,
  counts: Readonly<Record<ScrewColorId, number>>,
  problems: string[]
): void {
  const declared = level.boxes ?? []
  const needed = requiredBoxes(counts)

  for (const color of declared) {
    if (!BOX_COLORS.includes(color)) {
      problems.push(`box: colour "${color}" has no screws colour`)
    }
  }

  for (const color of BOX_COLORS) {
    const screwsOfColor = counts[color] ?? 0

    if (screwsOfColor % BOX_CAPACITY !== 0) {
      problems.push(
        `screw colour "${color}": ${screwsOfColor} screws, not a multiple of ${BOX_CAPACITY}`
      )
    }

    const declaredCount = declared.filter((box) => box === color).length
    const neededCount = needed.filter((box) => box === color).length

    if (declaredCount !== neededCount) {
      problems.push(`box colour "${color}": ${declaredCount} declared, ${neededCount} needed`)
    }
  }
}

/**
 * Plays a caller-supplied order under the blocking rules and the real tray.
 *
 * Returns `null` when the order is not a permutation of the screws or when it asks for a screw that
 * something else still covers: a caller that hands over an order gets an honest answer, never a
 * silently truncated one.
 */
function verifyOrder (
  level: LevelDefinition,
  covers: readonly Cover[],
  screws: readonly LevelScrew[],
  order: readonly number[]
): StorageReplay | null {
  if (order.length !== screws.length) {
    return null
  }

  const seen = new Set<number>()
  let removed = 0

  for (const index of order) {
    if (!Number.isInteger(index) || index < 0 || index >= screws.length || seen.has(index)) {
      return null
    }

    if (!isReachable(covers, removed, index)) {
      return null
    }

    seen.add(index)
    removed |= 1 << index
  }

  return replayStorage(level, order, screws)
}

/**
 * Plays the level head-less and reports whether it can be finished.
 *
 * Every move is legal by construction, so a returned `removalOrder` is a real winning sequence -
 * which is what makes this useful as a test oracle and as a debug tool - and the walk is bounded
 * by `maxNodes`, so even a pathological board answers in a predictable time.
 */
export function validateLevel (
  level: LevelDefinition,
  options: ValidationOptions = {}
): ValidationResult {
  const screws = collectScrews(level)
  const problems = findProblems(level, screws)
  const queue = level.boxes ?? []
  const covers = buildCovers(level, screws)
  let accessibleAtStart = 0

  for (const screw of screws) {
    if (isReachable(covers, 0, screw.index)) {
      accessibleAtStart += 1
    }
  }

  if (screws.length > MAX_SEARCH_SCREWS) {
    problems.push(
      `level: ${screws.length} screws, the validator handles at most ${MAX_SEARCH_SCREWS}`
    )
  }

  const context: SearchContext = {
    screws,
    covers,
    removed: 0,
    order: [],
    storage: createStorage(queue),
    failed: new Set<number>(),
    nodes: 0,
    budget: Math.max(1, options.maxNodes ?? Math.max(2000, screws.length * 200)),
    exhausted: false,
    deadEnd: false,
    trayFull: false
  }

  const fromCaller =
    options.preferredOrder === undefined
      ? null
      : verifyOrder(level, covers, screws, options.preferredOrder)
  const callerWon = fromCaller !== null && !fromCaller.lost
  const cleared = !callerWon && screws.length <= MAX_SEARCH_SCREWS && walk(context)
  const order = callerWon
    ? [...(options.preferredOrder ?? [])]
    : cleared
      ? [...context.order]
      : []
  const replay = callerWon ? fromCaller : cleared ? replayStorage(level, order, screws) : null
  const won = replay !== null && !replay.lost && order.length === screws.length

  let reason: ValidationReason = 'cleared'

  if (!won) {
    if (replay !== null) {
      // The walk found an order the tray cannot hold: no order can be played, so the phase is lost.
      reason = 'tray-full'
    } else if (context.exhausted) {
      reason = 'step-budget'
    } else if (context.deadEnd) {
      reason = 'dead-end'
    } else if (context.trayFull) {
      reason = 'tray-full'
    } else {
      reason = 'dead-end'
    }
  }

  return {
    solvable: won && problems.length === 0,
    reason,
    totalScrews: screws.length,
    removedScrews: won ? order.length : 0,
    accessibleAtStart,
    removalOrder: won ? order : [],
    boxesNeeded: queue.length,
    peakTrayUsage: won && replay !== null ? replay.peak : 0,
    problems
  }
}
