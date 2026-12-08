import { BOX_CAPACITY, BOX_COLORS, BOX_SLOTS, TRAY_CAPACITY } from '../game/constants'
import type { ScrewColorId } from '../game/types'

/**
 * One box of the row: the colour it is painted with and how many screws it already holds.
 *
 * `fill === BOX_CAPACITY` means the box is full: it accepts nothing else until it is completed
 * and hands its place over to the next box of the queue.
 */
export interface VisibleBox {
  color: ScrewColorId
  fill: number
}

/**
 * The storage of a phase, as plain data.
 *
 * Removing a screw is a two step trip: the screw always lands in the tray first, and only then
 * does it travel to a box painted with its own colour. This module owns that flow, head-less,
 * so the scene (which only animates it) and `systems/levelValidator` (which simulates it) follow
 * exactly the same rules.
 *
 * A tray slot is `null` while free and holds the colour of the screw stored in it otherwise.
 * The order of the slots is the order the screws arrived in, which is what makes the drain of
 * the tray readable on screen.
 *
 * The boxes are a queue, not a fixed row: the phase declares the boxes it needs (one per group
 * of `BOX_CAPACITY` screws of a colour) and only {@link BOX_SLOTS} of them are visible at a
 * time. A completed box leaves and the next one of the queue takes its place, so the player
 * never fills a box the board does not need and never runs out of room for a colour it does.
 */
export interface StorageState {
  /** The six holes of the tray, left to right. */
  tray: (ScrewColorId | null)[]
  /** The visible row, left to right; `null` while a position has no box. */
  boxes: (VisibleBox | null)[]
  /** Boxes of the phase still waiting to appear, in reveal order (front = next). */
  queue: ScrewColorId[]
}

/** One screw leaving the tray for one of the visible boxes. */
export interface TrayTransfer {
  /** Slot of the tray the screw is leaving. */
  traySlot: number
  /** Position of the box in the row. */
  box: number
  color: ScrewColorId
  /** Free slot of that box the screw is entering. */
  boxSlot: number
  /** `true` when this screw is the third one: the box completes and empties itself. */
  completes: boolean
}

/**
 * The boxes a phase needs, one per group of `BOX_CAPACITY` screws of a colour.
 *
 * This is the single source of truth for "how many boxes and of which colours": the generator
 * writes the reveal order out of it, the scene builds the row from it and the validator uses it
 * to reject a phase whose screws have no box to go to. A colour with a single screw would leave
 * two slots of a box empty forever, which is why the count is rounded down here and the
 * generator keeps every colour count a multiple of {@link BOX_CAPACITY}.
 */
export function requiredBoxes (counts: Readonly<Record<ScrewColorId, number>>): ScrewColorId[] {
  const boxes: ScrewColorId[] = []

  for (const color of BOX_COLORS) {
    const groups = Math.floor((counts[color] ?? 0) / BOX_CAPACITY)

    for (let group = 0; group < groups; group++) {
      boxes.push(color)
    }
  }

  return boxes
}

/**
 * Fills the empty positions of the row with the front of the queue.
 *
 * Returns how many boxes appeared. Positions keep their order, so a box that shows up where
 * another one was just completed does not move its neighbour.
 */
export function revealBoxes (state: StorageState): number {
  let revealed = 0

  for (let position = 0; position < state.boxes.length; position++) {
    if (state.boxes[position] !== null) {
      continue
    }

    const color = state.queue.shift()

    if (color === undefined) {
      break
    }

    state.boxes[position] = { color, fill: 0 }
    revealed += 1
  }

  return revealed
}

/**
 * A storage with an empty tray and the first boxes of `queue` on screen.
 *
 * `queue` is the reveal order the level declares; without it the phase would have no box at all,
 * so the scene and the validator always pass it.
 */
export function createStorage (queue: readonly ScrewColorId[] = []): StorageState {
  const state: StorageState = {
    tray: new Array<ScrewColorId | null>(TRAY_CAPACITY).fill(null),
    boxes: new Array<VisibleBox | null>(BOX_SLOTS).fill(null),
    queue: [...queue]
  }

  revealBoxes(state)

  return state
}

