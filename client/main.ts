import './style.css';
import { CRAB_CLASSES, HATS, SHELL_COLORS, sanitizeCrabClass } from '../shared/constants';
import type { CrabClassId } from '../shared/constants';
import { BattleCrabsEngine, type HudUpdateData } from './game/engine';
import { randomCrabName } from './nameGenerator';
import { TouchControls } from './touchControls';
import { detectTouchMode } from './touchMath';
import { FullscreenController } from './fullscreen';

// Mobile MVP: coarse-pointer auto-detect, ?touch=1/0 override.
// Hybrid laptops start in mouse mode; touch UI reveals on the first
// real touch if the primary pointer is coarse.
const touchDetection = detectTouchMode(
  window.location.search,
  window.matchMedia('(pointer: coarse)').matches
);
let touchMode = touchDetection.touchMode;
let touchControls: TouchControls | null = null;
if (touchMode) document.body.classList.add('touch');

const container = document.getElementById('game-container')!;
const joinScreen = document.getElementById('join-screen')!;
const joinForm = document.getElementById('join-form') as HTMLFormElement;
const nicknameInput = document.getElementById('nickname-input') as HTMLInputElement;
const diceBtn = document.getElementById('dice-btn') as HTMLButtonElement;
const lobbyStatusPill = document.getElementById('lobby-status-pill')!;

const hud = document.getElementById('hud')!;
const hudCounts = document.getElementById('hud-counts')!;
const muteBtn = document.getElementById('mute-btn')!;
const voiceEnableBtn = document.getElementById('voice-enable-btn') as HTMLButtonElement;
const voiceMicBtn = document.getElementById('voice-mic-btn') as HTMLButtonElement;
const voiceHearBtn = document.getElementById('voice-hear-btn') as HTMLButtonElement;
const helpBtn = document.getElementById('help-btn')!;
const helpOverlay = document.getElementById('help-overlay')!;
const helpCloseBtn = document.getElementById('help-close-btn')!;
const leaderboardList = document.getElementById('leaderboard-list')!;
const killFeed = document.getElementById('kill-feed')!;
const bigBanner = document.getElementById('big-banner')!;
const bigBannerTitle = document.getElementById('big-banner-title')!;
const bigBannerSub = document.getElementById('big-banner-sub')!;

const crosshair = document.getElementById('crosshair')!;
const hitmarker = document.getElementById('hitmarker')!;
const bloodOverlay = document.getElementById('blood-overlay')!;
const damageFlash = document.getElementById('damage-flash')!;
const smokeOverlay = document.getElementById('smoke-overlay')!;
const concussionOverlay = document.getElementById('concussion-overlay')!;
const concussionBadge = document.getElementById('concussion-badge')!;
const smokeBuffBadge = document.getElementById('smoke-buff-badge')!;
const seagullThreat = document.getElementById('seagull-threat')!;
const seagullEdgeMarker = document.getElementById('seagull-edge-marker')!;
const seagullPrompt = document.getElementById('seagull-prompt')!;
const selfHpWrap = document.getElementById('self-hp-wrap')!;
const selfArmorWrap = document.getElementById('self-armor-wrap')!;
const selfArmorFill = document.getElementById('self-armor-fill')!;
const selfArmorNum = document.getElementById('self-armor-num')!;
const scopeOverlay = document.getElementById('scope-overlay')!;
const classChip = document.getElementById('class-chip') as HTMLButtonElement;
const selfHpFill = document.getElementById('self-hp-fill')!;
const staminaWrap = document.getElementById('stamina-wrap')!;
const staminaLabel = document.getElementById('stamina-label')!;
const staminaFill = document.getElementById('stamina-fill')!;

const buryOverlay = document.getElementById('bury-overlay')!;
const buryTitle = document.getElementById('bury-title')!;
const buryBarFill = document.getElementById('bury-bar-fill')!;
const buryTimer = document.getElementById('bury-timer')!;
const burySub = document.getElementById('bury-sub')!;
const interactPrompt = document.getElementById('interact-prompt')!;
const coverBadge = document.getElementById('cover-badge')!;
const exposedWarning = document.getElementById('exposed-warning')!;

const roundTimer = document.getElementById('round-timer')!;
const mutatorPill = document.getElementById('mutator-pill')!;
const karmaPopup = document.getElementById('karma-popup')!;
const cookBadge = document.getElementById('cook-badge')!;
const smokeCountEl = document.getElementById('smoke-count')!;
const coconutCountEl = document.getElementById('coconut-count')!;
const streakChip = document.getElementById('streak-chip')!;
const roundEndOverlay = document.getElementById('round-end-overlay')!;
const roundEndTitle = document.getElementById('round-end-title')!;
const roundEndSub = document.getElementById('round-end-sub')!;
const roundEndStandings = document.getElementById('round-end-standings')!;
let roundEndTimeout: number | null = null;

const weaponIcon = document.getElementById('weapon-icon')!;
const weaponStatus = document.getElementById('weapon-status')!;
const ammoIcons = document.getElementById('ammo-icons')!;
const clipsBlock = document.getElementById('clips-block')!;
const ammoCount = document.getElementById('ammo-count')!;
const knifeNote = document.getElementById('knife-note')!;

// Crisp FPS-style inline weapon & ammo SVGs
const PISTOL_SVG = `
<svg viewBox="0 0 64 30" fill="currentColor">
  <path d="M8 9h44l5-2v7l-5-1H29l-2 4h-8l-4 10H8l3-11-4-2V9h1zm15 4v2h4v-2h-4z"/>
  <rect x="48" y="6" width="3" height="3" rx="1"/>
</svg>`;

const SHOTGUN_SVG = `
<svg viewBox="0 0 78 30" fill="currentColor">
  <path d="M3 16l16-4h48l8-3v10l-8-2H36l-3 3H20l-9 7H3V16zm24-7h38v2H27V9z"/>
</svg>`;

const KNIFE_SVG = `
<svg viewBox="0 0 60 26" fill="currentColor">
  <path d="M4 13h14v-3h3v10h-3v-3H4v-4zm19-2h22c6 0 11 2 13 4-4 3-10 4-17 4H23v-8z"/>
</svg>`;

