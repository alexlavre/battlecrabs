import type { BattleCrabsEngine, HudUpdateData, TouchAction } from './game/engine';
import {
  TouchTracker,
  stickVector,
  type SeagullQteState,
} from './touchMath';

/**
 * Mobile MVP touch layer (drag-look + buttons).
 *
 * Owns all touch DOM and gesture tracking. It only synthesizes the
 * intents keyboard/mouse already produce — move vector via
 * engine.setTouchMove, look deltas via engine.applyLookDelta, discrete
 * actions via engine.pressAction — so the protocol, server validation
 * and every PC input path are untouched.
 *
 * Layout (landscape): left thumb floating-origin stick with analog
 * speed tiers (gentle = blend stroll, mid = walk, edge = sprint),
 * right thumb drag-anywhere camera look, FIRE button bottom-right
 * (hold to fire, slide to fine-aim), ROLL / JUMP / BURROW cluster,
 * context INTERACT pill (HIDE GUN / LOOT / GRAB...), ADS toggle,
 * RELOAD (triple-tap near the wreck still attempts the Crab Rave),
 * and a COCONUT button that appears while carrying one
 * (hold, slide to move the ground target, release to throw — the
 * same delta math the mouse uses; pulled forward from phase 2 so
 * the pickup is never a dead end on mobile).
 * Smoke / knife / taunts / aim-assist stay phase 2: no buttons.
 */

const STICK_RADIUS_PX = 56;
/** Touch drag-look sensitivity vs the mouse-look base sensitivity. */
const LOOK_SCALE = 2.1;
/** Sliding on FIRE fine-aims at roughly half drag-look speed. */
const FIRE_SLIDE_SCALE = 1.15;

interface ButtonDef {
  action: TouchAction;
  label: string;
  className: string;
  aria: string;
}

const BUTTONS: ButtonDef[] = [
  { action: 'fire', label: 'FIRE', className: 'tc-btn tc-fire', aria: 'Fire' },
  { action: 'roll', label: 'ROLL', className: 'tc-btn tc-roll', aria: 'Dodge roll' },
  { action: 'jump', label: 'JUMP', className: 'tc-btn tc-jump', aria: 'Jump' },
  { action: 'burrow', label: 'BURROW', className: 'tc-btn tc-burrow', aria: 'Burrow under sand' },
  { action: 'ads', label: 'ADS', className: 'tc-btn tc-ads', aria: 'Toggle aim down sights' },
  { action: 'reload', label: '↻', className: 'tc-btn tc-reload', aria: 'Reload' },
  { action: 'coconut', label: '🥥', className: 'tc-btn tc-coconut', aria: 'Hold to aim coconut bomb, slide, release to throw' },
  { action: 'interact', label: 'HIDE GUN', className: 'tc-btn tc-interact', aria: 'Interact' },
  { action: 'voice', label: '🎙️', className: 'tc-btn tc-voice', aria: 'Hold to talk (proximity voice)' },
];

export class TouchControls {
  private readonly engine: BattleCrabsEngine;
  private readonly root: HTMLDivElement;
  private readonly stickBase: HTMLDivElement;
  private readonly stickKnob: HTMLDivElement;
  private readonly stickGhost: HTMLDivElement;
  private readonly qtePrompt: HTMLDivElement;
  private readonly qteRing: HTMLDivElement;
  private readonly qteLabel: HTMLDivElement;
  private readonly buttons = new Map<TouchAction, HTMLButtonElement>();
  private readonly tracker = new TouchTracker();
  private joined = false;
  private cinematic = false;
  private alive = false;

