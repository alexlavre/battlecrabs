/**
 * Funny crab nickname generator for the join screen dice button.
 *
 * Combinatorial: title/adjective + crab-pun first name / surname, filtered to
 * the nickname rules the server enforces (max 16 chars, word chars, spaces,
 * hyphens — see sanitizeName in server/gameServer.ts), so a rolled name
 * always survives the trip to the server unchanged.
 */

export const MAX_NICKNAME_LENGTH = 16;

const TITLES = [
  'Sir', 'Lady', 'Dr', 'Capt', 'Prof', 'Baron', 'Miss', 'Gen', 'Sgt',
  'Lord', 'Dame', 'King', 'Queen', 'Duke', 'Major', 'Uncle', 'Auntie',
  'Admiral', 'Colonel', 'Prince', 'Princess', 'Count', 'Madame', 'Chef',
  'Agent', 'Doctor', 'Captain', 'Sergeant', 'General', 'Professor',
];

const ADJECTIVES = [
  'Salty', 'Sneaky', 'Tiny', 'Mighty', 'Sleepy', 'Grumpy', 'Happy',
  'Wobbly', 'Snappy', 'Crusty', 'Sandy', 'Bubbly', 'Shady', 'Swift',
  'Silent', 'Golden', 'Crimson', 'Velvet', 'Turbo', 'Cosmic', 'Royal',
  'Dizzy', 'Peppy', 'Mellow', 'Rowdy', 'Soggy', 'Spicy', 'Buttery',
];

const FIRST_NAMES = [
  'Clawdia', 'Pinch', 'Snap', 'Crusty', 'Shelly', 'Scuttle', 'Butter',
  'Coral', 'Sandy', 'Bubbles', 'Pincer', 'Krusty', 'Sebastian', 'Clara',
  'Pinchy', 'Snapper', 'Shelby', 'Crabby', 'Waddles', 'Sideways',
  'Barnacle', 'Pebble', 'Lagoon', 'Marina', 'Tide', 'Foamy', 'Gumbo',
  'Bisque', 'Clawrence', 'Pinchetta', 'Snapdragon', 'Crustina',
];

const SURNAMES = [
  'Pinchalot', 'Snapsworth', 'Shellock', 'Sideways', 'Butterclaw',
  'von Claw', 'Crustworth', 'Scuttles', 'Pincerton', 'Clawford',
  'Shellby', 'Snapper', 'Crust', 'Pinch', 'Clawson', 'Shellington',
  'Crabtree', 'Pinchley', 'Snapford', 'Clawborne', 'Shellsworth',
  'Scuttleby', 'Pincerly', 'Crustford', 'Barnacles', 'Tidepool',
  'Sandcastle', 'Clawmark', 'Pinchwell', 'Shelldon',
];

/** Hand-picked classics that always deserve a slot in the rotation. */
const CLASSICS = [
  'Sir Pinchalot', 'Clawdia', 'Captain Crust', 'Dr Pinch',
  'Lady Snapsworth', 'Sgt Sideways', 'Prof Shellock', 'Baron von Claw',
  'Miss Butterclaw', 'Gen Scuttle', 'King Crab', 'Queen Clawdia',
  'Major Pinch', 'Lord Scuttles', 'Dame Coral', 'Chef Bisque',
];

function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.floor(rng() * list.length)];
}

function isValidNickname(name: string): boolean {
  return name.length > 0 && name.length <= MAX_NICKNAME_LENGTH && /^[\w\s-]+$/.test(name);
}

/** One raw roll from the combinatorial pool (may exceed max length). */
function rollOnce(rng: () => number): string {
  const roll = rng();
  if (roll < 0.12) return pick(CLASSICS, rng);
  if (roll < 0.42) return `${pick(TITLES, rng)} ${pick(SURNAMES, rng)}`;
  if (roll < 0.62) return `${pick(TITLES, rng)} ${pick(FIRST_NAMES, rng)}`;
  if (roll < 0.82) return `${pick(FIRST_NAMES, rng)} ${pick(SURNAMES, rng)}`;
  if (roll < 0.94) return `${pick(ADJECTIVES, rng)} ${pick(FIRST_NAMES, rng)}`;
  return `The ${pick(ADJECTIVES, rng)} ${pick(FIRST_NAMES, rng)}`;
}

/**
 * Roll a funny crab name that fits the nickname rules and, when a set of
 * taken names is known (current roster/leaderboard), avoids duplicates by
 * rerolling a few times. Falls back to a classic if unlucky.
 */
export function randomCrabName(
  taken: ReadonlySet<string> = new Set(),
  rng: () => number = Math.random,
): string {
  const takenLower = new Set([...taken].map((n) => n.toLowerCase()));
  for (let attempt = 0; attempt < 24; attempt++) {
    const name = rollOnce(rng);
    if (isValidNickname(name) && !takenLower.has(name.toLowerCase())) return name;
  }
  // Extremely unlucky (or a huge taken set): a classic with a number suffix
  // still fits the 16-char limit for the short classics.
  const base = pick(CLASSICS.filter((c) => c.length <= 13), rng);
  return `${base} ${Math.floor(2 + rng() * 97)}`.slice(0, MAX_NICKNAME_LENGTH).trim();
}

/** Rough size of the valid combo space, for sanity checks/docs. */
export function crabNameComboCount(): number {
  let count = CLASSICS.length;
  const combos: Array<[readonly string[], readonly string[], string]> = [
    [TITLES, SURNAMES, ' '],
    [TITLES, FIRST_NAMES, ' '],
    [FIRST_NAMES, SURNAMES, ' '],
    [ADJECTIVES, FIRST_NAMES, ' '],
  ];
  for (const [a, b, sep] of combos) {
    for (const x of a) for (const y of b) if (isValidNickname(x + sep + y)) count++;
  }
  for (const adj of ADJECTIVES) {
    for (const first of FIRST_NAMES) if (isValidNickname(`The ${adj} ${first}`)) count++;
  }
  return count;
}
