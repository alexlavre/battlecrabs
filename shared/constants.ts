export const GAME_CONSTANTS = {
  TICK_RATE: 20,
  WORLD_RADIUS: 92,
  WATER_LEVEL: 0,
  MAX_WADE_DEPTH: -0.72,

  // Regular NPC crabs. Total NPCs on the island = 25 including the
  // Monday coffee crab; the golden crab temporarily transforms one
  // regular NPC instead of adding a 26th.
  NPC_COUNT: 24,
  NPC_TOTAL_COUNT: 25,

  CRAB_MIN_SCALE: 0.78,
  CRAB_MAX_SCALE: 1.28,
  CRAB_BASE_RADIUS: 0.72,

  // Health & damage. Pistol hit zones: headshot = instant kill, body = 50
  // (2 hits), limbs/claws/legs = 25 (4 hits, a full 5-round mag minus one).
  // Knife stays flat 34 (3 hits) with no zones; shotgun pellets scale by zone.
  CRAB_MAX_HP: 100,
  PISTOL_DAMAGE: 50, // body zone
  PISTOL_HEADSHOT_DAMAGE: 150, // head zone: one-shot kill from full HP
  PISTOL_LIMB_DAMAGE: 25, // limb zone: 4 hits to kill
  KNIFE_DAMAGE: 34,
  // Seagull strike rule: a full-HP player is left at this % of max HP
  // (10 HP); a player below full HP is killed outright.
  SEAGULL_HP_REMAINING_PERCENT: 10,
  // Below this HP a crab visibly bleeds: drips + ground blood pools (client).
  BLEED_HP_THRESHOLD: 35,
  // HP regen is movement-aware (server infers speed from position deltas):
  // not running (stationary/walking) heals fast, sprinting heals much
  // slower, cover (crouch/burrow behind rock/plant) is fastest of all.
  // Speed above REGEN_SPRINT_SPEED_THRESHOLD counts as sprinting (walk 5.7,
  // sprint 9.4; smoke-buffed walk is 7.1 so it still heals at walk rate).
  REGEN_DELAY_MS: 4000, // not running: regen starts 4s after last damage
  REGEN_HP_PER_SEC: 9, // not running: 2x the old flat rate
  REGEN_SPRINT_DELAY_MS: 12000, // sprinting: regen barely starts
  REGEN_SPRINT_HP_PER_SEC: 1.1, // sprinting: ~1/8 of the not-running rate
  REGEN_COVER_DELAY_MS: 3000,
  REGEN_COVER_HP_PER_SEC: 12,
  REGEN_SPRINT_SPEED_THRESHOLD: 7.5,

  // Predator seagulls (3 seconds to react when targeted!). Dives every
  // 5.5-9.5s; base 1-in-7 chance to target a real player (was 1-in-25),
  // +2.5% per extra alive player, capped at 40%. Once locked onto a
  // player the gull homes on their CURRENT position for the whole dive:
  // running, cover and smoke do not save you. The only escapes are
  // burrowing under sand, or a dodge-roll STARTED within this window
  // before impact (roll too early and it still connects).
  SEAGULL_MIN_INTERVAL_MS: 5500,
  SEAGULL_MAX_INTERVAL_MS: 9500,
  SEAGULL_PLAYER_CHANCE: 1 / 7,
  SEAGULL_PLAYER_CHANCE_PER_EXTRA_PLAYER: 0.025,
  SEAGULL_PLAYER_CHANCE_MAX: 0.4,
  SEAGULL_DIVE_MS: 3000,
  SEAGULL_ESCAPE_MS: 2400,
  SEAGULL_STRIKE_RADIUS: 2.6, // NPC strikes; player lock-on always connects unless dodged/burrowed
  SEAGULL_ROLL_DODGE_WINDOW_MS: 350,

  // Player-only Sand Burrow (hide underground from seagulls; NPCs cannot do this!)
  BURROW_DURATION_MS: 3800,
  BURROW_POST_SEAGULL_MS: 650,
  BURROW_COOLDOWN_MS: 5500,

  WALK_SPEED: 5.7,
  SPRINT_SPEED: 9.4,
  BLEND_WALK_SPEED: 3.2,
  STAMINA_MAX: 100,
  STAMINA_SPRINT_DRAIN_PER_SEC: 100 / 3, // Exact 3 seconds of continuous sprinting!
  STAMINA_REGEN_SLOW: 10.5, // Slow regen when away from food (~9.5s full)
  STAMINA_REGEN_FOOD: 38.0, // Fast regen near seaweed or starfish (~2.6s full)
  STAMINA_ROLL_COST: 22,
  NPC_MIN_SPEED: 2.3,
  NPC_MAX_SPEED: 3.9,
  NPC_PANIC_SPEED: 7.4,
  PANIC_DURATION_MS: 3000,
  PANIC_RADIUS_PISTOL: 24,
  PANIC_RADIUS_SHOTGUN: 32,

  GRAVITY: 24.5,
  JUMP_VELOCITY: 9.4,

  ROLL_SPEED: 14.5,
  ROLL_DURATION_MS: 440,
  ROLL_COOLDOWN_MS: 1050,

  PISTOL_MAG_SIZE: 5,
  PISTOL_INITIAL_CLIPS: 3,
  PISTOL_RELOAD_MS: 1500,
  PISTOL_RANGE: 48,
  PISTOL_COOLDOWN_MS: 520,
  // Hit zones are sub-spheres in gameServer.castProjectileRay (head/body/limb).

  // Small Ammo Treasure Boxes (hold E for 3s to add +2 clips; random spawns up to cap)
  AMMO_BOX_INITIAL_COUNT: 2,
  AMMO_BOX_MAX_ACTIVE: 6,
  AMMO_BOX_CLIPS_GAIN: 2,
  AMMO_BOX_INTERACT_RANGE: 3.4,
  AMMO_BOX_LOOT_MS: 3000,
  AMMO_BOX_SPAWN_MIN_MS: 10000,
  AMMO_BOX_SPAWN_MAX_MS: 18000,

  // Special Island Shotgun Pickup (close-range multi-pellet 1-hit kill!)
  SHOTGUN_AMMO: 3,
  SHOTGUN_PELLETS: 7,
  SHOTGUN_PELLET_DAMAGE: 26, // body pellet; head pellet x2, limb pellet x0.5 (see zone multipliers)
  SHOTGUN_HEADSHOT_MULTIPLIER: 2,
  SHOTGUN_LIMB_MULTIPLIER: 0.5,
  SHOTGUN_RANGE: 14.5,
  SHOTGUN_SPREAD: 0.145, // conical spread radians
  SHOTGUN_COOLDOWN_MS: 880,
  SHOTGUN_PICKUP_RANGE: 3.2,
  SHOTGUN_RESPAWN_MS: 26000,

  BURY_DURATION_MS: 3000,

  // Easter egg: cigarette packs by the shipwreck. Hold E 3s to smoke, then
  // 45s of unlimited stamina, +25% speed and steadier aim ("focus": recoil
  // x0.45, shotgun spread x0.55, slightly deeper ADS zoom). The joke cost is
  // -1 HP/s during the buff (total -45), floored at 1 HP so it never kills.
  // Each pack is consumed on use and respawns after 60s. Re-smoking while
  // buffed refreshes the timer; it never stacks.
  SMOKE_CHANNEL_MS: 3000,
  SMOKE_BUFF_MS: 45000,
  SMOKE_SPEED_MULTIPLIER: 1.25,
  SMOKE_HP_DRAIN_PER_SEC: 1,
  SMOKE_HP_FLOOR: 1,
  SMOKE_PACK_RESPAWN_MS: 60000,
  SMOKE_INTERACT_RANGE: 3.2,
  SMOKE_FOCUS_RECOIL_MULTIPLIER: 0.45,
  SMOKE_FOCUS_SPREAD_MULTIPLIER: 0.55,
  SMOKE_FOCUS_ADS_FOV_BONUS: 4, // extra degrees of ADS zoom while buffed

  KNIFE_RANGE: 3.6,
  KNIFE_COOLDOWN_MS: 420,
  KNIFE_ARC_DOT: 0.22,
  KNIFE_SHOW_MS: 380,

  RESPAWN_DELAY_MS: 8000, // YOU DIED sequence, then sky-gazing spectate countdown

  // Cinematic join (initial join only, never respawn/round start):
  // camera swoops volcano -> beach, BATTLECRABS title slams in, then
  // the crab parachutes to its spawn. Server grants spawn protection
  // for the whole drop so the landing cannot be farmed; skipping or
  // landing ends protection early (cinematic_done), and the hard cap
  // below bounds it even if the client never reports landing.
  CINEMATIC_JOIN_MS: 7200,
  CINEMATIC_JOIN_REDUCED_MS: 2200, // prefers-reduced-motion: short fade/drop
  CINEMATIC_DROP_HEIGHT: 24, // units above spawn the crab starts its drop
  CINEMATIC_PROTECTION_MS: 9000, // hard cap from join, incl. landing grace
  NPC_RESPAWN_DELAY_MS: 5500,

  PLAYER_KILL_POINTS: 5,
  NPC_KILL_POINTS: 1,

  CHAT_BUBBLE_DURATION_MS: 4200,

  // ---- Arcade mega-pass -------------------------------------------------
  // Throwables. [G] smoke bomb, [H] coconut bomb (grenade).
  // Smoke bombs: 0 on spawn/respawn; must be picked up from ammo
  // treasure boxes (+1 each) and at most 1 can be carried. No mutator
  // exception: there is no unlimited-smoke mode anywhere.
  SMOKE_BOMB_START: 0,
  SMOKE_BOMB_MAX: 1, // max carry, reachable only via treasure boxes
  SMOKE_CLOUD_RADIUS: 6.5,
  SMOKE_CLOUD_MS: 7500,
  THROW_COOLDOWN_MS: 800,
  THROW_SPEED: 16.5,
  THROW_UP_BOOST: 5.6,
  COCONUT_PICKUP_RANGE: 3.2,
  COCONUT_RESPAWN_MS: 45000,
  COCONUT_RAIN_RESPAWN_MS: 8000, // Coconut Rain mutator pickup respawn
  // Hold [H] to aim: MOUSE moves a ground target (forward = farther,
  // sideways = sideways) independent of the camera; release throws to
  // that target. The bomb cooks from the moment
  // [H] is pressed: hold the full 3s and it explodes in your claw
  // (lethal core on the holder). There is no cancel. After a throw the
  // landed fuse is the cook time left over, clamped to
  // [COCONUT_MIN_LANDED_FUSE_MS, COCONUT_FUSE_MS], so a well-cooked bomb
  // goes off almost as soon as it lands but always reaches the spot.
  COCONUT_COOK_MS: 3000,
  COCONUT_AIM_MOVE_MULTIPLIER: 0.45, // movement while holding [H] (no sprint/roll/jump)
  COCONUT_TARGET_MIN_RANGE: 4, // mouse-aimed target clamp, units from crab
  COCONUT_TARGET_MAX_RANGE: 34,
  COCONUT_TARGET_DEFAULT_RANGE: 16, // target starts this far ahead
  COCONUT_TARGET_MOUSE_SENSITIVITY: 0.045, // target units per mouse pixel
  COCONUT_FUSE_MS: 1600, // max fuse after landing (direct crab impact = instant)
  COCONUT_MIN_LANDED_FUSE_MS: 250,
  COCONUT_RADIUS: 7.5,
  // Inner lethal zone: within COCONUT_LETHAL_RADIUS the blast deals
  // COCONUT_LETHAL_DAMAGE (instant kill from full HP) and dodge-roll does
  // NOT halve it. Outside, damage falls quadratically from
  // COCONUT_MAX_DAMAGE at the lethal edge to COCONUT_MIN_DAMAGE at
  // COCONUT_RADIUS, and roll halves that outer damage. Burrowed = immune.
  COCONUT_LETHAL_RADIUS: 2.5,
  COCONUT_LETHAL_DAMAGE: 120,
  COCONUT_MAX_DAMAGE: 92, // just outside lethal zone, falls off to COCONUT_MIN_DAMAGE
  COCONUT_MIN_DAMAGE: 14,
  COCONUT_KNOCKBACK: 17,
  // Battlefield-style concussion for survivors near the blast: dizziness,
  // camera sway/roll, edge blur and muffled ringing for 5s, decaying.
  // Intensity scales with proximity inside this radius (wider than the
  // damage radius, so near-misses still rattle you).
  CONCUSSION_RADIUS: 10.5,
  CONCUSSION_MS: 5000,

  // Rounds + King Crab. Env overrides for tests: ROUND_MS, INTERMISSION_MS.
  ROUND_MS: 5 * 60 * 1000,
  INTERMISSION_MS: 8000,
  ROUND_COUNTDOWN_MS: 10000, // last-10s HUD countdown + ticks

  // Killstreaks: kills chained within the window; bonus points on player
  // kills only (NPC kills chain the streak but pay no bonus).
  STREAK_WINDOW_MS: 12000, // chain window; PAUSED while dead (8s respawn) and restored on respawn
  STREAK_BONUS_CAP: 5,

  // Golden crab event. Env override for tests: GOLDEN_INTERVAL_MS.
  GOLDEN_INTERVAL_MIN_MS: 180000,
  GOLDEN_INTERVAL_MAX_MS: 240000,
  GOLDEN_LIFETIME_MS: 45000,
  GOLDEN_KILL_POINTS: 15,
  GOLDEN_SPEED: 8.6,

  // Taunts [1-4]: proximity squeaks + speech bubble.
  // Easter egg: the Kraken. Entering the water rolls a random reaction
  // threshold in [2s, 5s] (re-rolled every entry; leaving resets). While
  // the timer runs, bubbles churn around the player, intensifying as the
  // threshold nears. Then a very short 0.4s warning and a fast tentacle
  // slap: INSTANT KILL regardless of HP if still in the water, corpse
  // flung toward shore. Reaching sand before the slap dodges it.
  // No help-text mention.
  KRAKEN_WATER_MIN_MS: 2000,
  KRAKEN_WATER_MAX_MS: 5000,
  KRAKEN_WARN_MS: 400,
  KRAKEN_BUBBLE_INTERVAL_MS: 400, // bubble tell events while timer runs
  KRAKEN_KNOCKBACK: 15,
  KRAKEN_DEPTH: -0.25, // terrain height below this counts as "in the water"
  KRAKEN_PLAYER_COOLDOWN_MS: 20000,
  KRAKEN_GLOBAL_COOLDOWN_MS: 6000,

  TAUNT_COOLDOWN_MS: 2500,
  TAUNT_RADIUS: 38,

  // Karma -> THE DEVIL: killing this many ANIMALS (parrots and
  // seagulls only; NPC crabs, golden crab and player kills do NOT
  // count) transforms the killer into the devil until death: dark
  // shell, horns, wings, embers, NPCs flee, seagulls prefer them, and
  // whoever kills the devil earns the bounty. Animals have 1 HP (any
  // weapon hit kills), pay 0 points and do not chain killstreaks:
  // karma is the price. Karma + devil reset on death and round start.
  // The karma count is HIDDEN (never sent to the client); each animal
  // kill only flashes a "-1 karma" popup on the killer's screen.
  KARMA_DEVIL_THRESHOLD: 2,
  DEVIL_BOUNTY_POINTS: 10, // bonus on top of the normal player-kill points
  DEVIL_FLEE_RADIUS: 16, // NPCs panic-flee a devil inside this radius

  // Parrot NPCs: perch on palms/rocks/shipwreck mast, fly between
  // perches, and mob any player they SEE with a gun exposed (pistol or
  // shotgun out; smoke breaks line of sight), orbiting and squawking
  // until the gun is hidden/buried. Parrots ARE hittable now (1 HP):
  // silencing the snitch costs -1 karma. A replacement parrot flies
  // in after PARROT_RESPAWN_MS.
  PARROT_COUNT: 6,
  PARROT_DETECT_RADIUS: 14,
  PARROT_ORBIT_RADIUS: 3.5,
  PARROT_ORBIT_HEIGHT: 2.6, // above the mobbed player
  PARROT_NOISE_RADIUS: 30, // squawks audible inside this
  PARROT_FLY_SPEED: 13,
  PARROT_SQUAWK_MIN_MS: 900,
  PARROT_SQUAWK_MAX_MS: 1400,
  PARROT_RESPAWN_MS: 30000, // replacement parrot flies in after a kill
  PARROT_HIT_RADIUS: 0.8, // projectile hit sphere around the parrot body
  SEAGULL_HIT_RADIUS: 1.0, // projectile hit sphere around a predator gull
  ANIMAL_HP: 1, // parrots + seagulls: any weapon hit kills
  WILDLIFE_RESPAWN_MS: 25000, // sea turtles, sand snakes, iguanas respawn

  // ---- Feel pass -------------------------------------------------------
  // Crab movement identity: sideways scuttle is fastest, backpedal
  // slowest. Applied client-side to the move vector; the server speed
  // cap already sits at roll speed + headroom, and explicitly accounts
  // for the strafe multiplier so legitimate strafing is never clamped.
  STRAFE_SPEED_MULTIPLIER: 1.15,
  BACKPEDAL_SPEED_MULTIPLIER: 0.85,
  SPRINT_FOV_KICK_DEG: 4, // extra FOV eased in while sprinting
  // Aim magnetism (server): a ray that misses every hit zone but passes
  // within this margin of the body sphere, inside this range, counts as
  // a limb graze. Small enough to only forgive near-misses.
  AIM_MAGNET_MARGIN: 0.18,
  AIM_MAGNET_RANGE: 18,
  // Final-minute crescendo: last 60s of a round = double points (cap
  // x2 total; does not stack to x4 on Double Points day), seagulls
  // dive angrier, and a golden crab is guaranteed.
  FINAL_MINUTE_MS: 60000,
  FINAL_MINUTE_POINTS_MULTIPLIER: 2,
  FINAL_MINUTE_SEAGULL_INTERVAL_MULTIPLIER: 0.55, // dive interval x this

  // ---- Volcano island event -------------------------------------------
  // The offshore volcano randomly awakens: warning rumble/banner, then
  // lava rocks arc onto the crab island. Red ground markers show each
  // impact zone with a shrinking ring. Direct hit = instant death;
  // near the zone = falloff damage + knockback + concussion. Burrowed
  // crabs are safe underground; rolling halves near damage, never a
  // direct hit. Env overrides for tests: VOLCANO_FIRST_MS (first
  // eruption delay), VOLCANO_INTERVAL_MS (fixed gap between eruptions).
  VOLCANO_INTERVAL_MIN_MS: 90000,
  VOLCANO_INTERVAL_MAX_MS: 180000,
  VOLCANO_FIRST_MIN_MS: 45000, // first eruption comes sooner so players learn it exists
  VOLCANO_FIRST_MAX_MS: 90000,
  VOLCANO_WARNING_MS: 3000, // rumble + banner + crater glow before rocks fly
  VOLCANO_ROCK_COUNT_MIN: 6,
  VOLCANO_ROCK_COUNT_MAX: 10,
  VOLCANO_ROCK_FLIGHT_MIN_MS: 2500,
  VOLCANO_ROCK_FLIGHT_MAX_MS: 4000,
  VOLCANO_DIRECT_RADIUS: 1.6, // inside this: instant death
  VOLCANO_DIRECT_DAMAGE: 150,
  VOLCANO_BLAST_RADIUS: 5, // near-damage zone shown by the red marker
  VOLCANO_NEAR_MAX_DAMAGE: 60, // just outside the direct zone
  VOLCANO_NEAR_MIN_DAMAGE: 15, // at the marker edge
  VOLCANO_KNOCKBACK: 15,
  VOLCANO_CONCUSSION_RADIUS: 9,

  // ---- Meme easter egg pack (no help-text spoilers) -------------------
  // 1. Konami code (client sequence, server-validated once per round):
  // pixel sunglasses until death + DEAL WITH IT banner.
  // 2. Crab Rave: press [R] three times quickly near the shipwreck.
  // 15s global dance party, 3min global cooldown. Env override for
  // tests: RAVE_COOLDOWN_MS.
  RAVE_DURATION_MS: 15000,
  RAVE_COOLDOWN_MS: 180000,
  RAVE_WRECK_RADIUS: 16, // trigger zone around the shipwreck centre
  RAVE_PRESS_WINDOW_MS: 1600, // three [R] presses inside this (client)
  // 3. Press [F] near a recent corpse to pay respects (salute). [F] is
  // also the knife: the client only routes [F] to respects when a
  // corpse it saw die is in range; the server re-validates.
  RESPECTS_RANGE: 3.8,
  CORPSE_TTL_MS: 30000, // death spots stay respect-able this long
  RESPECTS_SALUTE_MS: 1600,
  // 4. Monday coffee crab: one tired NPC by the wreck, half speed
  // (quarter on Mondays), sigh bubbles. Killing him is -2 karma
  // (instant devil) and 0 points. Respawns next round.
  COFFEE_KARMA: 2,
  COFFEE_SPEED: 1.7, // ~half NPC speed
  COFFEE_MONDAY_SPEED: 0.9, // Mondays are hard
  // 5. Golden toilet hidden by the wreck: [E] to sit (below weapon
  // pickups in interact priority), +5 points, once per round globally.
  TOILET_RANGE: 3.2,
  TOILET_POINTS: 5,
  TOILET_SIT_MS: 2000,

  // ---- Armor + supply drop + classes ---------------------------------
  // Armor is a pool absorbed before HP (100 HP + 50 armor = 150%
  // effective health). It never regenerates. Bypass rules live in
  // gameServer.damagePlayer: sniper, kraken, volcano direct hit and
  // coconut lethal core ignore armor; everything else chews armor
  // first (a 150 pistol headshot exactly deletes 50 armor + 100 HP).
  ARMOR_MAX: 50,
  TANK_START_ARMOR: 25, // 25 armor points = 125% total health
  // Supply drop: once per round, parachutes in with this much round
  // time left, smoke flare + beam. Hold E 6s to unpack (damage or
  // releasing interrupts): full HP, full armor, full ammo/throwables.
  // Env override for tests: SUPPLY_DROP_AFTER_MS (ms after round start).
  SUPPLY_DROP_AT_REMAINING_MS: 150000, // 2:30 left in a 5:00 round
  SUPPLY_DROP_FALL_MS: 7000,
  SUPPLY_DROP_HEIGHT: 36,
  SUPPLY_UNPACK_MS: 6000,
  SUPPLY_INTERACT_RANGE: 3.8,
  // Scout sniper: one-shot kill any zone, armor-piercing, slow bolt.
  SNIPER_DAMAGE: 200,
  SNIPER_MAG_SIZE: 4,
  SNIPER_INITIAL_CLIPS: 3, // spare mags
  SNIPER_COOLDOWN_MS: 1600,
  SNIPER_RELOAD_MS: 2200,
  SNIPER_RANGE: 110,
  SNIPER_SCOPE_FOV: 12, // Battlefield-style scope zoom (degrees)
  // Tank M16: full-auto, 30 loaded + 1 spare mag = 2 mags total.
  M16_DAMAGE_BODY: 12,
  M16_DAMAGE_HEAD: 24,
  M16_DAMAGE_LIMB: 7,
  M16_MAG_SIZE: 30,
  M16_INITIAL_CLIPS: 1,
  M16_COOLDOWN_MS: 125, // 8 rounds/sec
  M16_RELOAD_MS: 2000,
  M16_RANGE: 55,
  M16_SPREAD_BASE: 0.008,
  M16_SPREAD_BLOOM_MAX: 0.034,
  TANK_SPEED_MULTIPLIER: 0.82, // -18% movement (walk/sprint/roll)
  // Assassin silenced pistol: classic pistol damage, tiny panic /
  // parrot-detection radius, silent footsteps, crouch camouflage.
  SILENCED_PANIC_RADIUS: 6,
  SILENCED_PARROT_DETECT_RADIUS: 6,
  CLASS_PARROT_DETECT_RADIUS: 18, // sniper/M16 are loud and long

  // ---- Proximity voice chat (WebRTC mesh, push-to-talk) ---------------
  // Audio is peer-to-peer; the game server only relays signaling and
  // never sees or stores audio. Each client keeps at most this many
  // nearest voice peers, so upload/CPU stay bounded as the island fills.
  VOICE_PEER_LIMIT: 8,
  VOICE_FULL_DISTANCE: 6, // full volume inside this range (units)
  VOICE_MAX_DISTANCE: 28, // silent at and beyond this range
  VOICE_CONNECT_DISTANCE: 46, // start connecting before voices are audible
  VOICE_DISCONNECT_DISTANCE: 58, // hysteresis so boundary peers do not flap
  VOICE_DEAD_LISTENER_MULTIPLIER: 0.25, // ghosts hear faintly, cannot talk
  VOICE_PEAK_GAIN: 1.45, // close-range boost; master limiter catches peaks
} as const;

