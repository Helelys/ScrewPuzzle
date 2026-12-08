/**
 * Generation report: runs the whole pipeline over a matrix of stages and seeds.
 *
 * This is not a unit test - it is the measurement the unit tests cannot give: how often the first
 * layout is already good, how often a retry is needed, whether the safe fallback ever shows up and
 * how long a phase takes to build. Run it alone with `npm run report`.
 *
 * The thresholds at the end turn the measurement into a guard: if a change makes the generator
 * need the fallback for a noticeable share of the phases (or makes it slow), this spec fails.
 */
import { describe, expect, it } from 'vitest'
import { getDifficulty } from '../src/game/difficulty'
import { MAX_ATTEMPTS, generateLevel } from '../src/game/levelGenerator'
import type { GeneratedLevel } from '../src/game/levelGenerator'
import { validateLevel } from '../src/systems/levelValidator'

/** Stages spread over every band of `game/difficulty`. */
const STAGES = [1, 2, 3, 5, 8, 12, 15, 20, 25, 30, 38, 50, 65, 80, 100, 140]

/** Seeds generated per stage; 16 x 8 = 128 phases in total. */
const SEEDS_PER_STAGE = 8

/** One line of the report. */
interface StageReport {
  stage: number
  band: string
  phases: number
  plates: number
  screws: number
  layers: number
  freeShare: number
  targetShare: number
  meanAttempts: number
  fallbacks: number
  /** Phases the validator could not finish because the six holes of the tray ran out. */
  trayStalls: number
  meanMs: number
  maxMs: number
}

function measure (stage: number): StageReport {
  const difficulty = getDifficulty(stage)

  let plates = 0
  let screws = 0
  let layers = 0
  let freeShare = 0
  let attempts = 0
  let fallbacks = 0
  let trayStalls = 0
  let elapsed = 0
  let slowest = 0

  for (let index = 0; index < SEEDS_PER_STAGE; index++) {
    const seed = stage * 1000 + index
    const started = performance.now()
    const generated: GeneratedLevel = generateLevel(stage, seed)
    const took = performance.now() - started
    const validation = validateLevel(generated.definition)

    // A board that fails here would be a bug, not a tuning problem: fail loudly.
    expect(validation.solvable, `stage ${stage} seed ${seed}`).toBe(true)

    plates += generated.definition.shapes.length
    screws += validation.totalScrews
    layers += new Set(generated.definition.shapes.map((shape) => shape.layer)).size
    freeShare += validation.totalScrews === 0 ? 0 : validation.accessibleAtStart / validation.totalScrews
    attempts += generated.attempts
    fallbacks += generated.usedFallback ? 1 : 0
    trayStalls += validation.reason === 'tray-full' ? 1 : 0
    elapsed += took
    slowest = Math.max(slowest, took)
  }

  return {
    stage,
    band: difficulty.band,
    phases: SEEDS_PER_STAGE,
    plates: plates / SEEDS_PER_STAGE,
    screws: screws / SEEDS_PER_STAGE,
    layers: layers / SEEDS_PER_STAGE,
    freeShare: freeShare / SEEDS_PER_STAGE,
    targetShare: difficulty.accessibleShare,
    meanAttempts: attempts / SEEDS_PER_STAGE,
    fallbacks,
    trayStalls,
    meanMs: elapsed / SEEDS_PER_STAGE,
    maxMs: slowest
  }
}

/** Pads a cell to a fixed width, so the table lines up in any terminal. */
function cell (value: string | number, width: number): string {
  return String(value).padEnd(width, ' ')
}

function printTable (reports: readonly StageReport[]): void {
  const lines = [
    [
      cell('fase', 6),
      cell('banda', 15),
      cell('placas', 8),
      cell('pregos', 8),
      cell('camadas', 9),
      cell('livres', 8),
      cell('alvo', 7),
      cell('tent.', 7),
      cell('reserva', 9),
      cell('média', 8),
      cell('pior', 8)
    ].join(''),
    '-'.repeat(95)
  ]

  for (const report of reports) {
    lines.push(
      [
        cell(report.stage, 6),
        cell(report.band, 15),
        cell(report.plates.toFixed(1), 8),
        cell(report.screws.toFixed(1), 8),
        cell(report.layers.toFixed(1), 9),
        cell(`${Math.round(report.freeShare * 100)}%`, 8),
        cell(`${Math.round(report.targetShare * 100)}%`, 7),
        cell(report.meanAttempts.toFixed(2), 7),
        cell(report.fallbacks, 9),
        cell(`${report.meanMs.toFixed(1)}ms`, 8),
        cell(`${report.maxMs.toFixed(1)}ms`, 8)
      ].join('')
    )
  }

  console.log(`\n${lines.join('\n')}\n`)
}

describe('generation report', () => {
  it('validates a whole sweep of phases and prints the numbers', () => {
    const started = performance.now()
    const reports = STAGES.map(measure)
    const elapsed = performance.now() - started

    printTable(reports)

    const phases = reports.reduce((sum, report) => sum + report.phases, 0)
    const fallbacks = reports.reduce((sum, report) => sum + report.fallbacks, 0)
    const trayStalls = reports.reduce((sum, report) => sum + report.trayStalls, 0)
    const meanAttempts =
      reports.reduce((sum, report) => sum + report.meanAttempts * report.phases, 0) / phases
    const meanMs = reports.reduce((sum, report) => sum + report.meanMs * report.phases, 0) / phases
    const worst = Math.max(...reports.map((report) => report.maxMs))

    console.log(
      `\n${phases} fases geradas em ${Math.round(elapsed)}ms: ` +
        `${phases - fallbacks} geradas (${meanAttempts.toFixed(2)} tentativas em média), ` +
        `${fallbacks} no layout reserva, ${meanMs.toFixed(1)}ms por fase, ` +
        `pior caso ${worst.toFixed(1)}ms\n`
    )

    // The validator plays every phase through the six-hole tray: a phase it cannot finish that
    // way would be a board the player cannot win either.
    console.log(
      `bandeja de 6 buracos: ${phases - trayStalls}/${phases} fases solucionáveis, ` +
        `${trayStalls} travadas por falta de espaço\n`
    )

    // Guards: the generator has to stay fast and only reach for the fallback in a pinch.
    expect(fallbacks / phases).toBeLessThan(0.1)
    expect(trayStalls).toBe(0)
    expect(meanAttempts).toBeLessThan(MAX_ATTEMPTS / 2)
    expect(meanMs).toBeLessThan(120)
    expect(worst).toBeLessThan(600)

    // The difficulty has to show up on the board, not only in the config.
    const first = reports[0]
    const last = reports[reports.length - 1]

    expect(last.screws).toBeGreaterThan(first.screws)
    expect(last.plates).toBeGreaterThan(first.plates)
    expect(last.layers).toBeGreaterThan(first.layers)
  })
})
