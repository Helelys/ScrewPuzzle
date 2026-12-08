import Phaser from 'phaser'
import {
  applyLaunchOptions,
  createCampaign,
  loadCampaign,
  nextStage,
  parseLaunchOptions,
  restartStage,
  saveCampaign
} from '../game/campaign'
import type { CampaignState } from '../game/campaign'
import {
  COLORS,
  FONT_FAMILY,
  GAME_HEIGHT,
  GAME_WIDTH,
  LAYOUT,
  TRAY_CAPACITY
} from '../game/constants'
import { generateLevel } from '../game/levelGenerator'
import type { LevelDefinition } from '../game/types'
import { BoardShape } from '../objects/boardShape'
import { SCREW_SELECTED } from '../objects/screw'
import type { Screw } from '../objects/screw'
import { StorageBoxes, STORED_SCREW_SCALE } from '../objects/storageBoxes'
import { StorageTray, TRAY_DEPTH, TRAY_SCREW_SCALE } from '../objects/tray'
import { completeBox, createStorage, drainTray, reserveTraySlot } from '../systems/storage'
import type { StorageState } from '../systems/storage'

/** Bands of the layout, resolved from the shared constants. */
const PLAY_TOP = LAYOUT.hudHeight
const PLAY_BOTTOM = LAYOUT.playAreaBottom
const PLAY_HEIGHT = PLAY_BOTTOM - PLAY_TOP
const PLAY_CENTER_Y = PLAY_TOP + PLAY_HEIGHT / 2
const BOARD_LEFT = LAYOUT.boardMargin
const BOARD_RIGHT = GAME_WIDTH - LAYOUT.boardMargin
const BOARD_WIDTH = BOARD_RIGHT - BOARD_LEFT
const FLOOR_CENTER_Y = PLAY_BOTTOM + LAYOUT.floorHeight / 2

const HUD_DEPTH = 400
const OVERLAY_DEPTH = 1200

/** How long a released plate is given to tumble before it fades out. */
const PLATE_SETTLE_DELAY = 1150

/** `win`/`lose` once the level is over, `null` while the board is still playable. */
type Outcome = 'win' | 'lose'

/** Key of the scene inside Phaser. Exported so a game adapter never repeats the string. */
export const MAIN_SCENE_KEY = 'MainScene'

/** `Fase 03` - the phase number as the player reads it. */
function phaseLabel (stage: number): string {
  return `FASE ${String(stage).padStart(2, '0')}`
}


/**
 * Main scene: plays one generated phase at a time.
 *
 * The scene is the flow controller only. It asks `game/levelGenerator` for the board of the
 * current campaign position, turns taps into moves and decides when the phase is over; the rules
 * themselves live in `systems/accessibility` (which screw is reachable), in `systems/storage`
 * (which hole of the tray and which slot of which box a screw goes to) and in `BoardShape` (a
 * plate hangs while it has a screw and falls when it has none).
 *
 * Every move is the same move: one accessible screw comes out of its plate and lands in the tray,
 * the plate reacts with a swing, and the screw travels on to the box of its own colour as soon as
 * that box has room. If it was the last screw of the plate, the plate loses its support and falls.
 *
 * Progression is two numbers (see `game/campaign`): restarting a phase rebuilds the very same
 * board with a clean storage, while winning derives the next stage and its seed and starts it
 * with a fresh scene run.
 */
export class MainScene extends Phaser.Scene {
  private shapes: BoardShape[] = []
  private boxes!: StorageBoxes
  private tray!: StorageTray
  /** Screw sitting in each hole of the tray, or `null` while the hole is free. */
  private trayScrews: (Screw | null)[] = []
  /** The tray and the boxes of the phase as plain data: the rules live in `systems/storage`. */
  private storage: StorageState = createStorage()
  /** One move at a time: the blocking map is recomputed on a settled board. */
  private isBusy = false
  /** `true` while a moved screw is still flying into the tray; `pump` waits for it to land. */
  private landing = false
  private outcome: Outcome | null = null
  /** Position in the run; `create` only overrides it on the very first run of the instance. */
  private campaign: CampaignState = createCampaign()
  /** `true` once the campaign was resolved against the storage and the URL. */
  private launched = false
  /** `?debug=1`: shows the seed of the phase on screen, for bug reports. */
  private showSeed = false
  /** Screws taken out of this phase, reported on the win overlay. */
  private moves = 0