/**
 * Proximity voice volume for a speaker `dist` units away: full inside
 * VOICE_FULL_DISTANCE, smooth cosine fade to silence at
 * VOICE_MAX_DISTANCE. Dead speakers are silent; a dead listener hears
 * at ghost volume. Pure math, unit-tested.
 */
export function voiceGain(dist: number, speakerAlive = true, listenerAlive = true): number {
  if (!speakerAlive || !Number.isFinite(dist)) return 0;
  const d = Math.max(0, dist);
  let gain: number;
  if (d <= GAME_CONSTANTS.VOICE_FULL_DISTANCE) gain = 1;
  else if (d >= GAME_CONSTANTS.VOICE_MAX_DISTANCE) gain = 0;
  else {
    const t =
      (d - GAME_CONSTANTS.VOICE_FULL_DISTANCE) /
      (GAME_CONSTANTS.VOICE_MAX_DISTANCE - GAME_CONSTANTS.VOICE_FULL_DISTANCE);
    gain = 0.5 * (1 + Math.cos(Math.PI * t)); // smooth 1 -> 0
    gain = Math.pow(gain, 1.35); // a touch quieter through the mid-range
  }
  gain *= GAME_CONSTANTS.VOICE_PEAK_GAIN;
  return listenerAlive ? gain : gain * GAME_CONSTANTS.VOICE_DEAD_LISTENER_MULTIPLIER;
}