  constructor(engine: BattleCrabsEngine) {
    this.engine = engine;

    this.root = document.createElement('div');
    this.root.id = 'touch-controls';
    this.root.className = 'touch-controls hidden';
    this.root.setAttribute('aria-label', 'Touch controls');

    // Floating stick visuals (positioned where the left thumb lands).
    this.stickGhost = document.createElement('div');
    this.stickGhost.className = 'tc-stick-ghost';
    this.stickGhost.innerHTML = '<span>MOVE</span>';
    this.stickBase = document.createElement('div');
    this.stickBase.className = 'tc-stick-base hidden';
    this.stickKnob = document.createElement('div');
    this.stickKnob.className = 'tc-stick-knob';
    this.stickBase.appendChild(this.stickKnob);

    // Seagull QTE prompt: shrinking ring, green final zone.
    this.qtePrompt = document.createElement('div');
    this.qtePrompt.className = 'tc-qte hidden';
    this.qteRing = document.createElement('div');
    this.qteRing.className = 'tc-qte-ring';
    this.qteRing.innerHTML = '<span>🦅</span>';
    this.qteLabel = document.createElement('div');
    this.qteLabel.className = 'tc-qte-label';
    this.qteLabel.textContent = 'BURROW safe · ROLL in the green!';
    this.qtePrompt.append(this.qteRing, this.qteLabel);

    this.root.append(this.stickGhost, this.stickBase, this.qtePrompt);

    for (const def of BUTTONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = def.className;
      btn.textContent = def.label;
      btn.setAttribute('aria-label', def.aria);
      btn.dataset.action = def.action;
      if (def.action === 'coconut') btn.classList.add('hidden');
      this.buttons.set(def.action, btn);
      this.root.appendChild(btn);
      btn.addEventListener('pointerdown', (e) => this.onButtonDown(e, def.action));
      btn.addEventListener('pointermove', (e) => this.onPointerMove(e));
      btn.addEventListener('pointerup', (e) => this.onPointerUp(e));
      btn.addEventListener('pointercancel', (e) => this.onPointerUp(e));
      // A tap must never synthesize a click that reaches game handlers.
      btn.addEventListener('click', (e) => e.preventDefault());
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    this.root.addEventListener('pointerdown', this.onRootDown);
    this.root.addEventListener('pointermove', this.onPointerMove);
    this.root.addEventListener('pointerup', this.onPointerUp);
    this.root.addEventListener('pointercancel', this.onPointerUp);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());

    document.body.appendChild(this.root);

    // iOS Safari toolbar / rotation: keep the renderer sized to the
    // visible viewport (100dvh in CSS handles the container).
    const onViewportChange = () => this.engine.resize();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
    window.visualViewport?.addEventListener('resize', onViewportChange);
  }

  /** Feed HUD state (called from main's renderHud). */
  public updateHud(data: HudUpdateData): void {
    this.joined = data.joined;
    this.cinematic = data.cinematicActive;
    this.alive = !!data.self?.alive;
    const show = this.joined;
    this.root.classList.toggle('hidden', !show);
    // During the cinematic the root is only a tap-to-skip layer;
    // while dead the YOU DIED screen owns the display.
    this.root.classList.toggle('tc-cinematic', this.cinematic);
    this.root.classList.toggle('tc-dead', this.joined && !this.alive && !this.cinematic);
    if (!show || this.cinematic || !this.alive) {
      this.releaseAll();
      return;
    }

    const interact = this.buttons.get('interact')!;
    interact.textContent = data.touchInteractLabel;
    interact.classList.toggle('tc-disabled', !data.touchInteractEnabled);
    interact.classList.toggle('tc-holding', data.touchInteractProgress > 0);
    interact.style.setProperty(
      '--hold-progress',
      `${Math.round(data.touchInteractProgress * 360)}deg`
    );

    const ads = this.buttons.get('ads')!;
    ads.classList.toggle('tc-active', data.isAiming);
    ads.textContent = data.self?.crabClass === 'scout' ? 'SCOPE' : 'ADS';

    const coconut = this.buttons.get('coconut')!;
    const carrying = (data.self?.coconuts ?? 0) > 0 || data.coconutAiming;
    coconut.classList.toggle('hidden', !carrying);
    coconut.classList.toggle('tc-active', data.coconutAiming);

    const burrow = this.buttons.get('burrow')!;
    burrow.classList.toggle('tc-disabled', (data.self?.burrowCooldownMs ?? 0) > 0);

    const roll = this.buttons.get('roll')!;
    roll.classList.toggle('tc-disabled', data.rollReadyRatio < 1);

    const voice = this.buttons.get('voice')!;
    voice.classList.toggle('tc-active', data.voice.speaking);
    voice.classList.toggle('tc-pressed', data.voice.pttHeld);
    voice.textContent =
      data.voice.micState === 'denied' || data.voice.micState === 'unsupported'
        ? '🚫🎙️'
        : '🎙️';

    const reload = this.buttons.get('reload')!;
    const self = data.self;
    reload.classList.toggle(
      'tc-disabled',
      !self || self.clips <= 0 || self.ammo >= self.maxAmmo || self.reloadProgress > 0
    );
  }

  /** Seagull QTE ring + button emphasis (called every frame by main). */
  public setSeagullQte(qte: SeagullQteState | null, burrowed: boolean): void {
    const active = !!qte && this.alive && !this.cinematic;
    this.qtePrompt.classList.toggle('hidden', !active);
    this.root.classList.toggle('tc-qte-active', active && !burrowed);
    const roll = this.buttons.get('roll')!;
    roll.classList.toggle('tc-qte-green', active && !burrowed && !!qte?.inGreen);
    if (!active || !qte) return;
    // Ring drains as impact approaches; green zone = final slice.
    const remainingDeg = Math.round((1 - qte.progress) * 360);
    this.qteRing.style.setProperty('--qte-remaining', `${remainingDeg}deg`);
    this.qteRing.classList.toggle('tc-qte-ring-green', qte.inGreen && !burrowed);
    this.qteLabel.textContent = burrowed
      ? 'SAFE UNDER SAND'
      : qte.inGreen
        ? 'ROLL NOW!'
        : 'BURROW safe · ROLL in the green!';
  }