  constructor () {
    super(MAIN_SCENE_KEY)
  }

  /**
   * `true` while a phase is being played and not finished.
   *
   * The platform shell asks this before leaving the game: a board the player has not touched yet
   * is worth no confirmation, while a match that already has a move on screen is. The rule lives
   * here - the shell never looks at screws, boxes or the tray.
   */
  get isMatchInProgress (): boolean {
    return this.outcome === null && this.moves > 0
  }

  create (): void {
    // `scene.restart()` reuses the instance, so every field is reset here.
    this.shapes = []
    this.isBusy = false
    this.landing = false
    this.outcome = null
    this.moves = 0
    // A retry hands the player the very same board *and* a clean storage: six free holes and a box
    // row built from scratch. Nothing survives from the previous attempt. The phase queue is only
    // known after the level is generated, so the real storage is created a few lines below.
    this.storage = createStorage()
    this.trayScrews = new Array<Screw | null>(TRAY_CAPACITY).fill(null)

    this.prepareCampaign()

    const generated = generateLevel(this.campaign.stage, this.campaign.seed)
    const level = generated.definition

    // The seed is the only thing a bug report needs: it rebuilds this exact board, stage and all.
    console.info(
      `[ScrewPuzzle] ${phaseLabel(this.campaign.stage)} · seed ${this.campaign.seed} · ` +
        `${level.shapes.length} placas · ${generated.validation.totalScrews} pregos · ` +
        `${level.boxes.length} caixas · ` +
        `${generated.attempts} tentativa(s)${generated.usedFallback ? ' · layout reserva' : ''}`
    )

    this.drawBoard()
    this.createStaticBodies()
    this.drawHud()

    // The storage is born from the boxes the phase declares: the first ones are already on screen,
    // the rest wait in the queue for a completed box to hand its position over.
    this.storage = createStorage(level.boxes)
    this.tray = new StorageTray(this)
    this.boxes = new StorageBoxes(this, (position) => this.handleBoxCompleted(position))
    this.tray.paint(this.storage.tray)
    this.boxes.sync(this.storage)

    this.buildLevel(level)
  }

  update (_time: number, delta: number): void {
    for (const shape of this.shapes) {
      // A plate that is still holding screws swings; a released one is clamped to sane limits.
      shape.stepSway(delta)
      shape.restrictMotion()
    }
  }

  /**
   * Resolves the phase to play: saved progress first, then the `?stage=` / `?seed=` overrides.
   *
   * Runs once per scene instance, so `scene.restart()` (retry, or the next phase after a win)
   * keeps whatever `this.campaign` was set to. `?debug=1` only affects the extra HUD line.
   */
  private prepareCampaign (): void {
    if (this.launched) {
      return
    }

    const options = parseLaunchOptions(window.location.search)

    this.campaign = applyLaunchOptions(loadCampaign(), options)
    this.showSeed = options.debug
    this.launched = true

    saveCampaign(this.campaign)
  }

  /** Play area panel and the floor bar the released plates land on. */
  private drawBoard (): void {
    this.add
      .rectangle(GAME_WIDTH / 2, PLAY_CENTER_Y, BOARD_WIDTH, PLAY_HEIGHT, COLORS.board)
      .setStrokeStyle(4, COLORS.boardEdge)

    this.add
      .rectangle(GAME_WIDTH / 2, FLOOR_CENTER_Y, BOARD_WIDTH, LAYOUT.floorHeight, COLORS.floor)
      .setStrokeStyle(4, COLORS.floorEdge)
  }