/**
 * Stereo pan (-1 left .. +1 right) for a speaker offset (dx, dz) from
 * the listener, relative to camera yaw. Camera forward is
 * (-sin(yaw), -cos(yaw)) and right is (cos(yaw), -sin(yaw)), matching
 * the engine's look/move math. Pure math, unit-tested.
 */
export function voicePan(dx: number, dz: number, camYaw: number): number {
  const dist = Math.hypot(dx, dz);
  if (!Number.isFinite(dist) || dist < 0.001) return 0;
  const rightX = Math.cos(camYaw);
  const rightZ = -Math.sin(camYaw);
  const pan = (dx * rightX + dz * rightZ) / dist;
  return Math.max(-1, Math.min(1, pan)) * 0.85; // never hard-pan fully
}

/**
 * Lowpass cutoff for a voice: bright up close, duller with distance,
 * and properly muffled when either crab is burrowed under the sand.
 */
export function voiceLowpassHz(
  dist: number,
  speakerBurrowed = false,
  listenerBurrowed = false
): number {
  const t = Math.max(
    0,
    Math.min(
      1,
      (Math.max(0, dist) - GAME_CONSTANTS.VOICE_FULL_DISTANCE) /
        (GAME_CONSTANTS.VOICE_MAX_DISTANCE - GAME_CONSTANTS.VOICE_FULL_DISTANCE)
    )
  );
  let hz = 16000 * Math.pow(2400 / 16000, t); // exponential 16k -> 2.4k
  if (speakerBurrowed) hz = Math.min(hz, 650);
  if (listenerBurrowed) hz = Math.min(hz, 900);
  return hz;
}

