/**
 * Plain data shared by the game config and the scenes.
 *
 * The only import is type-only (erased at compile time): `config.ts` imports the scenes and
 * the scenes import these values, so keeping the values in a leaf module avoids a circular
 * *runtime* import (which would evaluate them before their initialization).
 */
import type { ScrewColorId, ScrewColorStyle } from './types'

/**
 * Base (design) resolution of the game.
 *
 * Every position inside the scenes is expressed in these units. The Scale Manager is
 * responsible for fitting this fixed 9:16 area into the real screen, no matter if the
 * game is running on a phone or on a desktop browser.
 */
export const GAME_WIDTH = 720
export const GAME_HEIGHT = 1280

/** Palette shared by the scenes, kept in one place so the visuals stay consistent. */
export const COLORS = {
  background: 0x0b0e18,
  board: 0x141a2e,
  boardEdge: 0x25305a,
  floor: 0x1d2542,
  floorEdge: 0x35426f,
  /** Edge of a box that is full and cannot take another screw. */
  boxFullEdge: 0xfb7185,
  slot: 0x111a30,
  slotEdge: 0x33406e,
  slotActiveEdge: 0x5a72b8,
  /** Placeholder dot drawn inside an empty slot. */
  slotHole: 0x080d18,
  /** The tray bar under the floor: a plate of its own, readable against the board. */
  tray: 0x1a2238,
  trayEdge: 0x3d4a7a,
  /** Hole of the tray while it is empty, and while a screw is stored in it. */
  trayHole: 0x070b14,
  trayHoleEdge: 0x2b3559,
  trayHoleActiveEdge: 0x7c93d8,
  /** Border of the tray while all six holes are taken; the losing state. */
  trayFullEdge: 0xfb7185,
  /** Colours used to draw a screw that is hidden by a plate above it. */
  screwBlockedHead: 0x39435e,
  screwBlockedEdge: 0x232b3f,
  scrim: 0x05070d,
  title: '#eef2ff',
  muted: '#7f8aaa',
  success: '#4ade80',
  failure: '#fb7185',
  /** Numeric twins of `success`/`failure`, for the shapes that need a colour integer. */
  successFill: 0x4ade80,
  failureFill: 0xfb7185
} as const

/**
 * Screw head colours. One of these is also the identity of a box.
 *
 * The three last entries are the colours that unlock later in the run: their hues sit far enough
 * from the original four to stay readable at the size of a screw head (the values keep the same
 * family - a saturated 400/500 tone with a much darker rim - so the new pieces look like the old
 * ones, only in another colour).
 */
export const SCREW_COLORS: Record<ScrewColorId, ScrewColorStyle> = {
  red: { fill: 0xef4444, edge: 0x7f1d1d },
  blue: { fill: 0x3b82f6, edge: 0x1e3a8a },
  green: { fill: 0x22c55e, edge: 0x14532d },
  yellow: { fill: 0xf5b942, edge: 0x8a5b0d },
  purple: { fill: 0xa855f7, edge: 0x4c1d95 },
  orange: { fill: 0xfb923c, edge: 0x9a3412 },
  cyan: { fill: 0x22d3ee, edge: 0x0e7490 }
}

/**
 * Dark tint plus saturated edge of each colour.
 *
 * Both the plates (their decorative colour) and the boxes (their identity) are drawn with
 * this pair, so a bright colour always sits on a dark surface and the two never drift apart.
 */
export const COLOR_TINTS: Record<ScrewColorId, ScrewColorStyle> = {
  red: { fill: 0x4a2130, edge: 0xef4444 },
  blue: { fill: 0x1d3357, edge: 0x3b82f6 },
  green: { fill: 0x1d4030, edge: 0x22c55e },
  yellow: { fill: 0x4b3a19, edge: 0xf5b942 },
  purple: { fill: 0x2e2149, edge: 0xa855f7 },
  orange: { fill: 0x4a2c17, edge: 0xfb923c },
  cyan: { fill: 0x123c48, edge: 0x22d3ee }
}

