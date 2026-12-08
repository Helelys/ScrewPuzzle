import { describe, expect, it } from 'vitest'
import { BOX_CAPACITY, BOX_COLORS, BOX_SLOTS, TRAY_CAPACITY } from '../game/constants'
import { generateLevel } from '../game/levelGenerator'
import type { ScrewColorId } from '../game/types'
import { collectScrews, validateLevel } from './levelValidator'
import {
  boxAccepts,
  completeBox,
  createStorage,
  drainTray,
  findBox,
  firstFreeSlot,
  isTrayFull,
  releaseTraySlot,
  requiredBoxes,
  reserveTraySlot,
  trayHasSpace,
  trayUsage
} from './storage'
import type { StorageState, VisibleBox } from './storage'

/** The colours on screen, left to right, `null` for a position without a box. */
function shown (state: StorageState): (ScrewColorId | null)[] {
  return state.boxes.map((box) => box?.color ?? null)
}

/** Screws of each colour; every colour of the palette starts at zero. */
function counts (given: Partial<Record<ScrewColorId, number>> = {}): Record<ScrewColorId, number> {
  const all = {} as Record<ScrewColorId, number>

  for (const color of BOX_COLORS) {
    all[color] = given[color] ?? 0
  }

  return all
}

/** The box at `position`, for a test that knows there is one. */
function boxAt (state: StorageState, position: number): VisibleBox {
  const box = state.boxes[position]

  if (box === null) {
    throw new Error(`no box at position ${position}`)
  }

  return box
}