  private onRootDown = (e: PointerEvent): void => {
    e.preventDefault();
    this.engine.sound.unlock();
    if (this.cinematic) {
      this.engine.skipCinematic();
      return;
    }
    if (!this.joined || !this.alive) return;
    this.capture(e);
    const leftHalf = e.clientX < window.innerWidth * 0.45;
    if (leftHalf && !this.tracker.hasKind('stick')) {
      // Clamp the floating origin so the base stays on screen.
      const originX = Math.max(68, Math.min(e.clientX, window.innerWidth * 0.45));
      const originY = Math.max(68, Math.min(e.clientY, window.innerHeight - 68));
      if (
        this.tracker.claim(e.pointerId, {
          kind: 'stick',
          originX,
          originY,
          lastX: e.clientX,
          lastY: e.clientY,
        })
      ) {
        this.showStick(originX, originY, 0, 0);
        this.engine.setTouchMove(0, 0, 0);
      }
    } else {
      this.tracker.claim(e.pointerId, {
        kind: 'look',
        lastX: e.clientX,
        lastY: e.clientY,
      });
    }
  };

  private onButtonDown(e: PointerEvent, action: TouchAction): void {
    e.preventDefault();
    e.stopPropagation();
    this.engine.sound.unlock();
    if (this.cinematic) {
      this.engine.skipCinematic();
      return;
    }
    if (!this.joined || !this.alive) return;
    if (
      !this.tracker.claim(e.pointerId, {
        kind: 'button',
        action,
        lastX: e.clientX,
        lastY: e.clientY,
      })
    ) {
      return;
    }
    this.capture(e);
    this.buttons.get(action)?.classList.add('tc-pressed');
    this.engine.pressAction(action, 'down');
  }

  private onPointerMove = (e: PointerEvent): void => {
    const role = this.tracker.get(e.pointerId);
    if (!role) return;
    e.preventDefault();
    const dx = e.clientX - role.lastX;
    const dy = e.clientY - role.lastY;
    role.lastX = e.clientX;
    role.lastY = e.clientY;

    if (role.kind === 'stick') {
      const ox = e.clientX - role.originX;
      const oy = e.clientY - role.originY;
      const vec = stickVector(ox, oy, STICK_RADIUS_PX);
      // Knob follows the thumb, clamped to the stick radius.
      const dist = Math.hypot(ox, oy);
      const clampScale = dist > STICK_RADIUS_PX ? STICK_RADIUS_PX / dist : 1;
      this.showStick(role.originX, role.originY, ox * clampScale, oy * clampScale);
      this.engine.setTouchMove(vec.f, vec.r, vec.magnitude);
    } else if (role.kind === 'look') {
      this.engine.applyLookDelta(dx, dy, LOOK_SCALE);
    } else if (role.action === 'fire') {
      // Slide on FIRE to fine-aim without lifting the thumb.
      this.engine.applyLookDelta(dx, dy, FIRE_SLIDE_SCALE);
    } else if (role.action === 'coconut') {
      // Slide moves the coconut ground target (engine routes the
      // delta there while aiming, exactly like mouse movement).
      this.engine.applyLookDelta(dx, dy, 1);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const role = this.tracker.release(e.pointerId);
    if (!role) return;
    e.preventDefault();
    if (role.kind === 'stick') {
      this.hideStick();
      this.engine.setTouchMove(0, 0, 0);
    } else if (role.kind === 'button') {
      const action = role.action as TouchAction;
      this.buttons.get(action)?.classList.remove('tc-pressed');
      this.engine.pressAction(action, 'up');
    }
  };

  /** Release every tracked finger (death, cinematic, blur). */
  private releaseAll(): void {
    for (const role of this.tracker.clear()) {
      if (role.kind === 'stick') {
        this.hideStick();
        this.engine.setTouchMove(0, 0, 0);
      } else if (role.kind === 'button') {
        const action = role.action as TouchAction;
        this.buttons.get(action)?.classList.remove('tc-pressed');
        this.engine.pressAction(action, 'up');
      }
    }
  }

  private showStick(originX: number, originY: number, knobX: number, knobY: number): void {
    this.stickBase.classList.remove('hidden');
    this.stickGhost.classList.add('hidden');
    this.stickBase.style.left = `${originX}px`;
    this.stickBase.style.top = `${originY}px`;
    this.stickKnob.style.transform = `translate(calc(-50% + ${knobX}px), calc(-50% + ${knobY}px))`;
  }

  private hideStick(): void {
    this.stickBase.classList.add('hidden');
    this.stickGhost.classList.remove('hidden');
  }

  private capture(e: PointerEvent): void {
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Pointer already released; move/up still arrive via bubbling.
    }
  }
}