const SNIPER_SVG = `<svg viewBox="0 0 84 30" fill="currentColor"><path d="M2 18l14-3h54l10-2v6l-10-1H38l-2 5h-7l-3-5H14l-8 6H2v-6zm30-9h18v4H32z"/></svg>`;
const M16_SVG = `<svg viewBox="0 0 80 32" fill="currentColor"><path d="M3 15l13-3h46l12-2v7l-12-1H40l-2 9h-8l2-9H18l-8 8H3v-9zm24-7h22v4H27z"/></svg>`;
const SILENCED_SVG = `<svg viewBox="0 0 76 30" fill="currentColor"><path d="M6 10h34l24-1v8l-24-1H26l-2 4h-8l-4 8H6l3-10-3-2v-6zm44 1h20v5H50z"/></svg>`;

function renderBulletIcons(loaded: number, total: number): string {
  let html = '';
  for (let i = 0; i < total; i++) {
    const cls = i < loaded ? 'bullet-svg loaded' : 'bullet-svg';
    html += `<svg class="${cls}" viewBox="0 0 14 28" fill="currentColor">
      <path d="M7 1C4.5 4.5 3.5 8 3.5 11v13h7V11c0-3-1-6.5-3.5-10zM2.5 25h9v2h-9v-2z"/>
    </svg>`;
  }
  return html;
}

function renderShellIcons(loaded: number, total: number): string {
  let html = '';
  for (let i = 0; i < total; i++) {
    const cls = i < loaded ? 'shell-svg loaded' : 'shell-svg';
    html += `<svg class="${cls}" viewBox="0 0 16 28" fill="currentColor">
      <rect x="3" y="2" width="10" height="17" rx="2"/>
      <rect x="2" y="20" width="12" height="5" rx="1" opacity="0.72"/>
      <rect x="1.5" y="25.5" width="13" height="2" rx="1"/>
    </svg>`;
  }
  return html;
}

let lastWeaponKey = '';

const cinematicOverlay = document.getElementById('cinematic-overlay')!;
const cinematicTitle = document.getElementById('cinematic-title')!;
const youDiedOverlay = document.getElementById('you-died-overlay')!;
const youDiedKiller = document.getElementById('you-died-killer')!;
const youDiedCountdown = document.getElementById('you-died-countdown')!;
let youDiedVisible = false;
let youDiedFadeTimeout: number | null = null;

let bannerTimeout: number | null = null;
let karmaPopupTimeout: number | null = null;
let recoilTimeout: number | null = null;
let hitmarkerTimeout: number | null = null;
let flashTimeout: number | null = null;

const toggleHelp = () => {
  helpOverlay.classList.toggle('hidden');
};


// ---- Lifetime progression + unlockable cosmetics (localStorage) ---------
const LS = {
  lifetime: 'battlecrabs.lifetimePoints',
  shell: 'battlecrabs.shellIdx',
  hat: 'battlecrabs.hatIdx',
  name: 'battlecrabs.nickname',
  crabClass: 'battlecrabs.classId',
};
let lifetimePoints = Math.max(0, Number(localStorage.getItem(LS.lifetime)) || 0);
let selectedShell = Math.min(SHELL_COLORS.length - 1, Math.max(0, Number(localStorage.getItem(LS.shell)) || 0));
let selectedHat = Math.min(HATS.length - 1, Math.max(0, Number(localStorage.getItem(LS.hat)) || 0));
if (lifetimePoints < SHELL_COLORS[selectedShell].unlockAt) selectedShell = 0;
if (lifetimePoints < HATS[selectedHat].unlockAt) selectedHat = 0;
let lastSeenScore = 0;
let selectedClass: CrabClassId = sanitizeCrabClass(localStorage.getItem(LS.crabClass));

function renderClassPicker(): void {
  const picker = document.getElementById('class-picker')!;
  picker.innerHTML = CRAB_CLASSES.map((c) => `
    <button type="button" role="radio" aria-checked="${c.id === selectedClass}"
      class="class-card ${c.id === selectedClass ? 'selected' : ''}" data-class="${c.id}">
      <span class="class-icon">${c.icon}</span>
      <span class="class-name">${c.name}</span>
      <span class="class-weapon">${c.weaponName}</span>
      <span class="class-desc">${c.desc}</span>
      <span class="class-stats">${c.stats}</span>
    </button>`).join('');
  picker.querySelectorAll<HTMLButtonElement>('[data-class]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedClass = sanitizeCrabClass(btn.dataset.class);
      localStorage.setItem(LS.crabClass, selectedClass);
      renderClassPicker();
    });
  });
}
renderClassPicker();

function renderCosmeticsPicker(): void {
  const lifetimeEl = document.getElementById('lifetime-points')!;
  lifetimeEl.textContent = `⭐ ${lifetimePoints} lifetime pts`;
  const shellPicker = document.getElementById('shell-picker')!;
  shellPicker.innerHTML = SHELL_COLORS.map((sh, i) => {
    const locked = lifetimePoints < sh.unlockAt;
    const hex = '#' + sh.color.toString(16).padStart(6, '0');
    return `<button type="button" class="shell-swatch ${i === selectedShell ? 'selected' : ''} ${locked ? 'locked' : ''}"
      data-shell="${i}" title="${sh.name}${locked ? ` — unlock at ${sh.unlockAt} pts` : ''}"
      style="background:${hex}">${locked ? '🔒' : ''}</button>`;
  }).join('');
  const hatPicker = document.getElementById('hat-picker')!;
  hatPicker.innerHTML = HATS.map((hat, i) => {
    const locked = lifetimePoints < hat.unlockAt;
    return `<button type="button" class="hat-btn ${i === selectedHat ? 'selected' : ''} ${locked ? 'locked' : ''}"
      data-hat="${i}" title="${hat.name}${locked ? ` — unlock at ${hat.unlockAt} pts` : ''}">${locked ? '🔒' : hat.icon}</button>`;
  }).join('');
  const nextShell = SHELL_COLORS.find((sh) => lifetimePoints < sh.unlockAt);
  const nextHat = HATS.find((h) => lifetimePoints < h.unlockAt);
  const note = document.getElementById('cosmetics-note')!;
  const bits: string[] = [];
  if (nextShell) bits.push(`${nextShell.name} shell at ${nextShell.unlockAt} pts`);
  if (nextHat) bits.push(`${nextHat.name} at ${nextHat.unlockAt} pts`);
  note.textContent = bits.length ? `Next unlocks: ${bits.join(' · ')}` : 'Everything unlocked. Fashion crab.';
  shellPicker.querySelectorAll<HTMLButtonElement>('[data-shell]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.shell);
      if (lifetimePoints >= SHELL_COLORS[i].unlockAt) {
        selectedShell = i;
        localStorage.setItem(LS.shell, String(i));
        renderCosmeticsPicker();
      }
    });
  });
  hatPicker.querySelectorAll<HTMLButtonElement>('[data-hat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.hat);
      if (lifetimePoints >= HATS[i].unlockAt) {
        selectedHat = i;
        localStorage.setItem(LS.hat, String(i));
        renderCosmeticsPicker();
      }
    });
  });
}
renderCosmeticsPicker();
const savedName = localStorage.getItem(LS.name);
if (savedName) {
  nicknameInput.value = savedName;
} else {
  // No remembered nickname: pre-roll a funny one so joining is one click.
  // The dice button rerolls; typing over it always wins.
  nicknameInput.value = randomCrabName();
}