export const COFFEE_SIGH_LINES = [
  '☕',
  'mondays...',
  'five more minutes',
  'need more coffee',
  'is it friday yet?',
  '☕☕☕',
] as const;

/** Monday check for the coffee crab (server local date; env forces it). */
export function isCoffeeMonday(now: number): boolean {
  if (typeof process !== 'undefined' && process.env?.COFFEE_MONDAY === '1') return true;
  return new Date(now).getDay() === 1;
}

/**
 * Volcano rock damage at a distance from the impact point. Direct zone
 * (<=1.6u) is lethal and ignores dodge-roll; outside it falls off
 * quadratically from 60 to 15 at the 5u marker edge, halved while
 * rolling. Burrowed immunity is handled by the caller. 0 beyond 5u.
 */
export function volcanoDamage(dist: number, rolling: boolean): number {
  if (dist > GAME_CONSTANTS.VOLCANO_BLAST_RADIUS) return 0;
  if (dist <= GAME_CONSTANTS.VOLCANO_DIRECT_RADIUS) {
    return GAME_CONSTANTS.VOLCANO_DIRECT_DAMAGE;
  }
  const t =
    (GAME_CONSTANTS.VOLCANO_BLAST_RADIUS - dist) /
    (GAME_CONSTANTS.VOLCANO_BLAST_RADIUS - GAME_CONSTANTS.VOLCANO_DIRECT_RADIUS);
  const dmg = Math.round(
    GAME_CONSTANTS.VOLCANO_NEAR_MIN_DAMAGE +
      (GAME_CONSTANTS.VOLCANO_NEAR_MAX_DAMAGE - GAME_CONSTANTS.VOLCANO_NEAR_MIN_DAMAGE) * t * t
  );
  return rolling ? Math.round(dmg / 2) : dmg;
}

