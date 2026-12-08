import { describe, expect, it } from 'vitest'
import {
  BOX_CAPACITY,
  BOX_COLORS,
  BOX_ROW_WIDTH,
  BOX_SLOTS,
  BOX_STEP,
  boxCenterX,
  boxSlotCenter,
  GAME_HEIGHT,
  GAME_WIDTH,
  LAYOUT,
  PLAY_AREA,
  SCREW,
  TRAY_CAPACITY,
  TRAY_STEP,
  traySlotCenter
} from './constants'

/** Top edge of the tray bar and of the floor bar, in design pixels. */
const TRAY_TOP = LAYOUT.tray.centerY - LAYOUT.tray.height / 2
const TRAY_BOTTOM = LAYOUT.tray.centerY + LAYOUT.tray.height / 2
const FLOOR_TOP = LAYOUT.playAreaBottom
const FLOOR_BOTTOM = LAYOUT.playAreaBottom + LAYOUT.floorHeight

describe('the tray band', () => {
  it('sits under the floor, so nothing a plate does can cover it', () => {
    expect(TRAY_TOP).toBeGreaterThan(FLOOR_BOTTOM)
  })

  it('stays inside the screen on any aspect ratio', () => {
    expect(TRAY_TOP).toBeGreaterThan(0)
    expect(TRAY_BOTTOM).toBeLessThan(GAME_HEIGHT)
    expect(LAYOUT.tray.width).toBeLessThan(GAME_WIDTH)
  })

  it('never takes space from the playable area', () => {
    // The board stops above the floor, the floor stops above the tray: the plates can never be
    // drawn over the holes.
    expect(PLAY_AREA.bottom).toBeLessThan(FLOOR_TOP)
    expect(TRAY_TOP).toBeGreaterThan(PLAY_AREA.bottom)
  })
})

describe('the six holes', () => {
  it('are all inside the bar and evenly spaced', () => {
    const { width, holeRadius } = LAYOUT.tray

    expect(TRAY_CAPACITY).toBe(6)

    const centres = Array.from({ length: TRAY_CAPACITY }, (_, slot) => traySlotCenter(slot))

    for (const centre of centres) {
      expect(centre.x - holeRadius).toBeGreaterThan(GAME_WIDTH / 2 - width / 2)
      expect(centre.x + holeRadius).toBeLessThan(GAME_WIDTH / 2 + width / 2)
      expect(centre.y - holeRadius).toBeGreaterThan(TRAY_TOP)
      expect(centre.y + holeRadius).toBeLessThan(TRAY_BOTTOM)
    }

    for (let slot = 1; slot < centres.length; slot++) {
      expect(centres[slot].x - centres[slot - 1].x).toBeCloseTo(TRAY_STEP, 5)
    }
  })

  it('are centred on the screen and never touch each other', () => {
    const first = traySlotCenter(0)
    const last = traySlotCenter(TRAY_CAPACITY - 1)

    expect((first.x + last.x) / 2).toBeCloseTo(GAME_WIDTH / 2, 5)
    expect(TRAY_STEP).toBeGreaterThan(LAYOUT.tray.holeRadius * 2)
  })

  it('is wide enough for a screw head to be readable in a hole', () => {
    // A stored screw is drawn at `TRAY_SCREW_SCALE`; the head has to fit the hole it sits in.
    expect(LAYOUT.tray.holeRadius).toBeGreaterThan(SCREW.radius * 0.6)
  })
})

describe('the box row', () => {
  it('keeps two boxes of three slots above the board', () => {
    expect(BOX_SLOTS).toBe(2)
    expect(BOX_CAPACITY).toBe(3)
    // The palette has to offer at least as many colours as the row can show at once.
    expect(BOX_COLORS.length).toBeGreaterThanOrEqual(BOX_SLOTS)
    expect(LAYOUT.boxes.centerY + LAYOUT.boxes.height / 2).toBeLessThan(PLAY_AREA.top)
  })

  it('is exactly as wide as the tray, so the two rows read as the same piece of furniture', () => {
    expect(BOX_ROW_WIDTH).toBeCloseTo(LAYOUT.tray.width, 5)
  })

  it('centres the row on the screen and keeps the boxes apart', () => {
    const first = boxCenterX(0)
    const last = boxCenterX(BOX_SLOTS - 1)

    expect((first + last) / 2).toBeCloseTo(GAME_WIDTH / 2, 5)
    expect(BOX_STEP).toBeGreaterThan(LAYOUT.boxes.width)
    expect(first - LAYOUT.boxes.width / 2).toBeGreaterThan(0)
    expect(last + LAYOUT.boxes.width / 2).toBeLessThan(GAME_WIDTH)
  })

  it('keeps every slot inside the box it belongs to', () => {
    const { width, height, centerY } = LAYOUT.boxes
    const half = LAYOUT.boxSlot.size / 2

    for (let index = 0; index < BOX_SLOTS; index++) {
      const left = boxCenterX(index) - width / 2
      const right = boxCenterX(index) + width / 2

      for (let slot = 0; slot < BOX_CAPACITY; slot++) {
        const centre = boxSlotCenter(index, slot)

        expect(centre.x - half).toBeGreaterThan(left)
        expect(centre.x + half).toBeLessThan(right)
        expect(centre.y - half).toBeGreaterThan(centerY - height / 2)
        expect(centre.y + half).toBeLessThan(centerY + height / 2)
      }
    }
  })
})
