import { describe, expect, it } from 'vitest'
import { BOX_CAPACITY, TRAY_CAPACITY } from '../game/constants'
import { generateLevel } from '../game/levelGenerator'
import type { LevelDefinition, ScrewColorId, ShapeSpec } from '../game/types'
import { screwBlockReason } from './accessibility'
import { toBlockingShape } from './boardRules'
import { collectScrews, countScrews, validateLevel } from './levelValidator'
import { requiredBoxes } from './storage'

/** Builds a plate with sane defaults, so each test only states what it is about. */
function plate (overrides: Partial<ShapeSpec> & { id: string }): ShapeSpec {
  return {
    kind: 'square',
    color: 'red',
    radius: 100,
    rotation: 0,
    x: 0,
    y: 0,
    layer: 0,
    screws: [],
    ...overrides
  }
}

/**
 * The level under test, wrapped so every case reads as a board plus its expected verdict.
 *
 * `boxes` defaults to exactly the boxes the screws need, because that is what a real phase
 * declares. Boards built out of one or two screws still break the whole-box rule on purpose: those
 * tests assert the problem they are about, not the whole list.
 */
function levelOf (shapes: ShapeSpec[], boxes?: ScrewColorId[]): LevelDefinition {
  const base: LevelDefinition = { stage: 1, seed: 1, shapes, boxes: [] }

  return { ...base, boxes: boxes ?? requiredBoxes(countScrews(collectScrews(base))) }
}

/** `count` plates of layer 0 side by side, each with one screw of `color`, 140px apart. */
function screwRow (count: number, color: ScrewColorId, y = 300): ShapeSpec[] {
  return Array.from({ length: count }, (_, index) =>
    plate({
      id: `${color}${index}`,
      x: 170 + index * 140,
      y,
      radius: 100,
      color,
      screws: [{ color, u: 0, v: 0 }]
    })
  )
}

describe('validateLevel', () => {
  it('clears a board whose screws are all reachable', () => {
    const result = validateLevel(levelOf([...screwRow(3, 'red'), ...screwRow(3, 'blue', 600)]))

    expect(result.solvable).toBe(true)
    expect(result.reason).toBe('cleared')
    expect(result.problems).toEqual([])
    expect(result.totalScrews).toBe(6)
    expect(result.removedScrews).toBe(6)
    expect(result.accessibleAtStart).toBe(6)
    expect(result.boxesNeeded).toBe(2)
    // Both boxes are on screen from the first screw on, so nothing ever has to wait.
    expect(result.peakTrayUsage).toBe(0)
  })

  it('flags a plate that can never leave, and lets its screws be reached', () => {
    // A plate without screws is not "released" by anyone, so it is a structural problem. It also
    // blocks nothing: `BoardShape` only blocks while it still holds a screw, and the validator
    // uses the same rule - a dead end through layers is therefore impossible by construction.
    const result = validateLevel(
      levelOf([
        plate({
          id: 'bottom',
          x: 300,
          y: 500,
          radius: 200,
          color: 'green',
          screws: [
            { color: 'green', u: -0.65, v: 0 },
            { color: 'green', u: 0, v: 0 },
            { color: 'green', u: 0.65, v: 0 }
          ]
        }),
        plate({ id: 'top', x: 300, y: 400, layer: 1, radius: 160 })
      ])
    )

    expect(result.solvable).toBe(false)
    expect(result.reason).toBe('cleared')
    expect(result.accessibleAtStart).toBe(3)
    expect(result.problems).toEqual(['plate top: no screws, it would block the board forever'])
  })

  it('rejects a screw outside its own plate', () => {
    const result = validateLevel(
      levelOf([plate({ id: 'a', x: 400, y: 400, screws: [{ color: 'red', u: 3, v: 0 }] })])
    )

    expect(result.solvable).toBe(false)
    expect(result.problems).toContain('screw 0: outside its plate')
  })

  it('rejects two screws whose tap areas overlap', () => {
    const result = validateLevel(
      levelOf([
        plate({
          id: 'a',
          x: 400,
          y: 400,
          radius: 200,
          screws: [
            { color: 'red', u: 0, v: 0 },
            { color: 'blue', u: 0.2, v: 0 }
          ]
        })
      ])
    )

    expect(result.solvable).toBe(false)
    expect(result.reason).toBe('cleared')
    expect(result.problems.some((problem) => problem.includes('only 40px apart'))).toBe(true)
  })

  it('rejects a screw too close to the edge of its plate', () => {
    const result = validateLevel(
      levelOf([plate({ id: 'a', x: 400, y: 400, screws: [{ color: 'red', u: 0.9, v: 0 }] })])
    )

    expect(result.problems).toContain('screw 0: too close to the edge of its plate')
  })

  it('rejects a colour that has no box', () => {
    // Outside the palette: every `ScrewColorId` can be painted on a box, so an unknown colour has
    // to be forced through the type to reach the validator at all.
    const unknown = 'pink' as ScrewColorId
    const result = validateLevel(
      levelOf([
        plate({ id: 'a', x: 400, y: 400, color: unknown, screws: [{ color: unknown, u: 0, v: 0 }] })
      ])
    )

    expect(result.solvable).toBe(false)
    expect(result.problems).toContain('plate a: decorative colour "pink" has no box')
    expect(result.problems).toContain('plate a: screw colour "pink" has no box')
  })
})

