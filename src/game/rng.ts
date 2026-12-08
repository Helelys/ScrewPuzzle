/**
 * Pseudo-random numbers with a seed.
 *
 * The whole procedural system takes its randomness from here: `Math.random` is never called by
 * the generator, so the same seed always rebuilds the same phase. The algorithm is mulberry32 -
 * 32-bit integer arithmetic only, identical on every engine and platform - wrapped in a small
 * interface that reads like the decisions the generator actually makes ("pick a kind", "shuffle
 * the plates", "is this point far enough from the others").
 */
export interface Rng {
  /** Next float in `[0, 1)`. */
  next (): number
  /** Integer in the inclusive range `[min, max]`. */
  int (min: number, max: number): number
  /** Float in `[min, max)`. */
  range (min: number, max: number): number
  /** `true` with the given probability (0..1). */
  chance (probability: number): boolean
  /** Uniform pick from a non-empty list. */
  pick<T> (items: readonly T[]): T
  /** A new array with the same items in a random order (Fisher-Yates). */
  shuffle<T> (items: readonly T[]): T[]
}

/** Value of `2 ** 32`, used to turn the 32-bit state into a float. */
const UINT32_RANGE = 4294967296

/** Truncates any number into the unsigned 32-bit domain the generator works in. */
export function normalizeSeed (seed: number): number {
  if (!Number.isFinite(seed)) {
    return 0
  }

  return Math.abs(Math.trunc(seed)) % UINT32_RANGE
}

/**
 * Combines a seed with a salt into a new seed.
 *
 * The generator uses it to derive "the same seed with a deterministic variation" for every
 * retry, and the campaign uses it to derive the seed of the next phase from the current one -
 * which is what makes a whole run reproducible from a single number.
 */
export function mixSeed (seed: number, salt: number): number {
  let hash = (normalizeSeed(seed) ^ Math.imul(normalizeSeed(salt) + 0x9e3779b9, 0x85ebca6b)) >>> 0

  hash = Math.imul(hash ^ (hash >>> 16), 0xc2b2ae35) >>> 0
  hash = (hash ^ (hash >>> 13)) >>> 0

  return hash
}

/** FNV-1a hash of a text, so a readable seed (`?seed=teste-1`) is also a reproducible number. */
export function hashString (text: string): number {
  let hash = 2166136261

  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619) >>> 0
  }

  return hash >>> 0
}

/** Creates the generator for one seed. */
export function createRng (seed: number): Rng {
  let state = normalizeSeed(seed)

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0

    let value = state

    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)

    return ((value ^ (value >>> 14)) >>> 0) / UINT32_RANGE
  }

  return {
    next,

    int (min, max) {
      if (max <= min) {
        return min
      }

      return min + Math.floor(next() * (max - min + 1))
    },

    range (min, max) {
      if (max <= min) {
        return min
      }

      return min + next() * (max - min)
    },

    chance (probability) {
      return next() < probability
    },

    pick<T> (items: readonly T[]): T {
      if (items.length === 0) {
        throw new Error('Rng.pick called with an empty list')
      }

      return items[Math.min(items.length - 1, Math.floor(next() * items.length))]
    },

    shuffle<T> (items: readonly T[]): T[] {
      const copy = [...items]

      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1))
        const swap = copy[i]

        copy[i] = copy[j]
        copy[j] = swap
      }

      return copy
    }
  }
}
