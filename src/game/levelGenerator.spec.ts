import { describe, expect, it } from 'vitest'
import { BOX_CAPACITY, BOX_COLORS, PLAY_AREA, SCREW } from './constants'
import { getDifficulty } from './difficulty'
import {
  MAX_ATTEMPTS,
  generateFallbackLevel,
  generateLevel,
  generateLevelDefinition
} from './levelGenerator'
import { hashString } from './rng'
import type { LevelDefinition } from './types'
import { outlineBounds, shapeOutline, shapeWorldOutline } from '../systems/boardRules'
import { validateLevel } from '../systems/levelValidator'

/** Stages spread over the whole curve, so every band is exercised. */
const STAGES = [1, 2, 5, 8, 15, 22, 30, 41, 50, 63, 80, 120]

/** Seeds used for every stage; small numbers keep a failure readable. */
const SEEDS = [1, 2, 3, 17, 9001]

describe('generateLevel', () => {
  it('rebuilds the very same phase from the same stage and seed', () => {
    const first = generateLevel(9, 2024)
    const second = generateLevel(9, 2024)

    expect(second.definition).toEqual(first.definition)
    expect(second.validation.removalOrder).toEqual(first.validation.removalOrder)
    expect(second.attempts).toBe(first.attempts)
  })

  it('produces a different board for a different seed', () => {
    const first = generateLevel(9, 2024).definition
    const second = generateLevel(9, 2025).definition

    expect(second.shapes).not.toEqual(first.shapes)
  })

  it('echoes the stage and the normalised seed it was asked for', () => {
    const generated = generateLevel(0.4, -7)

    expect(generated.definition.stage).toBe(1)
    expect(generated.definition.seed).toBe(7)
    expect(generated).toEqual(generateLevel(1, 7))
  })

  it('only ever returns a board the validator accepts', () => {
    for (const stage of STAGES) {
      for (const seed of SEEDS) {
        const generated = generateLevel(stage, seed)
        const validation = validateLevel(generated.definition)

        expect(validation.solvable, `stage ${stage} seed ${seed}: ${validation.reason}`).toBe(true)
        expect(validation.problems).toEqual([])
        expect(validation.totalScrews).toBeGreaterThan(0)
        expect(validation.removedScrews).toBe(validation.totalScrews)
        expect(validation.accessibleAtStart).toBeGreaterThan(0)
        expect(generated.attempts).toBeGreaterThanOrEqual(1)
        expect(generated.attempts).toBeLessThanOrEqual(MAX_ATTEMPTS)
      }
    }
  })

  it('walks the whole curve and every board validates screw by screw', () => {
    // One seed per stage, the way a campaign hands them out: the exact walk `validateLevel` does
    // (accessibility + tray + boxes) has to finish every phase of the curve, not just samples.
    for (let stage = 1; stage <= 120; stage++) {
      const generated = generateLevel(stage, hashString(`fase-${stage}`))
      const validation = generated.validation
      const label = `stage ${stage} (${
        generated.usedFallback ? 'layout reserva' : `${generated.attempts} tentativas`
      })`

      expect(validation.solvable, `${label}: ${validation.reason}`).toBe(true)
      expect(validation.problems, label).toEqual([])
      expect(validation.removalOrder.length, label).toBe(validation.totalScrews)
      expect(validation.removedScrews, label).toBe(validation.totalScrews)
      expect(validation.totalScrews % BOX_CAPACITY, label).toBe(0)
      expect(validation.accessibleAtStart, label).toBeGreaterThan(0)
    }
  })

  it('gives every plate at least one screw and every screw a box', () => {
    const level = generateLevel(30, 77).definition

    for (const shape of level.shapes) {
      expect(shape.screws.length).toBeGreaterThanOrEqual(1)
      expect(BOX_COLORS).toContain(shape.color)

      for (const screw of shape.screws) {
        expect(BOX_COLORS).toContain(screw.color)
      }
    }
  })

  it('keeps every plate and every screw inside the play area', () => {
    for (const stage of STAGES) {
      const level = generateLevel(stage, 12345).definition

      for (const shape of level.shapes) {
        const bounds = outlineBounds(shapeWorldOutline(shape))
        const label = `stage ${stage} plate ${shape.id}`

        expect(bounds.minX, label).toBeGreaterThanOrEqual(PLAY_AREA.left - 1)
        expect(bounds.maxX, label).toBeLessThanOrEqual(PLAY_AREA.right + 1)
        expect(bounds.minY, label).toBeGreaterThanOrEqual(PLAY_AREA.top - 1)
        expect(bounds.maxY, label).toBeLessThanOrEqual(PLAY_AREA.bottom + 1)

        // The screws stay on their plate with room for the head and the rim.
        const outline = shapeOutline(shape)

        for (const screw of shape.screws) {
          expect(Math.hypot(screw.u, screw.v) * shape.radius).toBeLessThanOrEqual(
            Math.max(...outline.map((vert) => Math.hypot(vert.x, vert.y))) + 1
          )
          expect(screw.color).toBeTypeOf('string')
        }
      }
    }
  })

  it('places the plates the difficulty asked for', () => {
    for (const stage of STAGES) {
      const generated = generateLevel(stage, 5)

      if (!generated.usedFallback) {
        expect(generated.definition.shapes.length).toBe(getDifficulty(stage).shapeCount)
      }

      // The fallback deliberately shows fewer plates, but never a board without a puzzle.
      expect(generated.definition.shapes.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('hits the screw target of the phase, inside the tolerance the generator allows', () => {
    for (const stage of STAGES) {
      const generated = generateLevel(stage, 5)

      if (generated.usedFallback) {
        continue
      }

      const target = getDifficulty(stage).screwTarget

      expect(generated.validation.totalScrews, `stage ${stage}`).toBeLessThanOrEqual(target)
      expect(generated.validation.totalScrews, `stage ${stage}`).toBeGreaterThanOrEqual(
        Math.ceil(target * 0.8)
      )
    }
  })

  it('spreads the screws far enough apart to be tappable', () => {
    const screws = validateScrewSpacing(generateLevel(50, 3).definition)

    expect(screws.checked).toBeGreaterThan(0)
    expect(screws.closest).toBeGreaterThanOrEqual(SCREW.minGap)
  })

  it('never builds a board with more layers than the stage allows', () => {
    for (const stage of STAGES) {
      const level = generateLevel(stage, 42).definition
      const maxLayer = getDifficulty(stage).maxLayer

      for (const shape of level.shapes) {
        expect(shape.layer).toBeGreaterThanOrEqual(0)
        expect(shape.layer, `stage ${stage}`).toBeLessThanOrEqual(maxLayer)
      }
    }
  })

  it('paints the board with exactly the palette of its phase', () => {
    for (const stage of STAGES) {
      const colors = getDifficulty(stage).colors
      const generated = generateLevel(stage, 5)
      const unlocked = BOX_COLORS.slice(0, colors)
      const used = new Set<string>()

      for (const shape of generated.definition.shapes) {
        for (const screw of shape.screws) {
          // A phase never reaches past its own slice of the palette: colours unlock in order.
          expect(unlocked, `stage ${stage}: ${screw.color} is not unlocked`).toContain(screw.color)
          used.add(screw.color)
        }
      }

      // Every colour of the palette is on the board - a colour only arrives with a whole box of
      // its screws -, so the phase really plays with the colours the curve unlocked.
      if (!generated.usedFallback) {
        expect(used.size, `stage ${stage}`).toBe(colors)
      }
    }
  })

  it('ships whole boxes only, one box per group of three screws', () => {
    for (const stage of STAGES) {
      for (const seed of [3, 77]) {
        const generated = generateLevel(stage, seed)
        const screws = generated.validation.totalScrews

        expect(screws % BOX_CAPACITY, `stage ${stage} seed ${seed}`).toBe(0)
        expect(generated.definition.boxes.length).toBe(screws / BOX_CAPACITY)
      }
    }
  })

  it('lays the shapes out in layer order, so drawing needs no extra sort', () => {
    const level = generateLevel(30, 8).definition

    for (let i = 1; i < level.shapes.length; i++) {
      expect(level.shapes[i].layer).toBeGreaterThanOrEqual(level.shapes[i - 1].layer)
    }
  })
})

describe('generateFallbackLevel', () => {
  it('always returns a board the player can finish', () => {
    for (const stage of [1, 3, 5, 15, 30, 50, 80, 400]) {
      const generated = generateFallbackLevel(stage, 4242)

      expect(generated.usedFallback).toBe(true)
      expect(generated.attempts).toBe(MAX_ATTEMPTS)
      expect(generated.validation.solvable, `stage ${stage}`).toBe(true)
      expect(generated.validation.problems).toEqual([])
      expect(generated.validation.removedScrews).toBe(generated.validation.totalScrews)
      expect(generated.definition.stage).toBe(stage)
      expect(generated.definition.seed).toBe(4242)
      expect(generated.definition.shapes.length).toBeGreaterThanOrEqual(2)
    }
  })

  it('keeps the safe board inside the play area and in layer order', () => {
    const level = generateFallbackLevel(30, 99).definition

    for (let i = 0; i < level.shapes.length; i++) {
      const shape = level.shapes[i]
      const bounds = outlineBounds(shapeWorldOutline(shape))

      expect(bounds.minX).toBeGreaterThanOrEqual(PLAY_AREA.left - 1)
      expect(bounds.maxX).toBeLessThanOrEqual(PLAY_AREA.right + 1)
      expect(bounds.minY).toBeGreaterThanOrEqual(PLAY_AREA.top - 1)
      expect(bounds.maxY).toBeLessThanOrEqual(PLAY_AREA.bottom + 1)
      expect(shape.screws.length).toBeGreaterThanOrEqual(1)

      if (i > 0) {
        expect(shape.layer).toBeGreaterThanOrEqual(level.shapes[i - 1].layer)
      }
    }
  })

  it('is deterministic, so a retry rebuilds the same safe board', () => {
    expect(generateFallbackLevel(12, 7)).toEqual(generateFallbackLevel(12, 7))
  })

  it('never throws, whatever the stage asks for', () => {
    // The fallback is the last line of defence: it must not depend on the curve agreeing with it.
    for (let stage = 1; stage <= 120; stage++) {
      const generated = generateFallbackLevel(stage, 606)

      expect(generated.validation.solvable, `stage ${stage}`).toBe(true)
      expect(generated.definition.stage).toBe(stage)
      expect(generated.definition.boxes.length).toBe(
        generated.validation.totalScrews / BOX_CAPACITY
      )
    }
  })
})

describe('generateLevelDefinition', () => {
  it('returns the data only', () => {
    expect(generateLevelDefinition(4, 4)).toEqual(generateLevel(4, 4).definition)
  })

  it('copes with the seeds a real campaign hands it', () => {
    for (let index = 0; index < 32; index++) {
      const stage = 1 + (index * 7) % 90
      const seed = hashString(`fase-${index}`)
      const generated = generateLevel(stage, seed)

      expect(generated.validation.solvable, `stage ${stage} seed ${seed}`).toBe(true)
      expect(generated.definition.seed).toBe(seed)
    }
  })
})

/** Smallest gap between two screw centres of a level, plus how many screws were checked. */
function validateScrewSpacing (level: LevelDefinition): { closest: number; checked: number } {
  const points = level.shapes.flatMap((shape) =>
    shape.screws.map((screw) => ({
      x: shape.x + screw.u * shape.radius,
      y: shape.y + screw.v * shape.radius
    }))
  )

  let closest = Number.POSITIVE_INFINITY

  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      closest = Math.min(closest, Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y))
    }
  }

  return { closest, checked: points.length }
}