/**
 * Position of the box that would take `color`, or `-1` when no box can take it.
 *
 * Only boxes with room count: a full box waits for its completion animation and takes nothing
 * else, which is what keeps the model and the picture in sync during the emptying. When two
 * visible boxes share a colour the leftmost one fills first, so the row empties from the left.
 */
export function findBox (state: StorageState, color: ScrewColorId): number {
  return state.boxes.findIndex(
    (box) => box !== null && box.color === color && box.fill < BOX_CAPACITY
  )
}

/** `true` while some visible box still has room for a screw of `color`. */
export function boxAccepts (state: StorageState, color: ScrewColorId): boolean {
  return findBox(state, color) >= 0
}

/** Hole of the first free slot, or `-1` when the tray is full. */
export function firstFreeSlot (state: StorageState): number {
  return state.tray.indexOf(null)
}

/** How many of the six holes are taken. */
export function trayUsage (state: StorageState): number {
  return state.tray.filter((slot) => slot !== null).length
}

/** `true` while the tray can take one more screw. */
export function trayHasSpace (state: StorageState): boolean {
  return firstFreeSlot(state) >= 0
}

/** `true` while every one of the six holes holds a screw; removing another one loses the game. */
export function isTrayFull (state: StorageState): boolean {
  return !trayHasSpace(state)
}

/**
 * Reserves a hole for `color`, immediately.
 *
 * The reservation is what stops two moves from fighting for the same hole: the slot is taken
 * the moment the screw leaves the board, long before the flight animation ends. Returns `null`
 * when all six holes are taken - the losing move, which the caller must not paper over.
 */
export function reserveTraySlot (state: StorageState, color: ScrewColorId): number | null {
  const slot = firstFreeSlot(state)

  if (slot < 0) {
    return null
  }

  state.tray[slot] = color

  return slot
}

/** Frees a hole of the tray (the screw left it for a box). */
export function releaseTraySlot (state: StorageState, slot: number): ScrewColorId | null {
  const color = state.tray[slot] ?? null

  if (color !== null) {
    state.tray[slot] = null
  }

  return color
}

/**
 * Moves every screw that can move from the tray to a box of its colour.
 *
 * The holes are walked left to right, so the oldest screw of the tray is the next one to leave.
 * A screw whose colour has no box on screen - or whose boxes are all full and waiting to be
 * completed - simply stays where it is: nothing is ever thrown away, it is stored until a box of
 * its colour appears. That is the whole point of the tray.
 *
 * The returned transfers are the moves the caller has to animate; the state is already updated,
 * because a reservation made in the model must never wait for an animation to be real. A box
 * that reaches `BOX_CAPACITY` accepts nothing else until {@link completeBox} takes it away.
 */
export function drainTray (state: StorageState): TrayTransfer[] {
  const transfers: TrayTransfer[] = []

  for (let slot = 0; slot < state.tray.length; slot++) {
    const color = state.tray[slot]

    if (color === null) {
      continue
    }

    const box = findBox(state, color)

    if (box < 0) {
      continue
    }

    const visible = state.boxes[box] as VisibleBox
    const boxSlot = visible.fill

    visible.fill = boxSlot + 1
    state.tray[slot] = null

    transfers.push({
      traySlot: slot,
      box,
      color,
      boxSlot,
      completes: visible.fill >= BOX_CAPACITY
    })
  }

  return transfers
}

/**
 * Takes a full box away and lets the next one of the queue take its place.
 *
 * Returns the box that appeared in the freed position, or `null` when the queue is exhausted -
 * which happens at the very end of a phase, when the last boxes leave and nothing comes back.
 * A box that is not full is not completed: the animation must never eat screws still on their
 * way to it.
 */
export function completeBox (state: StorageState, position: number): VisibleBox | null {
  const box = state.boxes[position] ?? null

  if (box === null || box.fill < BOX_CAPACITY) {
    return null
  }

  state.boxes[position] = null
  revealBoxes(state)

  return state.boxes[position] ?? null
}