  /**
   * Static Matter bodies: the floor plus two invisible walls.
   *
   * They exist from the first frame so a plate that is released can never leave the board,
   * and they are the only physics running while the level is being played.
   */
  private createStaticBodies (): void {
    this.matter.add.rectangle(GAME_WIDTH / 2, FLOOR_CENTER_Y, BOARD_WIDTH, LAYOUT.floorHeight, {
      isStatic: true,
      friction: 0.9,
      label: 'floor'
    })

    this.matter.add.rectangle(BOARD_LEFT, PLAY_CENTER_Y, LAYOUT.wallThickness, PLAY_HEIGHT, {
      isStatic: true,
      label: 'wall-left'
    })

    this.matter.add.rectangle(BOARD_RIGHT, PLAY_CENTER_Y, LAYOUT.wallThickness, PLAY_HEIGHT, {
      isStatic: true,
      label: 'wall-right'
    })
  }

  /**
   * Title and phase number; the rest of the top band belongs to the boxes.
   *
   * With `?debug=1` the seed of the phase is printed in the free corner on the left - small,
   * muted and out of the way of a normal player, but there when a phase has to be reproduced.
   */
  private drawHud (): void {
    this.add
      .text(GAME_WIDTH / 2, 44, 'SCREW PUZZLE', {
        fontFamily: FONT_FAMILY,
        fontSize: '28px',
        fontStyle: 'bold',
        color: COLORS.title
      })
      .setOrigin(0.5)
      .setDepth(HUD_DEPTH)

    this.add
      .text(GAME_WIDTH - LAYOUT.boardMargin, 44, phaseLabel(this.campaign.stage), {
        fontFamily: FONT_FAMILY,
        fontSize: '20px',
        fontStyle: 'bold',
        color: COLORS.muted
      })
      .setOrigin(1, 0.5)
      .setDepth(HUD_DEPTH)

    if (this.showSeed) {
      this.add
        .text(LAYOUT.boardMargin, 44, `seed ${this.campaign.seed}`, {
          fontFamily: FONT_FAMILY,
          fontSize: '15px',
          color: COLORS.muted
        })
        .setOrigin(0, 0.5)
        .setDepth(HUD_DEPTH)
    }
  }

  /**
   * Instantiates every plate of the level, bottom layer first.
   *
   * The index passed to each plate is its position in the level definition, not in the sorted
   * list: the draw order of two screws of the same layer is decided by that number, and it has
   * to be the very number `levelValidator` uses when it simulates the same board.
   */
  private buildLevel (level: LevelDefinition): void {
    const specs = level.shapes
      .map((spec, index) => ({ spec, index }))
      .sort((a, b) => a.spec.layer - b.spec.layer)

    for (const { spec, index } of specs) {
      const shape = new BoardShape(this, spec, index)

      for (const screw of shape.screws) {
        screw.on(SCREW_SELECTED, this.handleScrewSelected, this)
      }

      this.shapes.push(shape)
    }

    this.refreshAccessibility()
  }

  /** Recomputes which screws are reachable from the current state of the board. */
  private refreshAccessibility (): void {
    BoardShape.refreshAccessibility(this.shapes)
  }

