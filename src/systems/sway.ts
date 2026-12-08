import type { Vec2 } from '../game/types'

/**
 * Angular state of a plate that hangs from its screws.
 *
 * `angle` is the rotation of the plate around its own centre, in radians, with the sign
 * Phaser uses (positive = clockwise on screen); `velocity` is its rate of change per second.
 */
export interface Sway {
  angle: number
  velocity: number
}

/**
 * Largest angle a plate may reach, whatever happens (≈ 6.9°).
 *
 * It is a hard limit on purpose: the sway is decoration, so a plate can never look like it is
 * about to fall while it is still screwed in.
 */
export const MAX_LEAN = 0.12

/** Angle the balance point itself can reach (≈ 3.2°), always smaller than {@link MAX_LEAN}. */
const LEAN_SCALE = 0.055

/** Spring constant of the damped oscillation, in 1/s². The natural frequency is ≈ 6.8 rad/s. */
const STIFFNESS = 46

/** Viscous damping. With `STIFFNESS` it gives ζ ≈ 0.37: one or two visible oscillations. */
const DAMPING = 5

/** Angular velocity a removal hands to the plate per radius of lever arm, in rad/s. */
const REMOVAL_KICK = 0.5

/** Upper bound of one integration step, so a stalled tab cannot blow the spring up. */
const MAX_STEP = 0.05

/** A plate that is screwed in and level. */
export function createSway (): Sway {
  return { angle: 0, velocity: 0 }
}

/** Mean `x` of a set of offsets; `0` for an empty set. */
export function meanOffsetX (offsets: readonly Vec2[]): number {
  if (offsets.length === 0) {
    return 0
  }

  let sum = 0

  for (const offset of offsets) {
    sum += offset.x
  }

  return sum / offsets.length
}

/**
 * Angle the plate settles into once the oscillation dies down.
 *
 * The plate leans *away* from the screws it still has: keep only the screws on the left and
 * the right side of the plate hangs down, which on screen is a positive (clockwise) angle.
 * `referenceMeanX` is the mean offset the plate started with, so a plate with every screw in
 * place always leans by exactly zero - it only starts to sag as the balance really shifts.
 */
export function leanFor (
  offsets: readonly Vec2[],
  referenceMeanX: number,
  radius: number
): number {
  if (offsets.length === 0 || radius <= 0) {
    return 0
  }

  const lean = (-LEAN_SCALE * (meanOffsetX(offsets) - referenceMeanX)) / radius

  return clamp(lean, -MAX_LEAN, MAX_LEAN)
}

/**
 * Gives the plate the angular impulse of losing the screw at `offset`.
 *
 * The lever arm is what makes the reaction depend on *where* the screw was: taking a screw
 * out of the right edge kicks the plate hard, one near the centre barely moves it, and a
 * screw on the other side kicks it the other way.
 */
export function kickSway (sway: Sway, offset: Vec2, radius: number): void {
  if (radius <= 0) {
    return
  }

  sway.velocity += (REMOVAL_KICK * offset.x) / radius
}

/**
 * Integrates one step of the damped spring that pulls `angle` towards `lean`.
 *
 * Explicit Euler over a fixed stiffness: with `seconds` capped at {@link MAX_STEP} the step is
 * always stable, and the result oscillates around `lean` losing energy every step until it
 * settles - a hanging object that was hit once and comes back to rest.
 */
export function advanceSway (sway: Sway, lean: number, seconds: number): void {
  const step = Math.min(Math.max(seconds, 0), MAX_STEP)

  if (step === 0) {
    return
  }

  const acceleration = (lean - sway.angle) * STIFFNESS - sway.velocity * DAMPING

  sway.velocity += acceleration * step
  sway.angle = clamp(sway.angle + sway.velocity * step, -MAX_LEAN, MAX_LEAN)
}

function clamp (value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}