/** Drains the tray and completes every box that got full, until nothing else moves. */
function settle (state: StorageState): void {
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

describe('createStorage', () => {
  it('starts a phase with six free holes and only the first boxes of the queue on screen', () => {
    const state = createStorage(['red', 'blue', 'green'])

    expect(state.tray).toHaveLength(TRAY_CAPACITY)
    expect(TRAY_CAPACITY).toBe(6)
    expect(state.tray).toEqual([null, null, null, null, null, null])
    expect(trayUsage(state)).toBe(0)
    expect(trayHasSpace(state)).toBe(true)

    // Two positions, both hollow until a box of the queue takes them.
    expect(BOX_SLOTS).toBe(2)
    expect(shown(state)).toEqual(['red', 'blue'])
    expect(boxAt(state, 0).fill).toBe(0)
    expect(boxAt(state, 1).fill).toBe(0)
    // The rest of the queue waits its turn, out of sight.
    expect(state.queue).toEqual(['green'])
  })

  it('keeps a position hollow when the phase declares fewer boxes than slots', () => {
    expect(shown(createStorage(['yellow']))).toEqual(['yellow', null])
    expect(shown(createStorage())).toEqual([null, null])
  })

  it('shows the boxes in queue order, left to right', () => {
    expect(shown(createStorage(BOX_COLORS))).toEqual(BOX_COLORS.slice(0, BOX_SLOTS))
  })

  it('gives every phase its own storage, so a restart restores every space', () => {
    const played = createStorage(['red', 'blue'])

    reserveTraySlot(played, 'red')
    settle(played)

    const restarted = createStorage(['red', 'blue'])

    expect(shown(restarted)).toEqual(['red', 'blue'])
    expect(boxAt(restarted, 0).fill).toBe(0)
    expect(restarted.tray).toEqual([null, null, null, null, null, null])
    expect(boxAt(played, 0)).not.toBe(boxAt(restarted, 0))
    expect(played.tray).not.toBe(restarted.tray)
  })
})

describe('requiredBoxes', () => {
  it('asks for one box per group of three screws, in palette order', () => {
    expect(requiredBoxes(counts({ blue: 3, red: 6 }))).toEqual(['blue', 'red', 'red'])
  })

  it('leaves out a colour that does not fill a whole box', () => {
    // One or two screws of a colour can never be packed: no box of that colour exists at all.
    expect(requiredBoxes(counts({ green: 2 }))).toEqual([])
    expect(requiredBoxes(counts({ yellow: 3, green: 1, red: 2 }))).toEqual(['yellow'])
  })

  it('opens the storage with the first boxes of the queue already in place', () => {
    const queue = requiredBoxes(counts({ blue: 3, red: 6 }))

    expect(shown(createStorage(queue))).toEqual(['blue', 'red'])
  })
})

describe('the tray', () => {
  it('reserves a hole the moment a screw is removed, in order', () => {
    const state = createStorage()

    expect(reserveTraySlot(state, 'red')).toBe(0)
    expect(reserveTraySlot(state, 'blue')).toBe(1)
    expect(state.tray[0]).toBe('red')
    expect(state.tray[1]).toBe('blue')
    expect(trayUsage(state)).toBe(2)
  })

  it('never hands the same hole to two screws', () => {
    const state = createStorage()
    const holes = ['red', 'blue', 'green', 'yellow', 'red', 'red'].map(
      (color) => reserveTraySlot(state, color as 'red')
    )

    expect(holes).toEqual([0, 1, 2, 3, 4, 5])
    expect(new Set(holes).size).toBe(TRAY_CAPACITY)
  })

  it('is full once the six holes are taken and refuses the seventh screw', () => {
    const state = createStorage()

    for (let index = 0; index < TRAY_CAPACITY; index++) {
      expect(reserveTraySlot(state, 'green')).not.toBeNull()
    }

    expect(isTrayFull(state)).toBe(true)
    expect(trayHasSpace(state)).toBe(false)
    expect(firstFreeSlot(state)).toBe(-1)
    // The losing move: no space, and nothing is overwritten to make room.
    expect(reserveTraySlot(state, 'green')).toBeNull()
    expect(state.tray.filter((slot) => slot === 'green')).toHaveLength(TRAY_CAPACITY)
  })

  it('frees only the hole that was released', () => {
    const state = createStorage()

    reserveTraySlot(state, 'red')
    reserveTraySlot(state, 'blue')

    expect(releaseTraySlot(state, 0)).toBe('red')
    expect(state.tray).toEqual([null, 'blue', null, null, null, null])
    expect(releaseTraySlot(state, 0)).toBeNull()
    expect(trayUsage(state)).toBe(1)
  })
})

describe('transfer from the tray to the boxes', () => {
  it('sends a screw to the box of its own colour and frees the hole', () => {
    const state = createStorage(['blue'])
    const slot = reserveTraySlot(state, 'blue')

    const transfers = drainTray(state)

    expect(transfers).toEqual([
      { traySlot: slot, box: 0, color: 'blue', boxSlot: 0, completes: false }
    ])
    expect(boxAt(state, 0).fill).toBe(1)
    expect(state.tray[slot ?? 0]).toBeNull()
    expect(trayUsage(state)).toBe(0)
  })

  it('moves the oldest screw of the tray first', () => {
    const state = createStorage(['green', 'yellow'])

    reserveTraySlot(state, 'green')
    reserveTraySlot(state, 'yellow')

    expect(drainTray(state).map((transfer) => transfer.color)).toEqual(['green', 'yellow'])
  })

  it('keeps a screw in its hole while no box of its colour is on screen', () => {
    const state = createStorage(['red', 'blue', 'green'])
    const slot = reserveTraySlot(state, 'green')

    // The row shows red and blue: the green screw has nowhere to go, so it waits in its hole.
    expect(shown(state)).toEqual(['red', 'blue'])
    expect(drainTray(state)).toEqual([])
    expect(state.tray[slot ?? 0]).toBe('green')

    for (let index = 0; index < BOX_CAPACITY - 1; index++) {
      reserveTraySlot(state, 'red')
      settle(state)
    }

    expect(shown(state)).toEqual(['red', 'blue'])
    expect(state.tray[slot ?? 0]).toBe('green')

    // The third red completes the box, the green one takes its position, the screw goes over.
    reserveTraySlot(state, 'red')
    settle(state)

    expect(shown(state)).toEqual(['green', 'blue'])
    expect(state.tray[slot ?? 0]).toBeNull()
    expect(boxAt(state, 0).fill).toBe(1)
  })

  it('reports the third screw as the one that completes the box', () => {
    const state = createStorage(['red'])

    for (let index = 0; index < BOX_CAPACITY - 1; index++) {
      reserveTraySlot(state, 'red')
      drainTray(state)
    }

    expect(boxAt(state, 0).fill).toBe(BOX_CAPACITY - 1)

    reserveTraySlot(state, 'red')

    const [transfer] = drainTray(state)

    expect(transfer.completes).toBe(true)
    expect(transfer.boxSlot).toBe(BOX_CAPACITY - 1)
    // Still full and still on screen: only the completion of the scene takes it away.
    expect(boxAt(state, 0).fill).toBe(BOX_CAPACITY)
    expect(findBox(state, 'red')).toBe(-1)
  })

  it('never fills a box past its three slots', () => {
    const state = createStorage(['red'])

    // Six screws of one colour queued at once, with a single red box on screen.
    for (let index = 0; index < TRAY_CAPACITY; index++) {
      reserveTraySlot(state, 'red')
    }

    const transfers = drainTray(state)

    // The box took three and is waiting to be completed: the other three stay in their holes.
    expect(transfers).toHaveLength(BOX_CAPACITY)
    expect(transfers.filter((transfer) => transfer.completes)).toHaveLength(1)
    expect(boxAt(state, 0).fill).toBe(BOX_CAPACITY)
    expect(trayUsage(state)).toBe(TRAY_CAPACITY - BOX_CAPACITY)
    expect(drainTray(state)).toEqual([])
  })

  it('shares the screws between two boxes of the same colour', () => {
    const state = createStorage(['red', 'red'])

    for (let index = 0; index < TRAY_CAPACITY; index++) {
      reserveTraySlot(state, 'red')
    }

    const transfers = drainTray(state)

    // Three for each: neither box goes past its capacity, and nothing is left in the tray.
    expect(transfers).toHaveLength(TRAY_CAPACITY)
    expect(transfers.filter((transfer) => transfer.completes)).toHaveLength(BOX_SLOTS)
    expect(boxAt(state, 0).fill).toBe(BOX_CAPACITY)
    expect(boxAt(state, 1).fill).toBe(BOX_CAPACITY)
    expect(trayUsage(state)).toBe(0)
  })
})

describe('findBox', () => {
  it('fills the leftmost box of its colour first', () => {
    const state = createStorage(['red', 'red'])

    expect(findBox(state, 'red')).toBe(0)
    expect(boxAccepts(state, 'red')).toBe(true)

    for (let index = 0; index < BOX_CAPACITY; index++) {
      reserveTraySlot(state, 'red')
      settle(state)
    }

    // The completed box left and its neighbour kept the position: the new one lands to the right.
    expect(shown(state)).toEqual([null, 'red'])
    expect(findBox(state, 'red')).toBe(1)

    for (let index = 0; index < BOX_CAPACITY; index++) {
      reserveTraySlot(state, 'red')
      settle(state)
    }

    expect(shown(state)).toEqual([null, null])
    expect(findBox(state, 'red')).toBe(-1)
    expect(boxAccepts(state, 'red')).toBe(false)
  })

  it('never sends a screw to a box without room', () => {
    const state = createStorage(['yellow'])

    for (let index = 0; index < BOX_CAPACITY; index++) {
      reserveTraySlot(state, 'yellow')
      drainTray(state)
    }

    // The box is full and playing its completion: it takes nothing else.
    expect(boxAt(state, 0).fill).toBe(BOX_CAPACITY)
    expect(boxAccepts(state, 'yellow')).toBe(false)

    const slot = reserveTraySlot(state, 'yellow')

    expect(drainTray(state)).toEqual([])
    expect(state.tray[slot ?? 0]).toBe('yellow')
  })
})

describe('completeBox', () => {
  it('takes a full box away and lets the next one of the queue in', () => {
    const state = createStorage(['red', 'blue', 'green'])

    for (let index = 0; index < BOX_CAPACITY; index++) {
      reserveTraySlot(state, 'red')
      drainTray(state)
    }

    expect(shown(state)).toEqual(['red', 'blue'])
    expect(boxAt(state, 0).fill).toBe(BOX_CAPACITY)

    const neighbour = boxAt(state, 1)
    const next = completeBox(state, 0)

    expect(next).toEqual({ color: 'green', fill: 0 })
    expect(shown(state)).toEqual(['green', 'blue'])
    expect(state.queue).toEqual([])
    // The neighbour was left exactly where it was.
    expect(state.boxes[1]).toBe(neighbour)
    expect(neighbour.fill).toBe(0)
  })

  it('refuses to complete a box that is not full', () => {
    const state = createStorage(['red'])

    reserveTraySlot(state, 'red')
    drainTray(state)

    expect(completeBox(state, 0)).toBeNull()
    expect(boxAt(state, 0).fill).toBe(1)
    expect(shown(state)).toEqual(['red', null])
  })

  it('leaves the position hollow when the queue is exhausted', () => {
    const state = createStorage(['red'])

    for (let index = 0; index < BOX_CAPACITY; index++) {
      reserveTraySlot(state, 'red')
      drainTray(state)
    }

    expect(completeBox(state, 0)).toBeNull()
    expect(shown(state)).toEqual([null, null])
    expect(trayUsage(state)).toBe(0)
  })
})

describe('the whole flow on a generated phase', () => {
  /**
   * Plays a real phase the way the scene does: reserve a hole, hand the tray over to the boxes,
   * and let every box that got full finish its animation and leave.
   */
  function playThrough (stage: number, seed: number): void {
    const level = generateLevel(stage, seed).definition
    const { removalOrder } = validateLevel(level)
    const colors = collectScrews(level).map((screw) => screw.color)
    const state = createStorage(level.boxes)

    // The phase declares exactly the boxes it needs; only the reveal order is seeded.
    const piled = counts()

    for (const color of colors) {
      piled[color] += 1
    }

    const needed = requiredBoxes(piled)

    expect([...level.boxes].sort(), `stage ${stage} seed ${seed}`).toEqual([...needed].sort())

    for (const index of removalOrder) {
      const slot = reserveTraySlot(state, colors[index])

      expect(slot, `stage ${stage} seed ${seed}`).not.toBeNull()
      // The hole is taken before the screw lands in it, so two moves never share a slot.
      expect(state.tray[slot ?? 0]).toBe(colors[index])

      settle(state)
    }

    expect(trayUsage(state)).toBe(0)
    expect(isTrayFull(state)).toBe(false)
    expect(shown(state)).toEqual(new Array<ScrewColorId | null>(BOX_SLOTS).fill(null))
    expect(state.queue).toEqual([])
  }

  it('runs a whole phase through the tray and the queue without losing a screw', () => {
    playThrough(70, 4)
    playThrough(1, 1)
    playThrough(120, 808)
  })
})
