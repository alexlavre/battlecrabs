import './style.css';
import { BattleCrabsEngine, type HudUpdateData } from './game/engine';

const container = document.getElementById('game-container')!;
const joinScreen = document.getElementById('join-screen')!;
const joinForm = document.getElementById('join-form') as HTMLFormElement;
const nicknameInput = document.getElementById('nickname-input') as HTMLInputElement;
const lobbyStatusPill = document.getElementById('lobby-status-pill')!;

const hud = document.getElementById('hud')!;
const hudCounts = document.getElementById('hud-counts')!;
const muteBtn = document.getElementById('mute-btn')!;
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
const smokeBuffBadge = document.getElementById('smoke-buff-badge')!;
const seagullThreat = document.getElementById('seagull-threat')!;
const seagullEdgeMarker = document.getElementById('seagull-edge-marker')!;
const seagullPrompt = document.getElementById('seagull-prompt')!;
const selfHpWrap = document.getElementById('self-hp-wrap')!;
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

const youDiedOverlay = document.getElementById('you-died-overlay')!;
const youDiedKiller = document.getElementById('you-died-killer')!;
const youDiedCountdown = document.getElementById('you-died-countdown')!;
let youDiedVisible = false;
let youDiedFadeTimeout: number | null = null;

let bannerTimeout: number | null = null;
let recoilTimeout: number | null = null;
let hitmarkerTimeout: number | null = null;
let flashTimeout: number | null = null;

const toggleHelp = () => {
  helpOverlay.classList.toggle('hidden');
};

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
    if (hitmarkerTimeout !== null) clearTimeout(hitmarkerTimeout);
    hitmarkerTimeout = window.setTimeout(
      () => hitmarker.classList.add('hidden'),
      headshot ? 340 : 180
    );
  },
  onDamageFlash: () => {
    damageFlash.classList.add('active');
    if (flashTimeout !== null) clearTimeout(flashTimeout);
    flashTimeout = window.setTimeout(() => damageFlash.classList.remove('active'), 90);
  },
  onSeagullThreat: (active, angleRad, isBurrowed) => {
    seagullThreat.classList.toggle('hidden', !active);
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
      seagullPrompt.innerHTML = '⚠️ SEAGULL INCOMING · Press <b>[Q]</b> to hide under sand!';
    }
  },
  onToggleHelp: toggleHelp,
});

joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = nicknameInput.value.trim() || `Crab${Math.floor(100 + Math.random() * 899)}`;
  engine.joinGame(name);
  joinScreen.classList.add('hidden');
  hud.classList.remove('hidden');
  engine.requestPointerLock();
});

muteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const muted = engine.sound.toggleMute();
  muteBtn.textContent = muted ? '🔇' : '🔊';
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

  if (!data.joined) return;

  hudCounts.textContent = `${data.onlinePlayers}P · ${data.npcCount} Crabs`;
  crosshair.classList.toggle('aiming', data.isAiming);

  // Slim Leaderboard
  if (data.leaderboard.length === 0) {
    leaderboardList.innerHTML = `<div class="lb-row"><span>—</span><span class="lb-name">Empty</span><span>0</span></div>`;
  } else {
    leaderboardList.innerHTML = data.leaderboard
      .map((entry, idx) => {
        const isMe = data.self?.id === entry.id;
        const rank = idx === 0 ? '👑' : `${idx + 1}`;
        return `
          <div class="lb-row ${isMe ? 'me' : ''}">
            <span>${rank}</span>
            <span class="lb-name">${escapeHtml(entry.name)}</span>
            <span class="lb-score">${entry.score}</span>
          </div>
        `;
      })
      .join('');
  }

  const self = data.self;
  if (!self) return;

  // Souls-style YOU DIED screen while dead; fades out on respawn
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

  if (self.alive && hpRatio < 0.85) {
    const severity = Math.min(1, (0.85 - hpRatio) / 0.7);
    bloodOverlay.style.opacity = `${(severity * 0.96).toFixed(2)}`;
    bloodOverlay.classList.toggle('pulsing', hpRatio <= 0.55);
    const blurPx = (severity * 1.65).toFixed(2);
    const sat = (1 - severity * 0.42).toFixed(2);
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
  const showProgress = burying || looting || smoking || burrowed || reloading;
  buryOverlay.classList.toggle('hidden', !showProgress);
  if (showProgress) {
    if (burrowed) {
      buryTitle.textContent = 'HIDDEN UNDER SAND';
      const prog = Math.max(0, Math.min(1, self.burrowRemainingMs / 3800));
      buryBarFill.style.width = `${Math.round(prog * 100)}%`;
      buryTimer.textContent = `${(self.burrowRemainingMs / 1000).toFixed(1)}s`;
      burySub.textContent = 'Safe from seagulls · Popping up shortly';
    } else if (reloading) {
      buryTitle.textContent = 'RELOADING PISTOL';
      buryBarFill.style.width = `${Math.round(self.reloadProgress * 100)}%`;
      const leftSec = Math.max(0, 1.5 * (1 - self.reloadProgress));
      buryTimer.textContent = `${leftSec.toFixed(1)}s`;
      burySub.textContent = `${self.clips} clips in reserve`;
    } else {
      const prog = burying ? self.buryProgress : smoking ? self.smokeProgress : self.lootProgress;
      buryTitle.textContent = burying
        ? self.weapon === 'shotgun'
          ? 'HIDING SHOTGUN'
          : 'HIDING PISTOL'
        : smoking
        ? '🚬 SMOKING'
        : 'OPENING TREASURE BOX';
      buryBarFill.style.width = `${Math.round(prog * 100)}%`;
      const leftSec = Math.max(0, 3.0 * (1 - prog));
      buryTimer.textContent = `${leftSec.toFixed(1)}s`;
      burySub.textContent = smoking
        ? 'Keep holding [E] · Getting shot interrupts'
        : 'Keep holding [E] · Locked in place';
    }
  }

  // Context prompt for rare Shotgun pickup, Treasure Box, or Empty Reload!
  if (self.alive && !showProgress && data.nearShotgun) {
    interactPrompt.className = 'interact-prompt shotgun-prompt';
    interactPrompt.innerHTML = 'SHOTGUN · Press <b>[E]</b> to grab (Close-Range 1-Hit KO)';
  } else if (self.alive && !showProgress && data.nearCigPack) {
    interactPrompt.className = 'interact-prompt smoke-prompt';
    interactPrompt.innerHTML = '🚬 Hold <b>[E]</b> to smoke';
  } else if (self.alive && !showProgress && data.nearAmmoBox) {
    interactPrompt.className = 'interact-prompt';
    interactPrompt.innerHTML = 'TREASURE BOX · Hold <b>[E]</b> (3s) for +2 clips';
  } else if (self.alive && !showProgress && self.shotgunAmmo === 0 && self.ammo === 0 && self.clips > 0) {
    interactPrompt.className = 'interact-prompt';
    interactPrompt.innerHTML = `CLIP EMPTY · Press <b>[R]</b> to reload (${self.clips} clips left)`;
  } else {
    interactPrompt.className = 'interact-prompt hidden';
  }

  // Subtle Tactical Cover status badge (rocks & lush coastal plants!)
  if (self.alive && !showProgress && (self.inCover !== 'none' || data.crouchedInCover)) {
    coverBadge.classList.remove('hidden');
    if (self.inCover === 'plant') {
      coverBadge.textContent = data.crouchedInCover
        ? '🌿 HIDDEN IN PLANT COVER · 2× HEAL'
        : '🌿 IN PLANT COVER · Press [C] to crouch';
    } else if (self.inCover === 'rock') {
      coverBadge.textContent = data.crouchedInCover
        ? '🪨 CROUCHED BEHIND ROCK COVER · 2× HEAL'
        : '🪨 ROCK COVER · Press [C] to duck low';
    } else {
      coverBadge.textContent = 'CROUCHED · Press [C] to stand';
    }
  } else {
    coverBadge.classList.add('hidden');
  }

  // Exposed gun warning
  const firearmExposed =
    self.alive &&
    !showProgress &&
    ((self.weapon === 'pistol' && (self.ammo > 0 || self.clips > 0)) ||
      (self.weapon === 'shotgun' && self.shotgunAmmo > 0));
  exposedWarning.classList.toggle('hidden', !firearmExposed);
  if (firearmExposed) {
    const label = self.weapon === 'shotgun' ? 'SHOTGUN' : 'PISTOL';
    exposedWarning.innerHTML = `${label} EXPOSED · Hold <b>[E]</b> (3s) to hide`;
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
    const key = `p:${self.ammo}/${magSize}`;
    if (lastWeaponKey !== key) {
      lastWeaponKey = key;
      weaponIcon.className = 'weapon-icon';
      weaponIcon.innerHTML = PISTOL_SVG;
      ammoIcons.innerHTML = renderBulletIcons(self.ammo, magSize);
    }
    ammoIcons.classList.remove('hidden');
    clipsBlock.classList.remove('hidden');
    knifeNote.classList.add('hidden');
    ammoCount.textContent = `${self.clips}`;

    if (self.weapon === 'pistol') {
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