/**
 * Colours a box can be painted with, in **unlock order**.
 *
 * This list is the *palette* of the boxes, not the row on screen: a phase gets as many boxes of
 * a colour as it has groups of three screws of that colour, and only {@link BOX_SLOTS} of them
 * are visible at a time. No other rule moves a screw around - a screw always ends in a box
 * painted with its own colour.
 *
 * The order is also the progression: a phase at stage `s` plays with the first
 * `difficulty.colors(s)` entries, so a colour joins the generator only when the curve unlocks it
 * - never by accident, and never out of order. The first four are the original palette, so the
 * opening of the run reads exactly as it always did.
 */
export const BOX_COLORS: readonly ScrewColorId[] = [
  'yellow',
  'blue',
  'green',
  'red',
  'purple',
  'orange',
  'cyan'
]

/** Slots inside a box. A box that fills every slot is complete and empties itself. */
export const BOX_CAPACITY = 3

/**
 * Boxes visible at the same time, side by side at the top of the screen.
 *
 * The other boxes the phase needs wait in a queue and take a position as soon as one is
 * completed, so the player always sees a full row - and never a box the phase does not need.
 */
export const BOX_SLOTS = 2

/**
 * Storage holes of the tray at the bottom of the screen.
 *
 * The tray is the temporary storage between the board and the boxes: a screw always lands in a
 * tray hole first and only then travels to the box of its colour. Its capacity is therefore a
 * real game rule (a full tray is the losing move), not a decoration - `systems/storage` and
 * `systems/levelValidator` both read it from here.
 */
export const TRAY_CAPACITY = 6

/**
 * Bands of the layout, in design pixels.
 *
 * `hudHeight` is the top area reserved for the title and the box row, `playAreaBottom` is
 * where the board ends and the floor bar begins. The board is the rest of the screen, so the
 * boxes never steal space from the puzzle, and the tray gets a band of its own *below* the
 * floor: released plates land on the floor, so nothing can ever cover the tray.
 */
export const LAYOUT = {
  boardMargin: 28,
  hudHeight: 200,
  playAreaBottom: 1170,
  floorHeight: 32,
  wallThickness: 24,
  /** The box row: two boxes, side by side, centred on the screen. */
  boxes: {
    centerY: 128,
    width: 196,
    height: 96,
    gap: 28,
    /** Vertical offset of the slot row from the centre of a box (the caption sits above it). */
    slotOffsetY: 14
  },
  /** The slots inside one box. */
  boxSlot: { size: 42, gap: 4 },
  /** The temporary storage bar under the floor: six holes, evenly spaced. */
  tray: {
    centerY: 1240,
    width: 420,
    height: 68,
    /** Radius of one hole; a stored screw is scaled to fit it. */
    holeRadius: 24,
    /** Space between the holes, so the six of them read as separate slots. */
    holeGap: 10,
    corner: 18
  }
} as const

/** Distance between the board border and the inner face of the invisible physics walls. */
const WALL_INNER_INSET = LAYOUT.boardMargin + LAYOUT.wallThickness / 2

/** Breathing room kept between the plates and the physics walls / the HUD. */
const PLATE_INSET = 8

/**
 * Area a generated board has to stay inside, in design pixels.
 *
 * It is exactly what is left of the board panel once the invisible walls (left and right), the
 * box row (top) and the floor bar (bottom) have taken their share, minus a small margin. The
 * level generator, the validator and the scene all read it from here, so a plate can never be
 * generated half outside the playable area or on top of the walls.
 */
export const PLAY_AREA = {
  left: WALL_INNER_INSET + PLATE_INSET,
  right: GAME_WIDTH - WALL_INNER_INSET - PLATE_INSET,
  top: LAYOUT.hudHeight + PLATE_INSET * 2,
  bottom: LAYOUT.playAreaBottom - PLATE_INSET * 2.5
} as const