/** Three screws in a row across a plate of radius 200: 130px either side of its centre. */
function triple (color: ScrewColorId): ShapeSpec['screws'] {
  return [
    { color, u: -0.65, v: 0 },
    { color, u: 0, v: 0 },
    { color, u: 0.65, v: 0 }
  ]
}

/** Six screws in a 94px grid, the most a plate of radius 200 can hold without crowding. */
function hexad (color: ScrewColorId): ShapeSpec['screws'] {
  return [
    { color, u: -0.47, v: -0.235 },
    { color, u: 0, v: -0.235 },
    { color, u: 0.47, v: -0.235 },
    { color, u: -0.47, v: 0.235 },
    { color, u: 0, v: 0.235 },
    { color, u: 0.47, v: 0.235 }
  ]
}

describe('the box queue', () => {
  it('rejects a phase that declares a box its screws cannot fill', () => {
    const result = validateLevel(levelOf(screwRow(3, 'red'), ['red', 'red']))

    expect(result.solvable).toBe(false)
    expect(result.boxesNeeded).toBe(2)
    expect(result.problems).toContain('box colour "red": 2 declared, 1 needed')
  })

  it('rejects a colour that does not fill a whole box', () => {
    // The box would keep two of its three slots empty forever, so the phase would end with an
    // unfinished box on screen. `requiredBoxes` rounds down, hence the zero it declares.
    const result = validateLevel(levelOf(screwRow(1, 'red')))

    expect(result.boxesNeeded).toBe(0)
    expect(result.problems).toContain(
      `screw colour "red": 1 screws, not a multiple of ${BOX_CAPACITY}`
    )
  })

  it('holds the screws whose box is still behind the queue', () => {
    // Green at the bottom, blue in the middle, red on top: the stack forces red, then blue, then
    // green. The declared queue starts with green and blue, so the three red screws have to wait
    // in the tray until the blue box completes and makes room for theirs.
    const result = validateLevel(
      levelOf(
        [
          plate({
            id: 'green',
            x: 300,
            y: 700,
            radius: 200,
            color: 'green',
            screws: triple('green')
          }),
          plate({
            id: 'blue',
            x: 300,
            y: 560,
            radius: 200,
            layer: 1,
            color: 'blue',
            screws: triple('blue')
          }),
          plate({
            id: 'red',
            x: 300,
            y: 420,
            radius: 200,
            layer: 2,
            color: 'red',
            screws: triple('red')
          })
        ],
        ['green', 'blue', 'red']
      )
    )

    expect(result.solvable).toBe(true)
    expect(result.reason).toBe('cleared')
    expect(result.boxesNeeded).toBe(3)
    expect(result.removedScrews).toBe(9)
    // The three red screws of the top plate waited together - one box holds them once it shows up.
    expect(result.peakTrayUsage).toBe(3)
  })

  it('loses the phase when the screws of a hidden box fill the tray', () => {
    // The top plate carries six blue screws and its two boxes come last in the queue, so all six
    // holes are taken before a red box shows up: the seventh screw has nowhere to go. Nothing in
    // the geometry forbids the move - the tray is what makes the phase unwinnable.
    const result = validateLevel(
      levelOf(
        [
          plate({
            id: 'green',
            x: 300,
            y: 720,
            radius: 200,
            color: 'green',
            screws: triple('green')
          }),
          plate({
            id: 'red',
            x: 300,
            y: 590,
            radius: 200,
            layer: 1,
            color: 'red',
            screws: triple('red')
          }),
          plate({
            id: 'blue',
            x: 300,
            y: 420,
            radius: 200,
            layer: 2,
            color: 'blue',
            screws: hexad('blue')
          })
        ],
        ['red', 'green', 'blue', 'blue']
      )
    )

    expect(result.solvable).toBe(false)
    expect(result.reason).toBe('tray-full')
    expect(result.removalOrder).toEqual([])
    expect(result.removedScrews).toBe(0)
    expect(result.totalScrews).toBe(12)
  })

  it('drains a whole phase of one colour, box after box', () => {
    const result = validateLevel(levelOf(screwRow(9, 'red')))

    expect(result.reason).toBe('cleared')
    expect(result.boxesNeeded).toBe(3)
    // Both boxes of the row are red from the start, so no screw ever waits.
    expect(result.peakTrayUsage).toBe(0)
  })

  it('never counts a screw twice, and never loses one on the way', () => {
    const level = generateLevel(60, 21).definition
    const result = validateLevel(level)

    expect(result.solvable).toBe(true)
    expect(result.reason).toBe('cleared')
    expect(new Set(result.removalOrder).size).toBe(result.totalScrews)
    expect(result.removedScrews).toBe(result.totalScrews)
    expect(result.peakTrayUsage).toBeLessThanOrEqual(TRAY_CAPACITY)
    // The boxes the phase declares are exactly the ones its screws need.
    expect(result.boxesNeeded).toBe(requiredBoxes(countScrews(collectScrews(level))).length)
  })
})

