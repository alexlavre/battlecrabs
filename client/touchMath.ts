/**
 * Pure touch-input math for the mobile MVP. No DOM access at module
 * scope, so these helpers can be unit-checked in plain Node.
 *
 * The touch layer only synthesizes the same intents keyboard/mouse
 * produce (move vector, look deltas, discrete actions); the wire
 * protocol and server validation are untouched.
 */

/** Stick deflection below this is treated as centred (thumb jitter). */
export const STICK_DEADZONE = 0.12;
/** Below this magnitude the crab blend-strolls (replaces Alt). */
export const STICK_BLEND_MAX = 0.45;
/** At/above this magnitude the crab sprints (replaces held Shift). */
export const STICK_SPRINT_MIN = 0.88;

export type StickTier = 'idle' | 'blend' | 'walk' | 'sprint';

export function stickTier(magnitude: number): StickTier {
  if (magnitude < STICK_DEADZONE) return 'idle';
  if (magnitude < STICK_BLEND_MAX) return 'blend';
  if (magnitude < STICK_SPRINT_MIN) return 'walk';
  return 'sprint';
}

export interface StickVector {
  /** Forward component of the unit direction (+1 = push up/away). */
  f: number;
  /** Right component of the unit direction (+1 = push right). */
  r: number;
  /** Deflection 0..1 (0 inside the deadzone). */
  magnitude: number;
  tier: StickTier;
}

/**
 * Convert a thumb offset (pixels from the floating stick origin,
 * screen coords: +x right, +y down) into a move intent.
 */
export function stickVector(dxPx: number, dyPx: number, radiusPx: number): StickVector {
  const dist = Math.hypot(dxPx, dyPx);
  if (dist < 0.001 || radiusPx <= 0) {
    return { f: 0, r: 0, magnitude: 0, tier: 'idle' };
  }
  const magnitude = Math.min(1, dist / radiusPx);
  const tier = stickTier(magnitude);
  if (tier === 'idle') return { f: 0, r: 0, magnitude: 0, tier };
  return {
    f: -dyPx / dist,
    r: dxPx / dist,
    magnitude,
    tier,
  };
}

/**
 * Analog speed factor within a tier, so a gentle push is genuinely
 * slower than a firm one instead of snapping between three speeds.
 * `blendSpeed`/`walkSpeed` are the game's base speeds; the factor is
 * relative to whichever base speed the engine selected for the tier.
 */
export function stickSpeedFactor(
  magnitude: number,
  blendSpeed: number,
  walkSpeed: number
): number {
  const tier = stickTier(magnitude);
  if (tier === 'idle') return 0;
  if (tier === 'sprint') return 1;
  if (tier === 'blend') {
    // 0.35x blend speed at the deadzone edge -> 1x at the tier top.
    const t = (magnitude - STICK_DEADZONE) / (STICK_BLEND_MAX - STICK_DEADZONE);
    return 0.35 + 0.65 * clamp01(t);
  }
  // Walk tier: base speed is walkSpeed; interpolate blend -> walk.
  const t = (magnitude - STICK_BLEND_MAX) / (STICK_SPRINT_MIN - STICK_BLEND_MAX);
  const target = blendSpeed + (walkSpeed - blendSpeed) * clamp01(t);
  return walkSpeed > 0 ? target / walkSpeed : 1;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Seagull dive progress estimated client-side from the snapshot gull
 * height (no protocol change this phase). Server dive: gull starts at
 * y=30, target is playerY+0.5, height follows
 *   y = startY + (targetY - startY) * t^1.35   over SEAGULL_DIVE_MS.
 * Inverting that curve from the snapshot y recovers t.
 */
export const SEAGULL_START_Y = 30;
export const SEAGULL_DIVE_MS = 3000;
/**
 * Green QTE zone opens this many ms before estimated impact. The
 * server dodge window is a roll STARTED within 350ms of impact,
 * observed via the 20Hz input stream + RTT, so cueing the tap at
 * ~450ms out lands the observed roll start inside the window after
 * reaction + network delay. Calibrate on a real phone.
 */
export const SEAGULL_QTE_GREEN_MS = 450;

export interface SeagullQteState {
  /** Dive progress 0..1. */
  progress: number;
  /** Estimated ms until impact. */
  impactInMs: number;
  /** True inside the green tap-to-roll zone. */
  inGreen: boolean;
}

export function seagullQteFromHeight(gullY: number, playerY: number): SeagullQteState {
  const targetY = playerY + 0.5;
  const span = SEAGULL_START_Y - targetY;
  const frac = span > 0.001 ? clamp01((SEAGULL_START_Y - gullY) / span) : 1;
  const progress = Math.pow(frac, 1 / 1.35);
  const impactInMs = Math.max(0, (1 - progress) * SEAGULL_DIVE_MS);
  return {
    progress,
    impactInMs,
    inGreen: impactInMs <= SEAGULL_QTE_GREEN_MS,
  };
}

/**
 * Touch-mode detection. `?touch=1` forces on (phone testing, desktop
 * emulation), `?touch=0` forces off; otherwise a coarse primary
 * pointer means touch. Hybrid laptops (fine pointer + touchscreen)
 * start in mouse mode and reveal touch UI on first real touch.
 */
export function detectTouchMode(
  search: string,
  coarsePointer: boolean
): { touchMode: boolean; forced: boolean } {
  const override = new URLSearchParams(search).get('touch');
  if (override === '1') return { touchMode: true, forced: true };
  if (override === '0') return { touchMode: false, forced: true };
  return { touchMode: coarsePointer, forced: false };
}

/**
 * Minimal multi-touch role tracker keyed by pointer/touch identifier.
 * One identifier owns exactly one role (stick, look drag, or a button)
 * from press to release; extra fingers never steal a role.
 */
export type TouchRole =
  | { kind: 'stick'; originX: number; originY: number; lastX: number; lastY: number }
  | { kind: 'look'; lastX: number; lastY: number }
  | { kind: 'button'; action: string; lastX: number; lastY: number };

export class TouchTracker {
  private readonly roles = new Map<number, TouchRole>();

  /** Claim an identifier for a role. Returns false if already owned. */
  claim(id: number, role: TouchRole): boolean {
    if (this.roles.has(id)) return false;
    this.roles.set(id, role);
    return true;
  }

  get(id: number): TouchRole | undefined {
    return this.roles.get(id);
  }

  hasKind(kind: TouchRole['kind']): boolean {
    for (const role of this.roles.values()) {
      if (role.kind === kind) return true;
    }
    return false;
  }

  /** Release an identifier, returning its role (if any). */
  release(id: number): TouchRole | undefined {
    const role = this.roles.get(id);
    this.roles.delete(id);
    return role;
  }

  clear(): TouchRole[] {
    const all = Array.from(this.roles.values());
    this.roles.clear();
    return all;
  }

  get size(): number {
    return this.roles.size;
  }
}
