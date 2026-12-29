export const GAME_CONSTANTS = {
  TICK_RATE: 20,
  WORLD_RADIUS: 92,
  WATER_LEVEL: 0,
  MAX_WADE_DEPTH: -0.72,

  NPC_COUNT: 135,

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
  REGEN_DELAY_MS: 8000,
  REGEN_COVER_DELAY_MS: 5500,
  REGEN_HP_PER_SEC: 4.5,
  REGEN_COVER_HP_PER_SEC: 8.5,

  // Predator seagulls (3 seconds to react when targeted!). Dives every
  // 5.5-9.5s; base 1-in-7 chance to target a real player (was 1-in-25),
  // +2.5% per extra alive player, capped at 40%.
  SEAGULL_MIN_INTERVAL_MS: 5500,
  SEAGULL_MAX_INTERVAL_MS: 9500,
  SEAGULL_PLAYER_CHANCE: 1 / 7,
  SEAGULL_PLAYER_CHANCE_PER_EXTRA_PLAYER: 0.025,
  SEAGULL_PLAYER_CHANCE_MAX: 0.4,
  SEAGULL_DIVE_MS: 3000,
  SEAGULL_ESCAPE_MS: 2400,
  SEAGULL_STRIKE_RADIUS: 2.6,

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
  // 15s of unlimited stamina, +25% speed and steadier aim ("focus": recoil
  // x0.45, shotgun spread x0.55, slightly deeper ADS zoom). The joke cost is
  // -1 HP/s during the buff (total -15), floored at 1 HP so it never kills.
  // Each pack is consumed on use and respawns after 60s. Re-smoking while
  // buffed refreshes the timer; it never stacks.
  SMOKE_CHANNEL_MS: 3000,
  SMOKE_BUFF_MS: 15000,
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

  RESPAWN_DELAY_MS: 3200,
  NPC_RESPAWN_DELAY_MS: 5500,

  PLAYER_KILL_POINTS: 5,
  NPC_KILL_POINTS: 1,

  CHAT_BUBBLE_DURATION_MS: 4200,
} as const;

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