// Names currently on the island (from the leaderboard), so a dice roll
// avoids duplicating someone already playing when we know about them.
let knownPlayerNames = new Set<string>();

const engine = new BattleCrabsEngine(container, {
  onHudUpdate: (data) => renderHud(data),
  onFeedEvent: (text, highlight) => pushFeedEvent(text, highlight),
  onBigBanner: (title, subtitle, kind) => showBigBanner(title, subtitle, kind),
  onRecoilKick: () => {
    crosshair.classList.add('kicked');
    if (recoilTimeout !== null) clearTimeout(recoilTimeout);
    recoilTimeout = window.setTimeout(() => crosshair.classList.remove('kicked'), 135);
  },
  onHitmarker: (isPlayer, headshot) => {
    hitmarker.className = `hitmarker ${isPlayer ? 'player-hit' : ''} ${headshot ? 'headshot-hit' : ''}`;
    // Restart the punch-pop animation on every hit.
    hitmarker.classList.remove('punch');
    void hitmarker.offsetWidth;
    hitmarker.classList.add('punch');
    if (hitmarkerTimeout !== null) clearTimeout(hitmarkerTimeout);
    hitmarkerTimeout = window.setTimeout(
      () => hitmarker.classList.add('hidden'),
      headshot ? 340 : 180
    );
  },
  onDamageFlash: () => {
    if (youDiedVisible) return;
    damageFlash.classList.add('active');
    if (flashTimeout !== null) clearTimeout(flashTimeout);
    flashTimeout = window.setTimeout(() => damageFlash.classList.remove('active'), 90);
  },
  onSeagullThreat: (active, angleRad, isBurrowed, qte) => {
    touchControls?.setSeagullQte(active ? (qte ?? null) : null, isBurrowed);
    seagullThreat.classList.toggle('hidden', !active || youDiedVisible);
    if (!active) return;

    // Project directional unit vector onto viewport rectangle border with a clean 28px margin
    const sinA = Math.sin(angleRad);
    const cosA = Math.cos(angleRad);
    const halfW = window.innerWidth / 2 - 32;
    const halfH = window.innerHeight / 2 - 32;
    const scaleX = Math.abs(sinA) > 0.001 ? halfW / Math.abs(sinA) : 1e6;
    const scaleY = Math.abs(cosA) > 0.001 ? halfH / Math.abs(cosA) : 1e6;
    const dist = Math.min(scaleX, scaleY);

    const x = window.innerWidth / 2 + sinA * dist;
    const y = window.innerHeight / 2 - cosA * dist;
    seagullEdgeMarker.style.left = `${x.toFixed(1)}px`;
    seagullEdgeMarker.style.top = `${y.toFixed(1)}px`;
    seagullEdgeMarker.style.transform = `rotate(${angleRad.toFixed(3)}rad)`;

    if (isBurrowed) {
      seagullPrompt.className = 'seagull-prompt safe';
      seagullPrompt.innerHTML = 'SAFE UNDER SAND · Surfacing after seagull passes...';
    } else {
      seagullPrompt.className = 'seagull-prompt';
      seagullPrompt.innerHTML = touchMode
        ? '⚠️ SEAGULL LOCKED ON · BURROW or ROLL in the green!'
        : '⚠️ SEAGULL LOCKED ON · Burrow <b>[Q]</b> or roll <b>[V]</b> at the last instant!';
    }
  },
  onToggleHelp: toggleHelp,
  onRoundEnd: (winnerName, standings, roundNumber) => {
    roundEndTitle.textContent = winnerName ? `👑 ${winnerName}` : '👑 NO KING';
    roundEndSub.textContent = winnerName
      ? `KING CRAB of round ${roundNumber} — golden shell + crown next round!`
      : `Round ${roundNumber} ended with no scorer. The throne sits empty.`;
    const medals = ['🥇', '🥈', '🥉', '4.', '5.'];
    roundEndStandings.innerHTML = standings.length
      ? standings
          .map(
            (e, i) =>
              `<div class="standings-row"><span>${medals[i] ?? ''}</span><span class="standings-name">${escapeHtml(e.name)}</span><span>${e.score} pts · ${e.playerKills}K${e.respects ? ` · 🫡${e.respects}` : ''}</span></div>`
          )
          .join('')
      : '<div class="standings-row"><span>No players scored.</span></div>';
    roundEndOverlay.classList.remove('hidden');
    if (roundEndTimeout !== null) clearTimeout(roundEndTimeout);
    roundEndTimeout = window.setTimeout(() => roundEndOverlay.classList.add('hidden'), 7600);
  },
  onKarmaPopup: (delta: number) => {
    if (youDiedVisible) return;
    karmaPopup.textContent = `😈 ${delta} karma`;
    karmaPopup.classList.remove('hidden', 'animate');
    void karmaPopup.offsetWidth; // restart the float/fade animation
    karmaPopup.classList.add('animate');
    if (karmaPopupTimeout !== null) clearTimeout(karmaPopupTimeout);
    karmaPopupTimeout = window.setTimeout(() => {
      karmaPopup.classList.add('hidden');
      karmaPopup.classList.remove('animate');
      karmaPopupTimeout = null;
    }, 1700);
  },
}, { touchMode });