describe('removalOrder', () => {
  it('is a legal winning sequence under the shared rules', () => {
    const level = generateLevel(35, 11).definition
    const result = validateLevel(level)
    const screws = collectScrews(level)
    const remaining = level.shapes.map((shape) => shape.screws.length)

    // Replays the order with the same primitives the scene uses: if a step were illegal, the screw
    // would be blocked at the very moment the validator claims it can be taken out.
    const blockersNow = (): ReturnType<typeof toBlockingShape>[] =>
      level.shapes.flatMap((shape, index) =>
        remaining[index] > 0 ? [toBlockingShape(shape, true)] : []
      )

    const removed = new Set<number>()

    result.removalOrder.forEach((index, step) => {
      const screw = screws[index]
      const peers = screws.filter((peer) => !removed.has(peer.index))

      expect(removed.has(index), `screw ${index} removed twice`).toBe(false)
      expect(
        screwBlockReason(screw, blockersNow(), peers),
        `screw ${index} at step ${step} is blocked`
      ).toBeNull()

      removed.add(index)
      remaining[screw.shapeIndex] -= 1
    })

    expect(removed.size).toBe(screws.length)
    expect(result.removalOrder.length).toBe(screws.length)
  })

  it('digs out a buried screw only after the plate above it leaves', () => {
    const result = validateLevel(
      levelOf([
        plate({
          id: 'bottom',
          x: 300,
          y: 620,
          radius: 200,
          color: 'green',
          screws: triple('green')
        }),
        plate({
          id: 'top',
          x: 300,
          y: 500,
          radius: 200,
          layer: 1,
          color: 'red',
          screws: [
            { color: 'red', u: -0.575, v: -0.15 },
            { color: 'red', u: 0, v: -0.15 },
            { color: 'red', u: 0.575, v: -0.15 }
          ]
        })
      ])
    )

    expect(result.solvable).toBe(true)
    expect(result.accessibleAtStart).toBe(3)
    expect(result.removedScrews).toBe(6)
    // Top-down: the three screws of the plate above, then the three it was covering.
    expect(result.removalOrder.slice(0, 3)).toEqual([3, 4, 5])
    expect(result.removalOrder.slice(3)).toEqual([0, 1, 2])
  })
})

describe('collectScrews', () => {
  it('flattens the plates in order and keeps the world position of each screw', () => {
    const level = levelOf([
      plate({ id: 'a', x: 100, y: 200, screws: [{ color: 'red', u: 0, v: 0 }] }),
      plate({
        id: 'b',
        x: 400,
        y: 500,
        layer: 2,
        radius: 200,
        screws: [
          { color: 'blue', u: 0.5, v: 0 },
          { color: 'green', u: 0, v: -0.5 }
        ]
      })
    ])

    const screws = collectScrews(level)

    expect(screws.map((screw) => screw.index)).toEqual([0, 1, 2])
    expect(screws.map((screw) => screw.shapeIndex)).toEqual([0, 1, 1])
    expect(screws[0].point).toEqual({ x: 100, y: 200 })
    expect(screws[1].point).toEqual({ x: 500, y: 500 })
    expect(screws[2].point).toEqual({ x: 400, y: 400 })
    expect(screws[2].layer).toBe(2)
  })
})

describe('a generated phase', () => {
  it('comes out of the validator untouched and solvable', () => {
    const level = generateLevel(50, 6).definition
    const before = structuredClone(level)
    const result = validateLevel(level)

    expect(result.solvable).toBe(true)
    expect(level).toEqual(before)
  })
})

describe('a screw covered by another screw', () => {
  /**
   * Two plates of the same layer whose screws almost share a spot.
   *
   * The plate rule cannot catch this one - same layers never block - so the screw underneath can
   * only be protected by the screw-over-screw rule.
   */
  const level = levelOf([
    plate({
      id: 'under',
      x: 300,
      y: 400,
      radius: 100,
      screws: [{ color: 'red', u: 0, v: 0 }]
    }),
    plate({
      id: 'over',
      x: 340,
      y: 400,
      radius: 100,
      color: 'blue',
      screws: [{ color: 'blue', u: 0, v: 0 }]
    })
  ])

  it('cannot be removed until the screw in front of it is gone', () => {
    const result = validateLevel(level)

    // Only the screw on top is reachable; the one underneath waits for it.
    expect(result.accessibleAtStart).toBe(1)
    expect(result.removalOrder).toEqual([1, 0])
    expect(result.removedScrews).toBe(result.totalScrews)
  })

  it('is reported as a board the generator would never build', () => {
    // Two screws 40px apart put two tap areas under the same finger, so the board is rejected
    // even though it can be dismantled.
    expect(validateLevel(level).problems).toContain('screws 0 and 1: only 40px apart')
    expect(validateLevel(level).solvable).toBe(false)
  })
})