export const DEVIL_SCREAMS = [
  'THE DEVIL!! RUN!!',
  'IT KILLS THE ANIMALS!',
  'HORNS! IT HAS HORNS!',
  'SEAGULLS, TAKE THE DEVIL!',
] as const;

export const PARROT_SQUAWKS = [
  'SQUAWK! GUN! GUN!',
  'SQUAWK! HE HAS A GUN!',
  'AWK! PISTOL! PISTOL!',
  'SQUAWK! MURDERER!',
] as const;

// Daily mutators (server picks deterministically by UTC date; override with
// server env MUTATOR=<id> or client URL ?mutator=<id> for testing — the URL
// form is forwarded on join and only honored if the server has no env set
// and the round has not started scoring yet... simpler: env wins, else the
// first joiner's ?mutator= wins for the server's lifetime).
export const MUTATORS = [
  { id: 'seagull_storm', name: '🦅 SEAGULL STORM', desc: 'Seagulls dive twice as often and hunt players harder.' },
  { id: 'double_points', name: '✨ DOUBLE POINTS', desc: 'Every point counts double this round.' },
  { id: 'shotgun_island', name: '💥 SHOTGUN ISLAND', desc: 'Everyone spawns with a blunderbuss. Shotgun respawns fast.' },
  { id: 'fog', name: '🌫️ FOG', desc: 'Sea fog rolls in. Trust your ears, not your eyes.' },
  { id: 'golden_hour', name: '👑 GOLDEN HOUR', desc: 'Golden crabs appear far more often. Catch them!' },
  { id: 'coconut_rain', name: '🥥 COCONUT RAIN', desc: 'Coconut bombs respawn in 8 seconds. Cook responsibly.' },
] as const;
export type MutatorId = (typeof MUTATORS)[number]['id'];

