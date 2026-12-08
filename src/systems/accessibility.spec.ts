import { describe, expect, it } from 'vitest'
import { SCREW } from '../game/constants'
import type { Vec2 } from '../game/types'
import {
  SCREW_HEAD_RADIUS,
  SCREW_TAP_RADIUS,
  coversScrew,
  isHeadBlocked,
  isInFront,
  isScrewBlocked,
  pointInPolygon,
  polygonCoversCircle,
  screwBlockReason
} from './accessibility'
import type { BlockingScrew, BlockingShape } from './accessibility'
import { screwOrder } from './boardRules'

/** Unit square outline, centred on the origin. */
const SQUARE: readonly Vec2[] = [
  { x: -50, y: -50 },
  { x: 50, y: -50 },
  { x: 50, y: 50 },
  { x: -50, y: 50 }
]

/** A plate of the given size, centred on `x`/`y`. */
function plateAt (x: number, y: number, layer: number, blocksScrews = true): BlockingShape {
  return {
    layer,
    blocksScrews,
    vertices: SQUARE.map((vert) => ({ x: vert.x + x, y: vert.y + y }))
  }
}

/** A screw on the board, in the given draw order. */
function screwAt (x: number, y: number, layer = 0, order = 0): BlockingScrew {
  return { point: { x, y }, layer, order }
}

describe('pointInPolygon', () => {
  it('tells inside from outside with the real outline', () => {
    expect(pointInPolygon({ x: 0, y: 0 }, SQUARE)).toBe(true)
    expect(pointInPolygon({ x: 49, y: -49 }, SQUARE)).toBe(true)
    expect(pointInPolygon({ x: 51, y: 0 }, SQUARE)).toBe(false)
    expect(pointInPolygon({ x: 0, y: -80 }, SQUARE)).toBe(false)
  })
})

describe('polygonCoversCircle', () => {
  /** Rectangle covering everything from `x` to the right. */
  function wall (x: number): Vec2[] {
    return [
      { x, y: -200 },
      { x: 200, y: -200 },
      { x: 200, y: 200 },
      { x, y: 200 }
    ]
  }

  it('covers the head that sits under it', () => {
    expect(polygonCoversCircle({ x: 0, y: 0 }, SCREW_HEAD_RADIUS, SQUARE)).toBe(true)
  })

  it('covers a head it only slices, even with the centre still outside', () => {
    // The plate starts 30px to the right, so the 34px head pokes out on the left.
    const slice = wall(30)

    expect(pointInPolygon({ x: 0, y: 0 }, slice)).toBe(false)
    expect(polygonCoversCircle({ x: 0, y: 0 }, SCREW_HEAD_RADIUS, slice)).toBe(true)
  })

  it('covers a head that is only reached by a corner', () => {
    const corner: Vec2[] = [
      { x: 20, y: 20 },
      { x: 200, y: 20 },
      { x: 200, y: 200 },
      { x: 20, y: 200 }
    ]

    expect(pointInPolygon({ x: 0, y: 0 }, corner)).toBe(false)
    expect(polygonCoversCircle({ x: 0, y: 0 }, SCREW_HEAD_RADIUS, corner)).toBe(true)
  })

  it('never counts a plate that only touches the head', () => {
    // Touching is not covering: the edge sits exactly on the rim of the head, and only a plate
    // that actually eats into the circle blocks.
    const onTheRim = wall(SCREW_HEAD_RADIUS)
    const justPast = wall(SCREW_HEAD_RADIUS + 1)
    const aPixelCloser = wall(SCREW_HEAD_RADIUS - 1)

    expect(polygonCoversCircle({ x: 0, y: 0 }, SCREW_HEAD_RADIUS, onTheRim)).toBe(false)
    expect(polygonCoversCircle({ x: 0, y: 0 }, SCREW_HEAD_RADIUS, justPast)).toBe(false)
    expect(polygonCoversCircle({ x: 0, y: 0 }, SCREW_HEAD_RADIUS, aPixelCloser)).toBe(true)
  })
})

