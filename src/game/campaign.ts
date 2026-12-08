/**
 * Where the player is in the run, and where the next phase comes from.
 *
 * A phase is fully described by two numbers - the stage (which decides the difficulty) and the
 * seed (which decides every random choice of the board). This module owns those two numbers:
 * it starts a run, moves to the next phase, keeps the current position between page loads and
 * reads the optional `?stage=` / `?seed=` / `?debug=` parameters used while developing.
 *
 * The generator itself never looks at a clock or at `Math.random`; the only random decision in
 * the whole system is the seed of a *new* run, taken once here. From that number on everything
 * is reproducible: the same seed always rebuilds the same phase.
 */
import { hashString, mixSeed, normalizeSeed } from './rng'

/** Position of the player in the run: which phase, generated from which seed. */
export interface CampaignState {
  /** Phase number, from 1 upwards. */
  stage: number
  /** Seed of that phase. */
  seed: number
}

/** Phase the first run starts at. */
export const FIRST_STAGE = 1

/** Storage key. Versioned so a format change starts a new run instead of reading garbage. */
const STORAGE_KEY = 'screwpuzzle.campaign.v1'

/** The one random moment of the system: the seed of a brand new run. */
export function randomSeed (): number {
  return Math.floor(Math.random() * 0xffffffff)
}

/** A fresh run starting at {@link FIRST_STAGE}. */
export function createCampaign (seed: number = randomSeed()): CampaignState {
  return { stage: FIRST_STAGE, seed: normalizeSeed(seed) }
}

/**
 * The phase after `state`.
 *
 * The seed of the next phase is derived from the current one with `mixSeed`, so a whole run is
 * reproducible from the single number the player started with - which is exactly what a bug
 * report needs to reproduce a late phase.
 */
export function nextStage (state: CampaignState): CampaignState {
  const stage = Math.max(FIRST_STAGE, Math.trunc(state.stage)) + 1

  return { stage, seed: mixSeed(state.seed, stage) }
}

/**
 * The same phase again.
 *
 * A retry must rebuild the very same board - otherwise "tentar novamente" would quietly hand the
 * player an easier phase, and the reported seed would stop matching what is on screen.
 */
export function restartStage (state: CampaignState): CampaignState {
  return { stage: state.stage, seed: state.seed }
}

/**
 * The part of `Storage` this module needs.
 *
 * Declaring it here (instead of using the DOM `Storage` type) keeps the module usable in a plain
 * test environment and lets a spec pass a two-line fake.
 */
export interface KeyValueStore {
  getItem (key: string): string | null
  setItem (key: string, value: string): void
  removeItem (key: string): void
}

/**
 * `localStorage` when the environment has one and allows it, `null` otherwise.
 *
 * Private windows and some embedded browsers throw on access, and the game has to keep working
 * without saving anything - a phase that cannot be remembered is a nuisance, not a crash.
 */
function defaultStore (): KeyValueStore | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null
    }

    return localStorage
  } catch {
    return null
  }
}

/** Reads a stage number out of stored data, `null` when it is not a valid one. */
function parseStoredStage (value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null
  }

  const stage = Math.trunc(value)

  return stage >= FIRST_STAGE ? stage : null
}

/**
 * The saved phase, or a fresh run when there is nothing saved.
 *
 * Both halves are validated: a hand-edited or truncated `localStorage` entry falls back to a new
 * run instead of building a board from `NaN`.
 */
export function loadCampaign (
  store: KeyValueStore | null = defaultStore(),
  fallbackSeed: number = randomSeed()
): CampaignState {
  if (store === null) {
    return createCampaign(fallbackSeed)
  }

  try {
    const raw = store.getItem(STORAGE_KEY)

    if (raw === null) {
      return createCampaign(fallbackSeed)
    }

    const parsed: unknown = JSON.parse(raw)

    if (typeof parsed !== 'object' || parsed === null) {
      return createCampaign(fallbackSeed)
    }

    const record = parsed as { stage?: unknown; seed?: unknown }
    const stage = parseStoredStage(record.stage)
    const seed = typeof record.seed === 'number' ? normalizeSeed(record.seed) : null

    if (stage === null || seed === null) {
      return createCampaign(fallbackSeed)
    }

    return { stage, seed }
  } catch {
    return createCampaign(fallbackSeed)
  }
}

/** Saves the current position, silently doing nothing when there is no usable storage. */
export function saveCampaign (
  state: CampaignState,
  store: KeyValueStore | null = defaultStore()
): void {
  if (store === null) {
    return
  }

  try {
    store.setItem(STORAGE_KEY, JSON.stringify({ stage: state.stage, seed: state.seed }))
  } catch {
    // A full quota must never take the game down with it.
  }
}

/** Development switches read from the URL. */
export interface LaunchOptions {
  /** `?stage=12` - jump straight to a phase. */
  stage: number | null
  /** `?seed=1234` or `?seed=triangulo` - rebuild a known board. */
  seed: number | null
  /** `?debug=1` - show the seed of the current phase on screen. */
  debug: boolean
}

/** A text seed (`?seed=teste-1`) is hashed, so a readable name is also a reproducible board. */
function parseSeed (value: string | null): number | null {
  if (value === null || value.trim() === '') {
    return null
  }

  const text = value.trim()

  return /^\d+$/.test(text) ? normalizeSeed(Number(text)) : hashString(text)
}

/**
 * Reads the query string of the page.
 *
 * Kept as a pure function of the query string (instead of reading `window` here) so the parsing
 * can be exercised head-less; the scene hands in `window.location.search`.
 */
export function parseLaunchOptions (search: string): LaunchOptions {
  const params = new URLSearchParams(search)
  const stageParam = params.get('stage')
  const stage = stageParam === null ? null : Number(stageParam)
  const debugParam = params.get('debug')

  return {
    stage: stage !== null && Number.isInteger(stage) && stage >= FIRST_STAGE ? stage : null,
    seed: parseSeed(params.get('seed')),
    debug: debugParam !== null && debugParam !== '0' && debugParam !== 'false'
  }
}

/**
 * Overrides the saved position with the launch parameters.
 *
 * Meant for development only: with nothing in the URL the saved position wins, so a normal
 * reload keeps the player on the phase they were playing. A `?stage=` without a `?seed=` derives
 * a seed from the saved one, so the same jump always rebuilds the same board.
 */
export function applyLaunchOptions (base: CampaignState, options: LaunchOptions): CampaignState {
  const seed =
    options.seed ?? (options.stage === null ? base.seed : mixSeed(base.seed, options.stage))

  return { stage: options.stage ?? base.stage, seed }
}