// ---- Classes (selected on join; changeable during intermission) ----
// Default is Assassin: closest to the classic hidden-pistol gameplay.
export const CRAB_CLASSES = [
  {
    id: 'scout', name: 'Scout', icon: '🎯', weapon: 'sniper',
    weaponName: 'Sniper Rifle',
    desc: 'One-shot kill, armor-piercing. Hold RMB / ADS for scope. Slow bolt cycle.',
    stats: 'DMG ★★★★★ · SPD ★★★ · STEALTH ★★',
  },
  {
    id: 'tank', name: 'Tank', icon: '🛡️', weapon: 'm16',
    weaponName: 'M16',
    desc: 'Full-auto M16 (30 + 1 spare mag), starts with 25 armor, 18% slower.',
    stats: 'DMG ★★★ · SPD ★★ · ARMOR ★★★★',
  },
  {
    id: 'assassin', name: 'Assassin', icon: '🥷', weapon: 'silenced',
    weaponName: 'Silenced Pistol',
    desc: 'Silent steps, silenced pistol parrots barely notice, crouch [C] for camouflage.',
    stats: 'DMG ★★★ · SPD ★★★ · STEALTH ★★★★★',
  },
] as const;
export type CrabClassId = (typeof CRAB_CLASSES)[number]['id'];
export const DEFAULT_CRAB_CLASS: CrabClassId = 'assassin';
export function sanitizeCrabClass(raw: unknown): CrabClassId {
  return CRAB_CLASSES.some((c) => c.id === raw) ? (raw as CrabClassId) : DEFAULT_CRAB_CLASS;
}
export function crabClassIndex(id: CrabClassId): number {
  return Math.max(0, CRAB_CLASSES.findIndex((c) => c.id === id));
}
export function classSpeedMultiplier(id: CrabClassId): number {
  return id === 'tank' ? GAME_CONSTANTS.TANK_SPEED_MULTIPLIER : 1;
}
export function classMagSize(id: CrabClassId): number {
  return id === 'scout'
    ? GAME_CONSTANTS.SNIPER_MAG_SIZE
    : id === 'tank'
      ? GAME_CONSTANTS.M16_MAG_SIZE
      : GAME_CONSTANTS.PISTOL_MAG_SIZE;
}
export function classInitialClips(id: CrabClassId): number {
  return id === 'scout'
    ? GAME_CONSTANTS.SNIPER_INITIAL_CLIPS
    : id === 'tank'
      ? GAME_CONSTANTS.M16_INITIAL_CLIPS
      : GAME_CONSTANTS.PISTOL_INITIAL_CLIPS;
}
export function classReloadMs(id: CrabClassId): number {
  return id === 'scout'
    ? GAME_CONSTANTS.SNIPER_RELOAD_MS
    : id === 'tank'
      ? GAME_CONSTANTS.M16_RELOAD_MS
      : GAME_CONSTANTS.PISTOL_RELOAD_MS;
}
export function classCooldownMs(id: CrabClassId): number {
  return id === 'scout'
    ? GAME_CONSTANTS.SNIPER_COOLDOWN_MS
    : id === 'tank'
      ? GAME_CONSTANTS.M16_COOLDOWN_MS
      : GAME_CONSTANTS.PISTOL_COOLDOWN_MS;
}
/** Ammo-box clips gained per class (big mags gain fewer). */
export function classAmmoBoxClips(id: CrabClassId): number {
  return id === 'assassin' ? GAME_CONSTANTS.AMMO_BOX_CLIPS_GAIN : 1;
}
/**
 * Armor absorption: armor pool first, HP takes the remainder.
 * Bypass damage (sniper/kraken/volcano-direct/coconut-core) skips
 * the pool entirely. Pure math, unit-tested.
 */
export function applyArmor(
  hp: number, armor: number, damage: number, bypassArmor = false
): { hp: number; armor: number; armorDamage: number; hpDamage: number } {
  const dmg = Math.max(0, damage);
  if (bypassArmor || armor <= 0) {
    return { hp: Math.max(0, hp - dmg), armor: Math.max(0, armor), armorDamage: 0, hpDamage: dmg };
  }
  const armorDamage = Math.min(armor, dmg);
  const hpDamage = dmg - armorDamage;
  return {
    hp: Math.max(0, hp - hpDamage),
    armor: armor - armorDamage,
    armorDamage,
    hpDamage,
  };
}


// Unlockable cosmetics. Lifetime points are tracked client-side in
// localStorage (cosmetics are client-trusted; server only sanitizes enums).
// Index 0 = default. King Crab gold + crown overrides both.
export const SHELL_COLORS = [
  { name: 'Crimson', color: 0xd45238, unlockAt: 0 },
  { name: 'Ocean', color: 0x2e7fc2, unlockAt: 50 },
  { name: 'Jade', color: 0x2fa36b, unlockAt: 150 },
  { name: 'Violet', color: 0x7d4fc9, unlockAt: 300 },
  { name: 'Bubblegum', color: 0xe56aa7, unlockAt: 500 },
  { name: 'Midnight', color: 0x2b2f3a, unlockAt: 800 },
  { name: 'Ivory', color: 0xe8e0cc, unlockAt: 1200 },
  { name: 'Ember', color: 0xff7a26, unlockAt: 2000 },
] as const;

