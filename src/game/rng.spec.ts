import { describe, expect, it } from 'vitest'
import { createRng, hashString, mixSeed, normalizeSeed } from './rng'

/** Collects `count` values of a generator, so two runs can be compared as plain arrays. */
function sample (seed: number, count: number): number[] {
  const rng = createRng(seed)
  const values: number[] = []

  for (let i = 0; i < count; i++) {
    values.push(rng.next())
  }

  return values
}

describe('normalizeSeed', () => {
  it('maps any number into the unsigned 32-bit domain', () => {
    expect(normalizeSeed(0)).toBe(0)
    expect(normalizeSeed(42)).toBe(42)
    expect(normalizeSeed(-42)).toBe(42)
    expect(normalizeSeed(7.9)).toBe(7)
    expect(normalizeSeed(4294967296)).toBe(0)
    expect(normalizeSeed(4294967297)).toBe(1)
  })

  it('turns a non-finite seed into a usable one instead of poisoning the state', () => {
    expect(normalizeSeed(Number.NaN)).toBe(0)
    expect(normalizeSeed(Number.POSITIVE_INFINITY)).toBe(0)
    expect(normalizeSeed(Number.NEGATIVE_INFINITY)).toBe(0)
  })
})

describe('mixSeed', () => {
  it('is deterministic and stays in the unsigned 32-bit domain', () => {
    const first = mixSeed(1234, 7)

    expect(first).toBe(mixSeed(1234, 7))
    expect(Number.isInteger(first)).toBe(true)
    expect(first).toBeGreaterThanOrEqual(0)
    expect(first).toBeLessThan(4294967296)
  })

  it('separates salts and seeds, which is what makes retries independent', () => {
    expect(mixSeed(1234, 0)).not.toBe(mixSeed(1234, 1))
    expect(mixSeed(1234, 1)).not.toBe(mixSeed(1235, 1))
  })
})

describe('hashString', () => {
  it('is stable and differs for the seeds a player is likely to type', () => {
    expect(hashString('teste-1')).toBe(hashString('teste-1'))
    expect(hashString('teste-1')).not.toBe(hashString('teste-2'))
    expect(hashString('')).toBe(2166136261)
  })
})

describe('createRng', () => {
  it('replays the very same sequence for the same seed', () => {
    expect(sample(2024, 32)).toEqual(sample(2024, 32))
  })

  it('produces a different sequence for a different seed', () => {
    expect(sample(2024, 32)).not.toEqual(sample(2025, 32))
  })

  it('returns floats in [0, 1)', () => {
    for (const value of sample(99, 500)) {
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
  })

  it('keeps int inside its inclusive bounds and range below its upper bound', () => {
    const rng = createRng(7)

    for (let i = 0; i < 500; i++) {
      const int = rng.int(3, 9)
      const float = rng.range(3, 9)

      expect(Number.isInteger(int)).toBe(true)
      expect(int).toBeGreaterThanOrEqual(3)
      expect(int).toBeLessThanOrEqual(9)
      expect(float).toBeGreaterThanOrEqual(3)
      expect(float).toBeLessThan(9)
    }
  })

  it('degenerates to the lower bound when the range is empty', () => {
    const rng = createRng(1)

    expect(rng.int(5, 5)).toBe(5)
    expect(rng.int(5, 4)).toBe(5)
    expect(rng.range(5, 5)).toBe(5)
  })

  it('only returns `true` from chance() as often as allowed', () => {
    const rng = createRng(11)

    expect(rng.chance(0)).toBe(false)
    expect(rng.chance(1)).toBe(true)

    let hits = 0

    for (let i = 0; i < 1000; i++) {
      if (rng.chance(0.25)) {
        hits += 1
      }
    }

    expect(hits).toBeGreaterThan(150)
    expect(hits).toBeLessThan(350)
  })

  it('picks from the list it was given', () => {
    const rng = createRng(3)
    const items = ['a', 'b', 'c'] as const

    for (let i = 0; i < 50; i++) {
      expect(items).toContain(rng.pick(items))
    }

    expect(() => rng.pick([])).toThrow()
  })

  it('shuffles into a permutation of the input, deterministically', () => {
    const rng = createRng(5)
    const items = [0, 1, 2, 3, 4, 5, 6, 7]
    const first = rng.shuffle(items)

    expect(first).not.toBe(items)
    expect([...first].sort((a, b) => a - b)).toEqual(items)
    expect(createRng(5).shuffle(items)).toEqual(first)
    expect(items).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })
})