// ---- Fullscreen / home-screen install ----------------------------------
// Button where the API works (Android/desktop/iPad); iPhone Safari
// has no element fullscreen, so it gets Add-to-Home-Screen guidance.
const fullscreen = new FullscreenController({
  onResize: () => engine.resize(),
  isTouch: () => touchMode,
});

// ---- Touch layer wiring -------------------------------------------------
function applyTouchCopy(): void {
  document.body.classList.add('touch');
  const tagline = document.querySelector('.tagline');
  if (tagline) {
    tagline.innerHTML =
      'Blend in with 25 beach crabs. Pick a class: <b>Scout</b> sniper, <b>Tank</b> M16+armor, <b>Assassin</b> silenced+camo. ' +
      'Left thumb moves (gentle = blend in, push hard = sprint), right thumb drags to look, ' +
      '<b>FIRE</b> shoots, hold <b>HIDE GUN</b> to bury it. Watch the sky: seagulls hunt the guilty — ' +
      'BURROW, or ROLL in the green.';
  }
  const footer = document.querySelector('.join-footer');
  if (footer) {
    footer.innerHTML =
      '<span><b>Stick</b> Move</span><span>·</span><span><b>Drag</b> Look</span><span>·</span>' +
      '<span><b>FIRE</b> Shoot</span><span>·</span><span><b>ROLL</b> Dodge</span><span>·</span><span><b>🎙️ Hold</b> Talk</span><span>·</span>' +
      '<span><b>HOLD</b> Hide / Loot</span><span>·</span><span>Best in landscape</span>';
  }
  helpBtn.innerHTML = 'Controls';
  const panelHeader = document.getElementById('leaderboard-header');
  if (panelHeader) panelHeader.textContent = 'TOP 3';
  const skip = document.querySelector('.cinematic-skip');
  if (skip) skip.textContent = 'Tap to skip';
  nicknameInput.removeAttribute('autofocus');
  if (document.activeElement === nicknameInput) nicknameInput.blur();
}

function enableTouchUi(): void {
  if (touchControls) return;
  touchMode = true;
  applyTouchCopy();
  engine.setTouchMode(true);
  touchControls = new TouchControls(engine);
  fullscreen.refresh();
}

if (touchMode) {
  applyTouchCopy();
  touchControls = new TouchControls(engine);
} else if (!touchDetection.forced && navigator.maxTouchPoints > 0) {
  // Hybrid device: mouse stays primary until a real touch on a
  // coarse pointer reveals the touch layer.
  window.addEventListener(
    'touchstart',
    () => {
      if (window.matchMedia('(pointer: coarse)').matches) enableTouchUi();
    },
    { once: true, passive: true }
  );
}

// ---- Dice: random funny crab name --------------------------------------
let diceRollTimer: number | null = null;
let diceFinalName: string | null = null;

function settleDiceRoll(): void {
  if (diceRollTimer !== null) {
    clearInterval(diceRollTimer);
    diceRollTimer = null;
  }
  if (diceFinalName) nicknameInput.value = diceFinalName;
  diceFinalName = null;
  diceBtn.classList.remove('rolling');
  nicknameInput.classList.remove('rolling');
}

diceBtn.addEventListener('click', () => {
  engine.sound.unlock();
  engine.sound.playDiceRoll();
  const finalName = randomCrabName(knownPlayerNames);
  diceFinalName = finalName;
  // Restart the spin animation even on rapid re-clicks.
  diceBtn.classList.remove('rolling');
  void diceBtn.offsetWidth;
  diceBtn.classList.add('rolling');
  nicknameInput.classList.add('rolling');
  if (diceRollTimer !== null) clearInterval(diceRollTimer);
  // Cycle candidate names quickly, slowing into the settle.
  let ticks = 0;
  const totalTicks = 9;
  const cycle = () => {
    ticks++;
    if (ticks >= totalTicks) {
      settleDiceRoll();
      if (!touchMode) {
        nicknameInput.focus();
        nicknameInput.select();
      }
      return;
    }
    nicknameInput.value = randomCrabName(knownPlayerNames);
    if (diceRollTimer !== null) clearInterval(diceRollTimer);
    diceRollTimer = window.setInterval(cycle, 45 + ticks * 14);
  };
  nicknameInput.value = randomCrabName(knownPlayerNames);
  diceRollTimer = window.setInterval(cycle, 55);
});

// Typing over a rolling name cancels the roll; the typed text wins.
nicknameInput.addEventListener('input', () => {
  if (diceRollTimer !== null) {
    clearInterval(diceRollTimer);
    diceRollTimer = null;
    diceFinalName = null;
    diceBtn.classList.remove('rolling');
    nicknameInput.classList.remove('rolling');
  }
});

joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  settleDiceRoll();
  const name = nicknameInput.value.trim() || `Crab${Math.floor(100 + Math.random() * 899)}`;
  localStorage.setItem(LS.name, name);
  lastSeenScore = 0;
  engine.joinGame(name, selectedShell, selectedHat, selectedClass);
  joinScreen.classList.add('hidden');
  hud.classList.remove('hidden');
  if (!touchMode) engine.requestPointerLock();
});

let hudRoundPhase = 'playing';
classChip.addEventListener('click', (e) => {
  e.stopPropagation();
  const idx = CRAB_CLASSES.findIndex((c) => c.id === selectedClass);
  selectedClass = CRAB_CLASSES[(idx + 1) % CRAB_CLASSES.length].id;
  localStorage.setItem(LS.crabClass, selectedClass);
  renderClassPicker();
  if (hudRoundPhase === 'intermission') {
    engine.setClass(selectedClass);
    pushFeedEvent(`Class next round: ${CRAB_CLASSES.find((c) => c.id === selectedClass)?.name}`, 'info');
  } else {
    pushFeedEvent('Class switches apply between rounds (or next join).', 'info');
  }
});

muteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const muted = engine.sound.toggleMute();
  muteBtn.textContent = muted ? '🔇' : '🔊';
});

// Proximity voice: explicit enable on the menu (mic permission is
// only ever requested here or on the first push-to-talk press).
voiceEnableBtn.addEventListener('click', async () => {
  voiceEnableBtn.disabled = true;
  voiceEnableBtn.textContent = '🎙️ Asking for microphone…';
  const ok = await engine.enableVoiceMic();
  voiceEnableBtn.textContent = ok
    ? touchMode
      ? '🎙️ Voice ready — hold the mic button to talk'
      : '🎙️ Voice ready — hold Z to talk'
    : '🎙️ Microphone unavailable — tap to retry';
  voiceEnableBtn.disabled = false;
});

// HUD mic button is push-to-talk: hold, speak, release.
const voicePttDown = (e: PointerEvent) => {
  e.preventDefault();
  e.stopPropagation();
  engine.sound.unlock();
  engine.setVoicePtt(true);
};
const voicePttUp = (e: PointerEvent) => {
  e.preventDefault();
  engine.setVoicePtt(false);
};
voiceMicBtn.addEventListener('pointerdown', voicePttDown);
voiceMicBtn.addEventListener('pointerup', voicePttUp);
voiceMicBtn.addEventListener('pointerleave', voicePttUp);
voiceMicBtn.addEventListener('pointercancel', voicePttUp);
voiceMicBtn.addEventListener('contextmenu', (e) => e.preventDefault());
voiceHearBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  engine.toggleVoiceHearMuted();
});

helpBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleHelp();
});

helpCloseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  helpOverlay.classList.add('hidden');
});

helpOverlay.addEventListener('click', (e) => {
  if (e.target === helpOverlay) {
    helpOverlay.classList.add('hidden');
  }
});

