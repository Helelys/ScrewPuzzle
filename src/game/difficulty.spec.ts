import { describe, expect, it } from 'vitest'
import { KIND_ORDER, colorsForStage, getDifficulty, stageBand, wholeBoxes } from './difficulty'
import { BOX_CAPACITY } from './constants'

describe('getDifficulty', () => {
  it('hits the anchors of the curve exactly', () => {
    const first = getDifficulty(1)

    expect(first.stage).toBe(1)
    expect(first.band).toBe('tutorial')
    expect(first.colors).toBe(3)
    expect(first.shapeCount).toBe(3)
    // The anchor asks for 9 screws, which is already three whole boxes - the palette floor.
    expect(first.screwTarget).toBe(wholeBoxes(9))
    expect(first.screwTarget % BOX_CAPACITY).toBe(0)
    expect(first.maxLayer).toBe(1)
    expect(first.kinds).toEqual(KIND_ORDER.slice(0, 2))
    expect(first.extent).toEqual({ min: 165, max: 195 })
    // No palette queued out of order: the tray is not needed in the tutorial at all.
    expect(first.boxSwaps).toBe(0)

    const fourth = getDifficulty(4)

    expect(fourth.band).toBe('fácil')
    expect(fourth.colors).toBe(4)
    expect(fourth.shapeCount).toBe(4)
    expect(fourth.screwTarget).toBe(4 * BOX_CAPACITY)
    expect(fourth.kinds).toEqual(KIND_ORDER.slice(0, 3))

    const fifth = getDifficulty(7)

    expect(fifth.band).toBe('intermediária')
    expect(fifth.colors).toBe(5)
    expect(fifth.maxLayer).toBe(2)

    const sixth = getDifficulty(11)

    expect(sixth.band).toBe('avançada')
    expect(sixth.colors).toBe(6)
    expect(sixth.maxColorRun).toBe(2)

    // The whole palette, and from here on the board grows in arrangement, not in colours.
    const palette = getDifficulty(16)

    expect(palette.band).toBe('elevada')
    expect(palette.colors).toBe(7)
    expect(palette.shapeCount).toBe(8)
    expect(palette.screwTarget).toBe(7 * BOX_CAPACITY)

    const stacked = getDifficulty(40)

    expect(stacked.screwTarget).toBe(wholeBoxes(27))
    expect(stacked.overlap).toBe(52)
    expect(stacked.accessibleShare).toBeLessThan(palette.accessibleShare)

    const last = getDifficulty(70)

    expect(last.shapeCount).toBe(11)
    expect(last.screwTarget).toBe(wholeBoxes(27))
    expect(last.maxLayer).toBe(4)
    expect(last.kinds).toEqual(KIND_ORDER)
    expect(last.extent).toEqual({ min: 170, max: 220 })
    expect(last.band).toBe('máxima')
  })

  it('always asks for whole boxes of screws', () => {
    for (let stage = 1; stage <= 120; stage++) {
      const difficulty = getDifficulty(stage)

      expect(difficulty.screwTarget % BOX_CAPACITY, `stage ${stage}`).toBe(0)
      expect(difficulty.screwTarget).toBeGreaterThanOrEqual(BOX_CAPACITY)
      // Every plate needs at least one screw, so the target can never be below the plate count.
      expect(difficulty.screwTarget).toBeGreaterThanOrEqual(difficulty.shapeCount)
      // A colour only reaches the board through a whole box of its screws.
      expect(difficulty.screwTarget).toBeGreaterThanOrEqual(difficulty.colors * BOX_CAPACITY)
    }
  })

  it('never gets easier as the stage grows', () => {
    let previous = getDifficulty(1)

    for (let stage = 2; stage <= 120; stage++) {
      const current = getDifficulty(stage)

      expect(current.colors, `stage ${stage}`).toBeGreaterThanOrEqual(previous.colors)
      expect(current.shapeCount).toBeGreaterThanOrEqual(previous.shapeCount)
      expect(current.screwTarget).toBeGreaterThanOrEqual(previous.screwTarget)
      expect(current.maxLayer).toBeGreaterThanOrEqual(previous.maxLayer)
      expect(current.kinds.length).toBeGreaterThanOrEqual(previous.kinds.length)
      expect(current.overlap).toBeGreaterThanOrEqual(previous.overlap)
      expect(current.accessibleShare).toBeLessThanOrEqual(previous.accessibleShare)
      expect(current.maxColorRun).toBeLessThanOrEqual(previous.maxColorRun)
      expect(current.colorSkew).toBeGreaterThanOrEqual(previous.colorSkew)

      previous = current
    }
  })

  it('keeps the plate size inside the play area', () => {
    // The extent band is not a difficulty axis and does not have to grow: the play area is a fixed
    // portrait screen, so more plates means *smaller* plates. What has to hold is that the band is
    // a real band and that a plate stays big enough to hold screws.
    for (let stage = 1; stage <= 120; stage++) {
      const difficulty = getDifficulty(stage)

      expect(difficulty.extent.min, `stage ${stage}`).toBeLessThanOrEqual(difficulty.extent.max)
      expect(difficulty.extent.min).toBeGreaterThanOrEqual(140)
      expect(difficulty.extent.max).toBeLessThanOrEqual(240)
    }
  })

  it('clamps nonsense stages instead of returning a negative board', () => {
    expect(getDifficulty(0)).toEqual(getDifficulty(1))
    expect(getDifficulty(-7)).toEqual(getDifficulty(1))
    expect(getDifficulty(3.7)).toEqual(getDifficulty(3))

    // Past the last anchor the curve is flat: more variety, not a denser board.
    expect(getDifficulty(500).shapeCount).toBe(getDifficulty(70).shapeCount)
    expect(getDifficulty(500).screwTarget).toBe(getDifficulty(70).screwTarget)
    expect(getDifficulty(500).stage).toBe(500)
  })

  it('always offers at least one plate kind', () => {
    for (let stage = 1; stage <= 100; stage++) {
      const difficulty = getDifficulty(stage)

      expect(difficulty.kinds.length).toBeGreaterThanOrEqual(1)
      expect(difficulty.kinds.length).toBeLessThanOrEqual(KIND_ORDER.length)
      expect(difficulty.accessibleShare).toBeGreaterThan(0)
      expect(difficulty.accessibleShare).toBeLessThanOrEqual(1)
      expect(difficulty.maxColorRun).toBeGreaterThanOrEqual(1)
      expect(difficulty.boxSwaps).toBeGreaterThanOrEqual(0)
      expect(difficulty.boxSwaps).toBeLessThanOrEqual(2)
    }
  })
})