export const HATS = [
  { name: 'None', icon: '—', unlockAt: 0 },
  { name: 'Party Hat', icon: '🎉', unlockAt: 75 },
  { name: 'Sunglasses', icon: '🕶️', unlockAt: 200 },
  { name: 'Pirate Hat', icon: '🏴‍☠️', unlockAt: 400 },
  { name: 'Halo', icon: '😇', unlockAt: 700 },
  { name: 'Crown', icon: '👑', unlockAt: 1500 },
] as const;

// Proximity taunts [1-4]. Squeak pitch rises with index.
export const TAUNTS = [
  'Nice try!',
  'Too slow, sideways!',
  'King of the beach!',
  'Come get some!',
] as const;

/**
 * 10 everyday thoughts a beach crab naturally has.
 */
export const CRAB_COMMON_THOUGHTS = [
  'is that seaweed or a rock?',
  'molting season already...',
  'walking sideways just makes sense',
  'gotta find a bigger shell',
  'hope no seagulls spot me',
  'sand in my joints again',
  'tide feels warm today',
  "wonder what's under that log",
  'could really eat some plankton',
  "do fish know they're wet?",
] as const;

/**
 * Bank of blunt, spicy, unpopular opinions on current trends & world affairs (triggered 1 in 5 times).
 */
export const CRAB_UNPOPULAR_OPINIONS = [
  'AI should replace middle managers first',
  'tipping 25% for a bottle of water is theft',
  'return-to-office is just executive ego',
  '90% of podcasts should be illegal',
  'crypto is just astrology for finance bros',
  'influencers contribute zero value to earth',
  "dogs don't belong in grocery stores",
  'streaming is just cable with worse UX',
  'hustle culture is a glorified pyramid scheme',
  'half of LinkedIn is pure corporate fanfiction',
  'short-form video permanently fried human brains',
  'giant electric SUVs are not saving the planet',
  'most college degrees are overpriced receipts',
  'dating apps profit off keeping you single',
  'luxury brands mostly scam insecure people',
  'billionaires should not own the news',
  'modern movies are just lazy nostalgia slop',
  'smart home gadgets are voluntary spyware',
  'most AI startups are just wrapper scams',
  'nobody is actually reading your newsletter',
  'online outrage mobs never fix anything',
  'car seat subscriptions deserve jail time',
  'society peaked right before smartphones',
  'half the internet is bots arguing with bots',
  'everyone screams burnout while barely working',
  'open offices were invented by sociopaths',
  'people only pick political sides for clout',
  'self-checkout made us unpaid cashiers',
] as const;

export const CRAB_PANIC_LINES = [
  'RUN!!',
  'AAGGHH!!',
  'GUNSHOT!!',
  'SCATTER!!',
  'WHO SHOT?!',
  'MY SHELL!!',
  'GET DOWN!',
  'NOT TODAY!',
  'PANIC!!',
  'OH CRAB!!',
] as const;

/**
 * Picks a crab line: 4 in 5 chance of a common crab thought, 1 in 5 chance of an unpopular opinion.
 */
export function pickCrabLine(): string {
  if (Math.random() < 0.2) {
    return CRAB_UNPOPULAR_OPINIONS[Math.floor(Math.random() * CRAB_UNPOPULAR_OPINIONS.length)];
  }
  return CRAB_COMMON_THOUGHTS[Math.floor(Math.random() * CRAB_COMMON_THOUGHTS.length)];
}

/**
 * Coconut blast damage at a distance. Inner lethal zone (<=2.5u) is a
 * flat 120 and ignores dodge-roll; outside it falls quadratically from
 * 92 at the lethal edge to 14 at the 7.5u rim, halved while rolling.
 * Returns 0 beyond the blast radius.
 */
export function coconutDamage(dist: number, rolling: boolean): number {
  if (dist > GAME_CONSTANTS.COCONUT_RADIUS) return 0;
  if (dist <= GAME_CONSTANTS.COCONUT_LETHAL_RADIUS) {
    return GAME_CONSTANTS.COCONUT_LETHAL_DAMAGE;
  }
  const t =
    (GAME_CONSTANTS.COCONUT_RADIUS - dist) /
    (GAME_CONSTANTS.COCONUT_RADIUS - GAME_CONSTANTS.COCONUT_LETHAL_RADIUS);
  const dmg = Math.round(
    GAME_CONSTANTS.COCONUT_MIN_DAMAGE +
      (GAME_CONSTANTS.COCONUT_MAX_DAMAGE - GAME_CONSTANTS.COCONUT_MIN_DAMAGE) * t * t
  );
  return rolling ? Math.round(dmg / 2) : dmg;
}

/**
 * Concussion intensity 0..1 for a survivor at a distance from a coconut
 * blast: 1 at the center, easing to 0 at CONCUSSION_RADIUS. Slightly
 * convex so mid-range blasts still feel strong.
 */
export function concussionIntensity(dist: number): number {
  if (dist >= GAME_CONSTANTS.CONCUSSION_RADIUS) return 0;
  const t = 1 - Math.max(0, dist) / GAME_CONSTANTS.CONCUSSION_RADIUS;
  return Math.round(Math.pow(t, 0.75) * 100) / 100;
}

/**
 * Concussion envelope over time: fast onset, then a smooth decay to 0
 * across CONCUSSION_MS ("cools down"). elapsedMs since the blast.
 */
export function concussionEnvelope(elapsedMs: number): number {
  if (elapsedMs < 0 || elapsedMs >= GAME_CONSTANTS.CONCUSSION_MS) return 0;
  const t = elapsedMs / GAME_CONSTANTS.CONCUSSION_MS;
  const onset = Math.min(1, elapsedMs / 120);
  return onset * Math.pow(1 - t, 1.35);
}

/**
 * Shared throwable physics: the exact origin/velocity the server gives a
 * thrown smoke/coconut bomb, and the exact integration the server ticks
 * (semi-implicit Euler at TICK_RATE, gravity x0.82, landing when the
 * projectile reaches terrain + 0.28). The client's coconut trajectory
 * preview simulates with this, so the dotted arc and landing ring match
 * where the server actually puts the bomb (direct crab impact aside).
 */
export interface ThrowTrajectory {
  points: Array<{ x: number; y: number; z: number }>;
  landing: { x: number; y: number; z: number };
  flightMs: number;
}

