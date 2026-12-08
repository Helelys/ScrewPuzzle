import { describe, expect, it } from 'vitest'
import {
  FIRST_STAGE,
  applyLaunchOptions,
  createCampaign,
  loadCampaign,
  nextStage,
  parseLaunchOptions,
  randomSeed,
  restartStage,
  saveCampaign
} from './campaign'
import type { KeyValueStore } from './campaign'
import { hashString, mixSeed } from './rng'

/** Two-line `Storage` stand-in: enough for the campaign, and it keeps the tests head-less. */
class MemoryStore implements KeyValueStore {
  readonly data = new Map<string, string>()

  getItem (key: string): string | null {
    return this.data.get(key) ?? null
  }

  setItem (key: string, value: string): void {
    this.data.set(key, value)
  }

  removeItem (key: string): void {
    this.data.delete(key)
  }
}

describe('campaign position', () => {
  it('starts a fresh run at the first phase', () => {
    expect(createCampaign(4242)).toEqual({ stage: FIRST_STAGE, seed: 4242 })
    expect(FIRST_STAGE).toBe(1)
  })

  it('derives the seed of the next phase from the current one', () => {
    const first = createCampaign(4242)
    const second = nextStage(first)

    expect(second.stage).toBe(2)
    expect(second.seed).toBe(mixSeed(4242, 2))
    expect(second.seed).not.toBe(first.seed)

    // The whole run is reproducible from the first seed alone.
    const third = nextStage(second)

    expect(third.stage).toBe(3)
    expect(third.seed).toBe(mixSeed(second.seed, 3))

    const seeds = new Set([first.seed, second.seed, third.seed])

    expect(seeds.size).toBe(3)
  })

  it('keeps a retry on the very same board', () => {
    const state = { stage: 7, seed: 999 }

    expect(restartStage(state)).toEqual({ stage: 7, seed: 999 })
    expect(restartStage(state)).not.toBe(state)
  })

  it('generates seeds inside the 32-bit domain', () => {
    for (let i = 0; i < 50; i++) {
      const seed = randomSeed()

      expect(Number.isInteger(seed)).toBe(true)
      expect(seed).toBeGreaterThanOrEqual(0)
      expect(seed).toBeLessThan(4294967296)
    }
  })
})

describe('saved progress', () => {
  it('round-trips through the store', () => {
    const store = new MemoryStore()

    saveCampaign({ stage: 12, seed: 777 }, store)

    expect(loadCampaign(store, 1)).toEqual({ stage: 12, seed: 777 })
  })

  it('falls back to a new run when there is nothing saved', () => {
    expect(loadCampaign(new MemoryStore(), 555)).toEqual({ stage: 1, seed: 555 })
    expect(loadCampaign(null, 555)).toEqual({ stage: 1, seed: 555 })
  })

  it('survives a truncated or hand-edited entry instead of building a board from garbage', () => {
    const broken = new MemoryStore()

    broken.setItem('screwpuzzle.campaign.v1', '{"stage":')

    expect(loadCampaign(broken, 321)).toEqual({ stage: 1, seed: 321 })

    const wrongShape = new MemoryStore()

    wrongShape.setItem('screwpuzzle.campaign.v1', '[1,2,3]')

    expect(loadCampaign(wrongShape, 321)).toEqual({ stage: 1, seed: 321 })

    const wrongTypes = new MemoryStore()

    wrongTypes.setItem('screwpuzzle.campaign.v1', '{"stage":"12","seed":"abc"}')

    expect(loadCampaign(wrongTypes, 321)).toEqual({ stage: 1, seed: 321 })

    const impossibleStage = new MemoryStore()

    impossibleStage.setItem('screwpuzzle.campaign.v1', '{"stage":0,"seed":8}')

    expect(loadCampaign(impossibleStage, 321)).toEqual({ stage: 1, seed: 321 })
  })

  it('normalises the stored numbers it does accept', () => {
    const store = new MemoryStore()

    store.setItem('screwpuzzle.campaign.v1', '{"stage":9.8,"seed":-4}')

    expect(loadCampaign(store, 1)).toEqual({ stage: 9, seed: 4 })
  })

  it('does nothing (and does not throw) without a usable store', () => {
    expect(() => saveCampaign({ stage: 3, seed: 3 }, null)).not.toThrow()
  })
})

describe('parseLaunchOptions', () => {
  it('ignores an empty query string', () => {
    expect(parseLaunchOptions('')).toEqual({ stage: null, seed: null, debug: false })
    expect(parseLaunchOptions('?')).toEqual({ stage: null, seed: null, debug: false })
  })

  it('reads stage, seed and debug', () => {
    expect(parseLaunchOptions('?stage=12&seed=999&debug=1')).toEqual({
      stage: 12,
      seed: 999,
      debug: true
    })
  })

  it('hashes a readable seed, so `?seed=triangulo` is a reproducible board', () => {
    expect(parseLaunchOptions('?seed=triangulo').seed).toBe(hashString('triangulo'))
  })

  it('rejects stages that are not a positive integer', () => {
    expect(parseLaunchOptions('?stage=0').stage).toBeNull()
    expect(parseLaunchOptions('?stage=-3').stage).toBeNull()
    expect(parseLaunchOptions('?stage=abc').stage).toBeNull()
    expect(parseLaunchOptions('?stage=2.5').stage).toBeNull()
    expect(parseLaunchOptions('?seed=').seed).toBeNull()
  })

  it('treats `debug=0` and `debug=false` as off', () => {
    expect(parseLaunchOptions('?debug=0').debug).toBe(false)
    expect(parseLaunchOptions('?debug=false').debug).toBe(false)
    expect(parseLaunchOptions('?debug').debug).toBe(true)
  })
})

describe('applyLaunchOptions', () => {
  const saved = { stage: 4, seed: 2024 }

  it('keeps the saved position when the URL says nothing', () => {
    expect(applyLaunchOptions(saved, parseLaunchOptions(''))).toEqual(saved)
  })

  it('lets the URL win when it does say something', () => {
    expect(applyLaunchOptions(saved, parseLaunchOptions('?stage=20&seed=5'))).toEqual({
      stage: 20,
      seed: 5
    })
  })

  it('derives a stable seed for a `?stage=` jump', () => {
    expect(applyLaunchOptions(saved, parseLaunchOptions('?stage=20'))).toEqual({
      stage: 20,
      seed: mixSeed(2024, 20)
    })
  })

  it('keeps the saved stage for a `?seed=` replay', () => {
    expect(applyLaunchOptions(saved, parseLaunchOptions('?seed=abc'))).toEqual({
      stage: 4,
      seed: hashString('abc')
    })
  })
})