  /**
   * A tap on a reachable screw: it leaves its plate and lands in the tray.
   *
   * Three rules meet here. The board only cares about *overlap*: a covered screw cannot be
   * tapped at all. The tray only cares about *space*: a screw always takes a hole first, and
   * with all six holes taken there is nowhere for it to go - that is the losing move. The boxes
   * only care about *colour*, and they take over from the tray on their own (`pump`).
   */
  private handleScrewSelected (screw: Screw): void {
    if (this.isBusy || this.outcome !== null) {
      return
    }

    const shape = this.shapes.find((candidate) => candidate.owns(screw))

    // A screw that is covered by a plate or by another screw is never a move: its hit area is
    // off while it is blocked, and this guard keeps that true even for the frame it got covered.
    if (shape === undefined || screw.isBlocked) {
      return
    }

    const slot = reserveTraySlot(this.storage, screw.color)

    if (slot === null) {
      // The level is already won when the last plate is on its way out: the win has priority
      // and a stray tap must not turn it into a loss.
      if (this.isBoardCleared) {
        return
      }

      this.tray.flashFull()
      this.finish('lose')

      return
    }

    this.isBusy = true
    this.landing = true
    this.moves += 1

    // The plate reacts to the removal at once, but keeps hanging from the screws it still has.
    shape.removeScrew(screw)
    this.refreshAccessibility()

    this.trayScrews[slot] = screw
    this.tray.paint(this.storage.tray)

    const hole = this.tray.slotCenter(slot)

    // Above the tray from the very first frame of the flight, or the bar would hide it on the way.
    screw.setDepth(TRAY_DEPTH + 2)

    screw.flyTo(hole.x, hole.y, TRAY_SCREW_SCALE, () => {
      this.landing = false
      this.tray.pulse(slot)
      // The screw is in the tray: from here on the boxes decide if it can move on right away.
      this.pump()
      this.endTurn()
    })

    // Only the very last screw takes the plate down; it stops blocking the plates below even
    // while it is still falling.
    if (!shape.hasScrews) {
      shape.drop()
      this.refreshAccessibility()
      this.schedulePlateCleanup(shape)
    }
  }

  /**
   * Moves every screw the tray can hand over to its box.
   *
   * Called whenever something may have changed: a screw just landed in the tray, or a box just
   * handed its position over to the next one of the queue. Only the screws a *visible* box
   * accepted leave their hole; the others wait there - nothing is ever lost or overwritten -
   * until a box of their colour shows up.
   *
   * While a moved screw is still on its way into the tray nothing is drained: retargeting it
   * mid-flight would cancel the callback that ends the move. The landing pumps again, so the
   * delay is at most the length of one flight.
   */
  private pump (): void {
    if (this.landing) {
      return
    }

    const transfers = drainTray(this.storage)

    for (const transfer of transfers) {
      const screw = this.trayScrews[transfer.traySlot]

      if (screw === null) {
        continue
      }

      this.trayScrews[transfer.traySlot] = null
      this.boxes.adopt(screw, transfer.box, transfer.boxSlot)

      const target = this.boxes.slotCenter(transfer.box, transfer.boxSlot)

      screw.flyTo(target.x, target.y, STORED_SCREW_SCALE, () => {
        if (transfer.completes) {
          this.boxes.complete(transfer.box)
        }
      })
    }

    this.tray.paint(this.storage.tray)
  }

  /**
   * A box finished its completion: its position is free, so the next box of the queue takes it
   * and the screws that were waiting for that colour may come over.
   */
  private handleBoxCompleted (position: number): void {
    completeBox(this.storage, position)
    this.boxes.sync(this.storage)
    this.pump()
  }

  /** Gives a released plate time to land before it fades out of the board. */
  private schedulePlateCleanup (shape: BoardShape): void {
    this.time.delayedCall(PLATE_SETTLE_DELAY, () => {
      shape.clear(() => this.checkOutcome())
    })
  }

  private endTurn (): void {
    this.isBusy = false
    this.checkOutcome()
  }

  /** `true` when no plate has a screw left, that is, the win is already on its way. */
  private get isBoardCleared (): boolean {
    return this.shapes.every((shape) => shape.isCompleted)
  }