describe('colorsForStage', () => {
  it('unlocks one colour at the start of every band', () => {
    for (const stage of [1, 2, 3]) {
      expect(colorsForStage(stage), `stage ${stage}`).toBe(3)
    }

    for (const stage of [4, 5, 6]) {
      expect(colorsForStage(stage), `stage ${stage}`).toBe(4)
    }

    for (const stage of [7, 8, 9, 10]) {
      expect(colorsForStage(stage), `stage ${stage}`).toBe(5)
    }

    for (const stage of [11, 12, 15]) {
      expect(colorsForStage(stage), `stage ${stage}`).toBe(6)
    }

    // Seven is the cap: the whole palette is in play from the sixteenth phase on.
    for (const stage of [16, 40, 70, 999]) {
      expect(colorsForStage(stage), `stage ${stage}`).toBe(7)
    }

    expect(colorsForStage(0)).toBe(3)
  })
})

describe('stageBand', () => {
  it('names the band of every stage', () => {
    expect(stageBand(1)).toBe('tutorial')
    expect(stageBand(3)).toBe('tutorial')
    expect(stageBand(4)).toBe('fácil')
    expect(stageBand(6)).toBe('fácil')
    expect(stageBand(7)).toBe('intermediária')
    expect(stageBand(10)).toBe('intermediária')
    expect(stageBand(11)).toBe('avançada')
    expect(stageBand(15)).toBe('avançada')
    expect(stageBand(16)).toBe('elevada')
    expect(stageBand(40)).toBe('elevada')
    expect(stageBand(41)).toBe('máxima')
    expect(stageBand(999)).toBe('máxima')
    expect(stageBand(0)).toBe('tutorial')
  })
})