describe('blocking by a plate', () => {
  it('blocks a screw under a plate of a higher layer', () => {
    expect(isHeadBlocked({ x: 0, y: 0 }, 0, [plateAt(0, 0, 1)])).toBe(true)
  })

  it('blocks on the smallest overlap, not only under the centre of the head', () => {
    // The plate is 80px to the right, so its left edge cuts the head of a screw at the origin.
    const offset = plateAt(80, 0, 1)

    expect(pointInPolygon({ x: 0, y: 0 }, offset.vertices)).toBe(false)
    expect(isHeadBlocked({ x: 0, y: 0 }, 0, [offset])).toBe(true)
  })

  it('never lets a plate of the same or a lower layer block', () => {
    expect(isHeadBlocked({ x: 0, y: 0 }, 1, [plateAt(0, 0, 1)])).toBe(false)
    expect(isHeadBlocked({ x: 0, y: 0 }, 2, [plateAt(0, 0, 0)])).toBe(false)
  })

  it('stops blocking as soon as the plate is released', () => {
    expect(isHeadBlocked({ x: 0, y: 0 }, 0, [plateAt(0, 0, 1, false)])).toBe(false)
  })

  it('only covers the area of the outline, not the whole screen', () => {
    expect(isHeadBlocked({ x: 400, y: 0 }, 0, [plateAt(0, 0, 1)])).toBe(false)
  })
})

describe('blocking by another screw', () => {
  it('puts the screw drawn later in front of the other one', () => {
    expect(isInFront(screwAt(0, 0, 0, 5), screwAt(0, 0, 0, 3))).toBe(true)
    expect(isInFront(screwAt(0, 0, 0, 3), screwAt(0, 0, 0, 5))).toBe(false)
    expect(isInFront(screwAt(0, 0, 2, 0), screwAt(0, 0, 0, 99))).toBe(true)
    expect(isInFront(screwAt(0, 0, 0, 99), screwAt(0, 0, 2, 0))).toBe(false)
  })

  it('counts a screw as covering while it owns the tap point of the other one', () => {
    expect(coversScrew(screwAt(0, 0), screwAt(SCREW_TAP_RADIUS, 0))).toBe(true)
    expect(coversScrew(screwAt(0, 0), screwAt(SCREW_TAP_RADIUS + 1, 0))).toBe(false)
    expect(coversScrew(screwAt(0, 0), screwAt(0, SCREW_TAP_RADIUS - 1))).toBe(true)
  })

  it('blocks the screw that is underneath, on the same layer', () => {
    const behind = screwAt(300, 300, 0, screwOrder(0, 0))
    const front = screwAt(330, 300, 0, screwOrder(1, 0))

    expect(isScrewBlocked(behind, [behind, front])).toBe(true)
    // The one on top is reachable: nothing is in front of it.
    expect(isScrewBlocked(front, [behind, front])).toBe(false)
  })

  it('blocks a screw on a lower layer too', () => {
    const below = screwAt(300, 300, 0, screwOrder(4, 0))
    const above = screwAt(300, 320, 1, screwOrder(0, 0))

    expect(isScrewBlocked(below, [below, above])).toBe(true)
    expect(isScrewBlocked(above, [below, above])).toBe(false)
  })

  it('never blocks a screw with itself', () => {
    const screw = screwAt(300, 300)

    expect(isScrewBlocked(screw, [screw])).toBe(false)
  })

  it('frees the screw underneath when the one in front is removed', () => {
    const behind = screwAt(300, 300, 0, screwOrder(0, 0))
    const front = screwAt(330, 300, 0, screwOrder(1, 0))

    expect(isScrewBlocked(behind, [behind, front])).toBe(true)
    // Only the screws still on the board are passed in, so taking the front one out frees it.
    expect(isScrewBlocked(behind, [behind])).toBe(false)
  })

  it('leaves the screws the generator spaces out alone', () => {
    // The gap the generator enforces is wider than the tap area, so a generated board can never
    // hide a screw under another one - the rule is there for boards that overlap.
    expect(SCREW.minGap).toBeGreaterThan(SCREW_TAP_RADIUS)

    const left = screwAt(300, 300, 0, screwOrder(0, 0))
    const right = screwAt(300 + SCREW.minGap, 300, 0, screwOrder(0, 1))

    expect(isScrewBlocked(left, [left, right])).toBe(false)
    expect(isScrewBlocked(right, [left, right])).toBe(false)
  })
})

describe('screwBlockReason', () => {
  it('reports what is in the way, in the order plate then screw', () => {
    const screw = screwAt(300, 300, 0, screwOrder(0, 0))
    const front = screwAt(310, 300, 1, screwOrder(1, 0))

    expect(screwBlockReason(screw, [], [screw])).toBeNull()
    expect(screwBlockReason(screw, [], [screw, front])).toBe('screw')
    expect(screwBlockReason(screw, [plateAt(300, 300, 1)], [screw, front])).toBe('plate')
  })
})