  /**
   * Decides the outcome of the level.
   *
   * Only the win is checked here: it needs every plate empty *and* gone, so the player watches
   * the last plate land instead of an overlay on top of a fall - the cleanup of each released
   * plate calls back here. The loss is decided by the move itself, in `handleScrewSelected`.
   */
  private checkOutcome (): void {
    if (this.outcome !== null) {
      return
    }

    const allCleared = this.shapes.every((shape) => shape.state === 'cleared')

    if (this.isBoardCleared && allCleared) {
      this.finish('win')
    }
  }

  private finish (outcome: Outcome): void {
    this.outcome = outcome
    this.isBusy = true

    this.showOutcome(outcome)
  }

  /**
   * Scrim with the result and the button that continues the run; it also swallows further taps
   * on the board.
   *
   * The win hands out the next phase (new stage, derived seed); the loss offers the same phase
   * again, because the board is already known to be solvable and the player deserves to finish
   * the one they were looking at.
   */
  private showOutcome (outcome: Outcome): void {
    const won = outcome === 'win'
    const accentText = won ? COLORS.success : COLORS.failure
    const accentFill = won ? COLORS.successFill : COLORS.failureFill
    const nextPhase = nextStage(this.campaign)

    const scrim = this.add
      .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, COLORS.scrim, 0.78)
      .setInteractive()

    const panel = this.add
      .rectangle(GAME_WIDTH / 2, 600, 580, 360, COLORS.board)
      .setStrokeStyle(4, COLORS.boardEdge)

    const title = this.add
      .text(GAME_WIDTH / 2, 508, won ? 'FASE CONCLUÍDA!' : 'BANDEJA CHEIA!', {
        fontFamily: FONT_FAMILY,
        fontSize: '40px',
        fontStyle: 'bold',
        color: accentText
      })
      .setOrigin(0.5)

    const message = this.add
      .text(
        GAME_WIDTH / 2,
        576,
        won
          ? `Todas as formas ficaram sem nenhum prego, em ${this.moves} movimentos.`
          : 'Os seis buracos da bandeja já estavam ocupados e não havia onde guardar o prego.',
        {
          fontFamily: FONT_FAMILY,
          fontSize: '22px',
          color: COLORS.muted,
          align: 'center',
          wordWrap: { width: 460 }
        }
      )
      .setOrigin(0.5)

    const button = this.add
      .rectangle(GAME_WIDTH / 2, 690, 340, 68, accentFill, 0.18)
      .setStrokeStyle(3, accentFill)
      .setInteractive({ useHandCursor: true })

    const buttonLabel = this.add
      .text(GAME_WIDTH / 2, 690, won ? `PRÓXIMA FASE (${nextPhase.stage})` : 'TENTAR NOVAMENTE', {
        fontFamily: FONT_FAMILY,
        fontSize: '22px',
        fontStyle: 'bold',
        color: COLORS.title
      })
      .setOrigin(0.5)

    const parts: Phaser.GameObjects.GameObject[] = [scrim, panel, title, message, button, buttonLabel]

    if (this.showSeed) {
      const seed = this.add
        .text(GAME_WIDTH / 2, 748, `${phaseLabel(this.campaign.stage)} · seed ${this.campaign.seed}`, {
          fontFamily: FONT_FAMILY,
          fontSize: '15px',
          color: COLORS.muted
        })
        .setOrigin(0.5)

      parts.push(seed)
    }

    button.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () =>
      won ? this.advance() : this.retry()
    )

    const overlay = this.add.container(0, 0, parts).setDepth(OVERLAY_DEPTH).setAlpha(0)

    this.tweens.add({ targets: overlay, alpha: 1, duration: 220, ease: 'Quad.easeOut' })
  }

  /** Next phase: one stage up, with a seed derived from the current one. */
  private advance (): void {
    this.campaign = nextStage(this.campaign)
    saveCampaign(this.campaign)

    this.scene.restart()
  }

  /** The same phase again, from the very same seed. */
  private retry (): void {
    this.campaign = restartStage(this.campaign)
    saveCampaign(this.campaign)

    this.scene.restart()
  }
}