/** Width and height of {@link PLAY_AREA}, precomputed because the generator uses them a lot. */
export const PLAY_AREA_WIDTH = PLAY_AREA.right - PLAY_AREA.left
export const PLAY_AREA_HEIGHT = PLAY_AREA.bottom - PLAY_AREA.top
export const PLAY_AREA_CENTER_X = PLAY_AREA.left + PLAY_AREA_WIDTH / 2
export const PLAY_AREA_CENTER_Y = PLAY_AREA.top + PLAY_AREA_HEIGHT / 2

/** Distance between the centres of two neighbouring holes of the tray. */
export const TRAY_STEP = LAYOUT.tray.holeRadius * 2 + LAYOUT.tray.holeGap

/**
 * Centre of one hole of the tray, in design pixels.
 *
 * The six holes are centred as a row on the screen, which is what keeps the tray symmetric and
 * the stored screws centred in their holes. `StorageTray` draws with this and the layout spec
 * checks it head-less, so the picture and the rule can never drift apart.
 */
export function traySlotCenter (slot: number): { x: number; y: number } {
  const { holeRadius, centerY } = LAYOUT.tray
  const rowWidth = TRAY_CAPACITY * holeRadius * 2 + (TRAY_CAPACITY - 1) * LAYOUT.tray.holeGap

  return {
    x: GAME_WIDTH / 2 - rowWidth / 2 + holeRadius + slot * TRAY_STEP,
    y: centerY
  }
}

/**
 * Width of the whole box row: the boxes plus the gaps between them.
 *
 * It is exactly the width of the tray (`TRAY_CAPACITY` holes), which is what makes the two rows
 * read as the same piece of furniture - and it is checked by the layout spec.
 */
export const BOX_ROW_WIDTH = BOX_SLOTS * LAYOUT.boxes.width + (BOX_SLOTS - 1) * LAYOUT.boxes.gap

/** Distance between the centres of two neighbouring boxes of the row. */
export const BOX_STEP = LAYOUT.boxes.width + LAYOUT.boxes.gap

/**
 * Centre of the box at `index` of the row, in design pixels.
 *
 * The row is centred on the screen and never depends on how many boxes the phase needs: an empty
 * position still holds its place, so a box that appears later never shifts the others sideways.
 */
export function boxCenterX (index: number): number {
  return GAME_WIDTH / 2 - BOX_ROW_WIDTH / 2 + LAYOUT.boxes.width / 2 + index * BOX_STEP
}

/** Width of the slot row inside one box: `BOX_CAPACITY` slots plus the gaps between them. */
export const BOX_SLOT_ROW_WIDTH = BOX_CAPACITY * LAYOUT.boxSlot.size + (BOX_CAPACITY - 1) * LAYOUT.boxSlot.gap

/**
 * Centre of one slot of the box at `index`, in design pixels.
 *
 * This is where a stored screw comes to rest, so the storage model and the picture share the
 * same geometry instead of the scene guessing it.
 */
export function boxSlotCenter (index: number, slot: number): { x: number; y: number } {
  return {
    x: boxCenterX(index) - BOX_SLOT_ROW_WIDTH / 2 + LAYOUT.boxSlot.size / 2 + slot * (LAYOUT.boxSlot.size + LAYOUT.boxSlot.gap),
    y: LAYOUT.boxes.centerY + LAYOUT.boxes.slotOffsetY
  }
}

/**
 * Geometry of a screw: visual size and how far the tap area extends beyond the head.
 *
 * `edgeClearance` and `minGap` are *rules*, not decor: a screw whose head pokes out of its plate
 * would look screwed into thin air, and two screws closer than `minGap` would put two tap areas
 * under the same finger. The generator uses them to place screws and the validator uses the very
 * same values to check a finished level, so the two can never disagree.
 */
export const SCREW = {
  radius: 30,
  hitPadding: 16,
  rimWidth: 4,
  slotWidth: 7,
  /** Minimum distance from a screw centre to the outline of its plate (head + rim). */
  edgeClearance: 34,
  /** Minimum distance between the centres of two screws, so only one tap area covers a point. */
  minGap: 88
} as const

/** Font stack used by the in-game texts. */
export const FONT_FAMILY = 'system-ui, "Segoe UI", Roboto, sans-serif'