function renderHud(data: HudUpdateData): void {
  if (!data.connected) {
    lobbyStatusPill.textContent = 'Connecting to island...';
  } else {
    const pWord = data.onlinePlayers === 1 ? 'Player' : 'Players';
    lobbyStatusPill.textContent = `● Live · ${data.onlinePlayers} ${pWord} · ${data.npcCount} Crabs`;
  }

  touchControls?.updateHud(data);
  voiceMicBtn.classList.toggle('voice-speaking', data.voice.speaking);
  voiceMicBtn.classList.toggle('voice-ptt-held', data.voice.pttHeld);
  voiceMicBtn.textContent =
    data.voice.micState === 'denied' || data.voice.micState === 'unsupported'
      ? '🚫🎙️'
      : data.voice.speaking
        ? '🎙️💬'
        : '🎙️';
  voiceHearBtn.textContent = data.voice.hearMuted ? '🔇👂' : '👂';
  voiceHearBtn.classList.toggle('voice-hear-muted', data.voice.hearMuted);
  if (!data.joined) return;

  // Cinematic join: letterbox + title only, every other HUD element
  // hidden via body.cinematic (see style.css).
  document.body.classList.toggle('cinematic', data.cinematicActive);
  cinematicOverlay.classList.toggle('hidden', !data.cinematicActive);
  cinematicTitle.classList.toggle('slam', data.cinematicTitle);

  hudCounts.textContent = `${data.onlinePlayers}P · ${data.npcCount} Crabs`;
  crosshair.classList.toggle('aiming', data.isAiming);
  scopeOverlay.classList.toggle('hidden', !data.isScoping);
  crosshair.classList.toggle('hidden', data.isScoping);
  hudRoundPhase = data.round?.phase ?? 'playing';

  // Round timer + mutator
  if (data.round) {
    const secs = Math.max(0, Math.ceil(data.round.endsInMs / 1000));
    const mm = Math.floor(secs / 60);
    const ss = String(secs % 60).padStart(2, '0');
    roundTimer.textContent =
      data.round.phase === 'intermission'
        ? `👑 ${secs}s`
        : `${mm}:${ss}`;
    roundTimer.classList.toggle(
      'urgent',
      data.round.phase === 'playing' && data.round.endsInMs <= 10000
    );
    roundTimer.classList.toggle(
      'final-minute',
      data.round.phase === 'playing' && data.round.endsInMs <= 60000 && data.round.endsInMs > 10000
    );
    if (data.round.phase === 'playing' && data.round.endsInMs <= 60000) {
      roundTimer.textContent = `⏰ ${mm}:${ss} ×2`;
    }
    roundTimer.title = `Round ${data.round.roundNumber}`;
  }
  mutatorPill.classList.toggle('hidden', !data.mutatorName);
  if (data.mutatorName) {
    mutatorPill.textContent = data.mutatorName;
    mutatorPill.title = data.mutatorDesc;
  }

  // Slim Leaderboard
  knownPlayerNames = new Set(data.leaderboard.map((entry) => entry.name));
  if (data.leaderboard.length === 0) {
    leaderboardList.innerHTML = `<div class="lb-row"><span>—</span><span class="lb-name">Empty</span><span>0</span></div>`;
  } else {
    leaderboardList.innerHTML = (touchMode ? data.leaderboard.slice(0, 3) : data.leaderboard)
      .map((entry, idx) => {
        const isMe = data.self?.id === entry.id;
        const rank = idx === 0 ? '👑' : `${idx + 1}`;
        return `
          <div class="lb-row ${isMe ? 'me' : ''}" title="${entry.respects ? `🫡 ${entry.respects} respects paid` : ''}">
            <span>${rank}</span>
            <span class="lb-name">${CRAB_CLASSES.find((c) => c.id === entry.crabClass)?.icon ?? ''} ${escapeHtml(entry.name)}${data.voiceSpeakingIds.includes(entry.id) ? ' 🎙️' : ''}</span>
            <span class="lb-score">${entry.score}</span>
          </div>
        `;
      })
      .join('');
  }

  const self = data.self;
  if (!self) return;

  // Lifetime progression: bank positive score deltas (rounds reset score).
  if (self.score > lastSeenScore) {
    lifetimePoints += self.score - lastSeenScore;
    localStorage.setItem(LS.lifetime, String(lifetimePoints));
  }
  lastSeenScore = self.score;

  // Karma is hidden: no counter, no pill. Animal kills flash the
  // "-1 karma" popup; becoming THE DEVIL is its own banner + visuals.
  const cooking = self.alive && data.coconutAiming;
  cookBadge.classList.toggle('hidden', !cooking);
  if (cooking) {
    const secs = Math.max(0, data.coconutCookRemainingMs / 1000);
    cookBadge.textContent = touchMode
      ? `🥥 COOKING · ${secs.toFixed(1)}s · SLIDE TO AIM · RELEASE TO THROW`
      : `🥥 COOKING · ${secs.toFixed(1)}s · MOUSE AIMS · RELEASE [H] TO THROW`;
    cookBadge.classList.toggle('urgent', secs <= 1);
  }
  smokeCountEl.textContent = touchMode ? `💨 ×${self.smokeBombs}` : `💨 [G] ×${self.smokeBombs}`;
  smokeCountEl.classList.toggle('empty', self.smokeBombs <= 0);
  coconutCountEl.textContent = cooking
    ? '🥥 COOKING…'
    : touchMode
      ? `🥥 hold ×${self.coconuts}`
      : `🥥 [hold H] ×${self.coconuts}`;
  coconutCountEl.classList.toggle('empty', self.coconuts <= 0 && !cooking);
  streakChip.classList.toggle('hidden', self.streak < 2);
  if (self.streak >= 2) streakChip.textContent = `🔥 ${self.streak} STREAK`;
  const selfClassDef = CRAB_CLASSES.find((c) => c.id === self.crabClass);
  classChip.textContent = `${selfClassDef?.icon ?? ''} ${selfClassDef?.name ?? ''}${data.round?.phase === 'intermission' ? ' · tap to switch' : ''}`;

  // Souls-style YOU DIED screen while dead; fades out on respawn.
  // Clean GUI: body.dead hides every HUD element except the death
  // text (see style.css); restored the moment we respawn.
  document.body.classList.toggle('dead', !self.alive);
  if (!self.alive) {
    if (!youDiedVisible) {
      youDiedVisible = true;
      if (youDiedFadeTimeout !== null) {
        clearTimeout(youDiedFadeTimeout);
        youDiedFadeTimeout = null;
      }
      youDiedOverlay.classList.remove('hidden', 'fading-out');
      // Restart the CSS death animations from the top on every death
      youDiedOverlay.classList.remove('animate');
      void youDiedOverlay.offsetWidth;
      youDiedOverlay.classList.add('animate');
    }
    youDiedKiller.textContent = data.killedByName
      ? `Killed by ${data.killedByName}${data.killedByWeapon ? ` · ${data.killedByWeapon}` : ''}`
      : 'The island claims another crab';
    youDiedCountdown.textContent = `Respawning in ${(self.respawnInMs / 1000).toFixed(1)}s`;
  } else if (youDiedVisible) {
    youDiedVisible = false;
    youDiedOverlay.classList.add('fading-out');
    if (youDiedFadeTimeout !== null) clearTimeout(youDiedFadeTimeout);
    youDiedFadeTimeout = window.setTimeout(() => {
      youDiedOverlay.classList.add('hidden');
      youDiedOverlay.classList.remove('animate', 'fading-out');
      youDiedFadeTimeout = null;
    }, 500);
  }

  // Call of Duty style red bloody & dizzy screen when injured!
  const hpRatio = self.alive ? Math.max(0, Math.min(1, self.hp / self.maxHp)) : 0;
  const injured = self.alive && hpRatio < 0.99;
  selfHpWrap.classList.toggle('hidden', !injured);
  if (injured) {
    selfHpFill.style.width = `${Math.round(hpRatio * 100)}%`;
  }
  const showArmor = self.alive && self.armor > 0;
  selfArmorWrap.classList.toggle('hidden', !showArmor);
  if (showArmor) {
    selfArmorFill.style.width = `${Math.round((self.armor / self.maxArmor) * 100)}%`;
    selfArmorNum.textContent = `${self.armor}`;
  }

  // Easter-egg cigarette buff: green-tint edge-blur overlay + timer badge.
  const smokeBuffMs = self.alive ? self.smokeBuffRemainingMs : 0;
  const smokeBuffed = smokeBuffMs > 0;
  smokeOverlay.style.opacity = smokeBuffed
    ? `${Math.min(1, smokeBuffMs / 800).toFixed(2)}`
    : '0';
  smokeBuffBadge.classList.toggle('hidden', !smokeBuffed);
  if (smokeBuffed) {
    smokeBuffBadge.textContent = `🚬 ${(smokeBuffMs / 1000).toFixed(1)}s · UNLIMITED STAMINA · +25% SPEED · FOCUS`;
  }

  // Sprint Stamina Bar (shows when sprinting or recharging; glows fast near seaweed or starfish!)
  const showStamina = self.alive && (smokeBuffed || data.isSprinting || data.staminaRatio < 0.995);
  staminaWrap.classList.toggle('hidden', !showStamina);
  if (showStamina) {
    staminaFill.style.width = `${Math.round(data.staminaRatio * 100)}%`;
    const eatingBoost = !data.isSprinting && data.eatingFood !== null;
    staminaFill.className = `stamina-fill ${
      smokeBuffed ? 'smoke-boosted' : eatingBoost ? 'boosted' : data.staminaRatio < 0.25 ? 'low' : ''
    }`;
    if (smokeBuffed) {
      staminaLabel.classList.remove('hidden');
      staminaLabel.textContent = '🚬 UNLIMITED STAMINA';
    } else if (eatingBoost) {
      staminaLabel.classList.remove('hidden');
      staminaLabel.textContent =
        data.eatingFood === 'seaweed'
          ? '🌿 GRAZING SEAWEED · FAST STAMINA'
          : '⭐ SNACKING STARFISH · FAST STAMINA';
    } else {
      staminaLabel.classList.add('hidden');
    }
  }

  // Coconut concussion overlay + badge (decays over 5s in the engine).
  const conc = self.alive ? data.concussionIntensity : 0;
  concussionOverlay.style.opacity = conc > 0.01 ? conc.toFixed(2) : '0';
  concussionBadge.classList.toggle('hidden', conc <= 0.01);
  if (conc > 0.01) {
    concussionBadge.textContent = `💥 CONCUSSED · ${(data.concussionRemainingMs / 1000).toFixed(1)}s`;
  }

  if (self.alive && (hpRatio < 0.85 || conc > 0.01)) {
    const severity = hpRatio < 0.85 ? Math.min(1, (0.85 - hpRatio) / 0.7) : 0;
    bloodOverlay.style.opacity = `${(severity * 0.96).toFixed(2)}`;
    bloodOverlay.classList.toggle('pulsing', hpRatio <= 0.55);
    const blurPx = (severity * 1.65 + conc * 2.6).toFixed(2);
    const sat = (1 - severity * 0.42 - conc * 0.25).toFixed(2);
    container.style.filter = `blur(${blurPx}px) saturate(${sat}) contrast(${(
      1 +
      severity * 0.12
    ).toFixed(2)})`;
  } else {
    bloodOverlay.style.opacity = '0';
    bloodOverlay.classList.remove('pulsing');
    container.style.filter = 'none';
  }

  // Hold-E 3-Second Bury OR Ammo Box Loot OR Underground Burrow OR Reloading bar
  const burying = self.alive && self.buryProgress > 0;
  const looting = self.alive && self.lootProgress > 0;
  const smoking = self.alive && self.smokeProgress > 0;
  const burrowed = self.alive && self.burrowRemainingMs > 0;
  const reloading = self.alive && self.reloadProgress > 0;
  const unpacking = self.alive && self.supplyProgress > 0;
  const showProgress = burying || looting || smoking || burrowed || reloading || unpacking;
  buryOverlay.classList.toggle('hidden', !showProgress);
  if (showProgress) {
    if (burrowed) {
      buryTitle.textContent = 'HIDDEN UNDER SAND';
      const prog = Math.max(0, Math.min(1, self.burrowRemainingMs / 3800));
      buryBarFill.style.width = `${Math.round(prog * 100)}%`;
      buryTimer.textContent = `${(self.burrowRemainingMs / 1000).toFixed(1)}s`;
      burySub.textContent = 'Safe from seagulls · Popping up shortly';
    } else if (reloading) {
      buryTitle.textContent = `RELOADING ${(CRAB_CLASSES.find((c) => c.id === self.crabClass)?.weaponName ?? 'GUN').toUpperCase()}`;
      buryBarFill.style.width = `${Math.round(self.reloadProgress * 100)}%`;
      const leftSec = Math.max(0, (self.reloadMs / 1000) * (1 - self.reloadProgress));
      buryTimer.textContent = `${leftSec.toFixed(1)}s`;
      burySub.textContent = `${self.clips} mags/clips in reserve`;
    } else {
      const prog = unpacking ? self.supplyProgress : burying ? self.buryProgress : smoking ? self.smokeProgress : self.lootProgress;
      buryTitle.textContent = unpacking
        ? '📦 UNPACKING SUPPLY CRATE'
        : burying
          ? `HIDING ${self.weapon.toUpperCase()}`
          : smoking
            ? '🚬 SMOKING'
            : 'OPENING TREASURE BOX';
      buryBarFill.style.width = `${Math.round(prog * 100)}%`;
      const leftSec = Math.max(0, (unpacking ? 6.0 : 3.0) * (1 - prog));
      buryTimer.textContent = `${leftSec.toFixed(1)}s`;
      burySub.textContent = touchMode
        ? smoking
          ? 'Keep holding · Getting shot interrupts'
          : 'Keep holding · Locked in place'
        : smoking || unpacking
          ? 'Keep holding [E] · Getting shot interrupts'
          : 'Keep holding [E] · Locked in place';
    }
  }

  // Context prompt for rare Shotgun pickup, Treasure Box, or Empty Reload!
  if (self.alive && !showProgress && data.nearShotgun) {
    interactPrompt.className = 'interact-prompt shotgun-prompt';
    interactPrompt.innerHTML = touchMode
      ? 'SHOTGUN · Tap <b>GRAB SHOTGUN</b> (Close-Range 1-Hit KO)'
      : 'SHOTGUN · Press <b>[E]</b> to grab (Close-Range 1-Hit KO)';
  } else if (self.alive && !showProgress && data.nearCoconut) {
    interactPrompt.className = 'interact-prompt shotgun-prompt';
    interactPrompt.innerHTML = touchMode
      ? self.coconuts >= 1
        ? '🥥 Already carrying a coconut bomb · hold <b>🥥</b>, slide to aim, release to throw'
        : '🥥 COCONUT BOMB · Tap <b>GRAB 🥥</b> (hold 🥥 aims, 3s cook)'
      : self.coconuts >= 1
        ? '🥥 Already carrying a coconut bomb · hold <b>[H]</b>, mouse aims, release to throw'
        : '🥥 COCONUT BOMB · Press <b>[E]</b> to grab (hold [H] aims, 3s cook)';
  } else if (self.alive && !showProgress && data.nearSupplyDrop) {
    interactPrompt.className = 'interact-prompt shotgun-prompt';
    interactPrompt.innerHTML = touchMode
      ? '📦 SUPPLY CRATE · Hold <b>UNPACK</b> (6s) — full HP, armor, ammo!'
      : '📦 SUPPLY CRATE · Hold <b>[E]</b> (6s) — full HP, 50 armor, full ammo!';
  } else if (self.alive && !showProgress && data.nearCigPack) {
    interactPrompt.className = 'interact-prompt smoke-prompt';
    interactPrompt.innerHTML = touchMode ? '🚬 Hold <b>SMOKE</b>' : '🚬 Hold <b>[E]</b> to smoke';
  } else if (self.alive && !showProgress && data.nearAmmoBox) {
    interactPrompt.className = 'interact-prompt';
    interactPrompt.innerHTML = touchMode
      ? 'TREASURE BOX · Hold <b>LOOT</b> (3s) for ammo'
      : 'TREASURE BOX · Hold <b>[E]</b> (3s) for ammo · +1 smoke bomb';
  } else if (self.alive && !showProgress && self.shotgunAmmo === 0 && self.ammo === 0 && self.clips > 0) {
    interactPrompt.className = 'interact-prompt';
    interactPrompt.innerHTML = touchMode
      ? `CLIP EMPTY · Tap <b>↻</b> to reload (${self.clips} clips left)`
      : `CLIP EMPTY · Press <b>[R]</b> to reload (${self.clips} clips left)`;
  } else {
    interactPrompt.className = 'interact-prompt hidden';
  }

  // Subtle Tactical Cover status badge (rocks & lush coastal plants!)
  if (self.alive && !showProgress && (self.inCover !== 'none' || data.crouchedInCover)) {
    coverBadge.classList.remove('hidden');
    if (self.inCover === 'plant') {
      coverBadge.textContent = data.crouchedInCover
        ? '🌿 HIDDEN IN PLANT COVER · 2× HEAL'
        : touchMode
          ? '🌿 IN PLANT COVER'
          : '🌿 IN PLANT COVER · Press [C] to crouch';
    } else if (self.inCover === 'rock') {
      coverBadge.textContent = data.crouchedInCover
        ? '🪨 CROUCHED BEHIND ROCK COVER · 2× HEAL'
        : touchMode
          ? '🪨 ROCK COVER'
          : '🪨 ROCK COVER · Press [C] to duck low';
    } else {
      coverBadge.textContent = self.crabClass === 'assassin'
        ? '🥷 CAMOUFLAGED · still = invisible, moving shimmers'
        : touchMode ? 'CROUCHED' : 'CROUCHED · Press [C] to stand';
    }
  } else {
    coverBadge.classList.add('hidden');
  }

  // Exposed gun warning
  const firearmExposed =
    self.alive &&
    !showProgress &&
    ((self.weapon !== 'hidden' && self.weapon !== 'knife' && self.weapon !== 'shotgun' &&
        (self.ammo > 0 || self.clips > 0)) ||
      (self.weapon === 'shotgun' && self.shotgunAmmo > 0));
  exposedWarning.classList.toggle('hidden', !firearmExposed);
  if (firearmExposed) {
    const label = self.weapon.toUpperCase();
    exposedWarning.innerHTML = touchMode
      ? `${label} EXPOSED · Hold <b>HIDE GUN</b> (3s)`
      : `${label} EXPOSED · Hold <b>[E]</b> (3s) to hide`;
  }

  // FPS Weapon Pill with Weapon Silhouette, Bullet/Shell Icons, and Clip Icon + Count!
  if (self.shotgunAmmo > 0) {
    const key = `sg:${self.shotgunAmmo}`;
    if (lastWeaponKey !== key) {
      lastWeaponKey = key;
      weaponIcon.className = 'weapon-icon shotgun-icon';
      weaponIcon.innerHTML = SHOTGUN_SVG;
      ammoIcons.innerHTML = renderShellIcons(self.shotgunAmmo, 3);
    }
    ammoIcons.classList.remove('hidden');
    clipsBlock.classList.add('hidden');
    knifeNote.classList.add('hidden');

    if (self.weapon === 'shotgun') {
      weaponStatus.textContent = 'EXPOSED';
      weaponStatus.className = 'status-dot exposed-tag';
    } else {
      weaponStatus.textContent = 'HIDDEN';
      weaponStatus.className = 'status-dot hidden-tag';
    }
  } else if (self.ammo > 0 || self.clips > 0) {
    const magSize = self.maxAmmo || 5;
    const key = `p:${self.crabClass}:${self.ammo}/${magSize}`;
    if (lastWeaponKey !== key) {
      lastWeaponKey = key;
      weaponIcon.className = 'weapon-icon';
      weaponIcon.innerHTML =
        self.crabClass === 'scout' ? SNIPER_SVG
        : self.crabClass === 'tank' ? M16_SVG
        : SILENCED_SVG;
      // Big M16 mag: numeric count instead of 30 bullet icons.
      ammoIcons.innerHTML = magSize > 10
        ? `<span class="ammo-big">${self.ammo}<span class="ammo-big-max">/${magSize}</span></span>`
        : renderBulletIcons(self.ammo, magSize);
    }
    ammoIcons.classList.remove('hidden');
    clipsBlock.classList.remove('hidden');
    knifeNote.classList.add('hidden');
    ammoCount.textContent = `${self.clips}`;

    if (self.weapon !== 'hidden' && self.weapon !== 'knife') {
      weaponStatus.textContent = 'EXPOSED';
      weaponStatus.className = 'status-dot exposed-tag';
    } else {
      weaponStatus.textContent = 'HIDDEN';
      weaponStatus.className = 'status-dot hidden-tag';
    }
  } else {
    if (lastWeaponKey !== 'knife') {
      lastWeaponKey = 'knife';
      weaponIcon.className = 'weapon-icon knife-icon';
      weaponIcon.innerHTML = KNIFE_SVG;
    }
    ammoIcons.classList.add('hidden');
    clipsBlock.classList.add('hidden');
    knifeNote.classList.remove('hidden');
    knifeNote.textContent = 'MELEE';
    weaponStatus.textContent = 'EMPTY';
    weaponStatus.className = 'status-dot hidden-tag';
  }
}

function pushFeedEvent(text: string, highlight: 'player' | 'npc' | 'info'): void {
  if (youDiedVisible || document.body.classList.contains('cinematic')) return; // clean death screen: no feed over YOU DIED
  const item = document.createElement('div');
  item.className = `feed-item ${highlight}`;
  item.textContent = text;
  killFeed.prepend(item);

  while (killFeed.children.length > 4) {
    killFeed.lastElementChild?.remove();
  }

  window.setTimeout(() => {
    item.remove();
  }, 5500);
}

function showBigBanner(title: string, subtitle: string, kind: 'victory' | 'danger' | 'stealth'): void {
  if (title === 'SHELL SHATTERED!') return; // YOU DIED overlay covers this
  if (youDiedVisible || document.body.classList.contains('cinematic')) return; // banners wait
  bigBannerTitle.textContent = title;
  bigBannerSub.textContent = subtitle;
  bigBanner.className = `big-banner ${kind}`;
  bigBanner.classList.remove('hidden');

  if (bannerTimeout !== null) clearTimeout(bannerTimeout);
  bannerTimeout = window.setTimeout(() => {
    bigBanner.classList.add('hidden');
  }, 2600);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}