export function throwOriginVelocity(
  px: number, py: number, pz: number, scale: number,
  rawDx: number, rawDy: number, rawDz: number
): { x: number; y: number; z: number; vx: number; vy: number; vz: number } | null {
  const len = Math.hypot(rawDx, rawDy, rawDz);
  if (len < 0.001) return null;
  const dx = rawDx / len;
  const dy = rawDy / len;
  const dz = rawDz / len;
  return {
    x: px + dx * 0.8,
    y: py + 1.1 * scale,
    z: pz + dz * 0.8,
    vx: dx * GAME_CONSTANTS.THROW_SPEED,
    vy: dy * GAME_CONSTANTS.THROW_SPEED + GAME_CONSTANTS.THROW_UP_BOOST,
    vz: dz * GAME_CONSTANTS.THROW_SPEED,
  };
}

export function simulateThrowTrajectory(
  px: number, py: number, pz: number, scale: number,
  rawDx: number, rawDy: number, rawDz: number,
  terrainHeight: (x: number, z: number) => number
): ThrowTrajectory | null {
  const start = throwOriginVelocity(px, py, pz, scale, rawDx, rawDy, rawDz);
  if (!start) return null;
  let { x, y, z, vx, vy, vz } = start;
  const dt = 1 / GAME_CONSTANTS.TICK_RATE;
  const points = [{ x, y, z }];
  // 12s cap: a skyward throw still lands long before this.
  for (let step = 1; step <= GAME_CONSTANTS.TICK_RATE * 12; step++) {
    vy -= GAME_CONSTANTS.GRAVITY * 0.82 * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    const groundY = terrainHeight(x, z);
    if (y <= groundY + 0.28) {
      y = groundY + 0.28;
      points.push({ x, y, z });
      return { points, landing: { x, y, z }, flightMs: step * dt * 1000 };
    }
    points.push({ x, y, z });
  }
  return { points, landing: { x, y, z }, flightMs: 12000 };
}


/** Clamp a coconut target to the allowed range ring around the crab. */
export function clampCoconutTarget(
  px: number, pz: number, tx: number, tz: number
): { x: number; z: number } {
  let dx = tx - px;
  let dz = tz - pz;
  let dist = Math.hypot(dx, dz);
  if (dist < 0.001) { dx = 0; dz = -1; dist = 1; }
  const clamped = Math.max(
    GAME_CONSTANTS.COCONUT_TARGET_MIN_RANGE,
    Math.min(GAME_CONSTANTS.COCONUT_TARGET_MAX_RANGE, dist)
  );
  return { x: px + (dx / dist) * clamped, z: pz + (dz / dist) * clamped };
}

export interface TargetedThrow {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  targetX: number; targetZ: number;
  flightMs: number;
  points: Array<{ x: number; y: number; z: number }>;
  landing: { x: number; y: number; z: number };
}

/**
 * Ballistic solver for the mouse-aimed coconut: launch velocity that
 * lands on the ground target, solved against the server's exact
 * semi-implicit Euler integration (vy is decremented BEFORE the move),
 * so the preview ring is where the server puts the bomb. Flight time
 * grows with distance, giving a readable lobbed arc. Client preview and
 * server release both call this — one simulation, no drift.
 */
export function solveTargetedThrow(
  px: number, py: number, pz: number, scale: number,
  rawTx: number, rawTz: number,
  terrainHeight: (x: number, z: number) => number
): TargetedThrow | null {
  if (!Number.isFinite(rawTx) || !Number.isFinite(rawTz)) return null;
  const target = clampCoconutTarget(px, pz, rawTx, rawTz);
  const dx = target.x - px;
  const dz = target.z - pz;
  const dist = Math.hypot(dx, dz);
  const ux = dx / dist;
  const uz = dz / dist;
  const ox = px + ux * 0.8;
  const oy = py + 1.1 * scale;
  const oz = pz + uz * 0.8;
  const ty = terrainHeight(target.x, target.z) + 0.28;
  const dt = 1 / GAME_CONSTANTS.TICK_RATE;
  const g = GAME_CONSTANTS.GRAVITY * 0.82;
  const flightSec = Math.max(0.7, Math.min(1.8, 0.55 + dist * 0.037));
  const steps = Math.max(4, Math.round(flightSec / dt));
  const vx = (target.x - ox) / (steps * dt);
  const vz = (target.z - oz) / (steps * dt);
  // y_steps = oy + vy*dt*steps - g*dt^2*steps*(steps+1)/2  =>  solve vy
  const vy = (ty - oy + (g * dt * dt * steps * (steps + 1)) / 2) / (steps * dt);
  let x = ox, y = oy, z = oz, cvy = vy;
  const points = [{ x, y, z }];
  let landing = { x: target.x, y: ty, z: target.z };
  let landedStep = steps;
  for (let step = 1; step <= steps; step++) {
    cvy -= g * dt;
    x += vx * dt;
    y += cvy * dt;
    z += vz * dt;
    const groundY = terrainHeight(x, z);
    if (step < steps && y <= groundY + 0.28) {
      // Terrain rises into the arc: bomb lands early, honestly previewed.
      y = groundY + 0.28;
      points.push({ x, y, z });
      landing = { x, y, z };
      landedStep = step;
      break;
    }
    if (step === steps) y = ty;
    points.push({ x, y, z });
  }
  return {
    x: ox, y: oy, z: oz, vx, vy, vz,
    targetX: target.x, targetZ: target.z,
    flightMs: landedStep * dt * 1000,
    points, landing,
  };
}

/**
 * Landed fuse for a cooked coconut: whatever cook time is left when it
 * lands, clamped so a quick tap keeps the old 1.6s fuse and a bomb held
 * nearly the full 3s still reaches the landing spot, then pops fast.
 */
export function coconutLandedFuseMs(cookStartedAt: number, landedAt: number): number {
  const remaining = GAME_CONSTANTS.COCONUT_COOK_MS - (landedAt - cookStartedAt);
  return Math.max(
    GAME_CONSTANTS.COCONUT_MIN_LANDED_FUSE_MS,
    Math.min(GAME_CONSTANTS.COCONUT_FUSE_MS, remaining)
  );
}
