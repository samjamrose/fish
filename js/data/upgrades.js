// Upgrade definitions. Coin costs follow the fish price curve so every upgrade stays
// relevant: cost(lvl) = mult * basePrice(start + lvl * step).
// `req` = highest fish level needed before the upgrade is offered.
// Effects are applied in systems/economy.js -> computeMods().
import { basePrice } from './fish.js';

export const CATEGORIES = [
  { id: 'income', name: 'Income', icon: 'coin' },
  { id: 'rod', name: 'Rod', icon: 'rod' },
  { id: 'bait', name: 'Bait', icon: 'bait' },
  { id: 'merge', name: 'Merge', icon: 'merge' },
  { id: 'aquarium', name: 'Aquarium', icon: 'tank' },
  { id: 'special', name: 'Boosts', icon: 'bolt' },
];

const pct = (v) => `${Math.round(v * 100)}%`;

const U = [
  // ---------- A. FISH INCOME ----------
  { id: 'nutrients', cat: 'income', name: 'Pond Nutrients', max: 25, start: 2, step: 1.8, mult: 2,
    desc: (l) => `All fish earn +${l * 10}% coins`, next: '+10% income' },
  { id: 'school', cat: 'income', name: 'Schooling Instinct', max: 10, start: 4, step: 4,
    desc: (l) => `+${l * 2}% income per fish swimming`, next: '+2% per swimming fish' },
  { id: 'tier1', cat: 'income', name: 'Fry Formula', max: 10, start: 3, step: 1,
    desc: (l) => `Lv 1-12 fish earn +${l * 15}%`, next: '+15% for Lv 1-12 fish' },
  { id: 'tier2', cat: 'income', name: 'Reef Feast', max: 10, start: 13, step: 1.3, req: 11,
    desc: (l) => `Lv 13-25 fish earn +${l * 15}%`, next: '+15% for Lv 13-25 fish' },
  { id: 'tier3', cat: 'income', name: 'Deep Current', max: 10, start: 26, step: 1.4, req: 24,
    desc: (l) => `Lv 26-39 fish earn +${l * 15}%`, next: '+15% for Lv 26-39 fish' },
  { id: 'tier4', cat: 'income', name: 'Ancient Blessing', max: 10, start: 40, step: 1.5, req: 38,
    desc: (l) => `Lv 40-55 fish earn +${l * 15}%`, next: '+15% for Lv 40-55 fish' },
  { id: 'golden', cat: 'income', name: 'Golden Scales', max: 6, start: 6, step: 7, mult: 4, req: 5,
    desc: (l) => `Income x${Math.pow(1.25, l).toFixed(2)}`, next: 'x1.25 total income' },
  { id: 'tap', cat: 'income', name: 'Feeding Time', max: 15, start: 2, step: 3,
    desc: (l) => `Tapping swimming fish pays ${(1 + l * 0.5).toFixed(1)}s of income`, next: '+0.5s income per tap' },

  // ---------- B. FISHING ROD ----------
  { id: 'rod_cast', cat: 'rod', name: 'Quick Cast', max: 8, start: 3, step: 3,
    desc: (l) => `Casting ${l * 12}% faster`, next: '12% faster casting' },
  { id: 'rod_reel', cat: 'rod', name: 'Smooth Reel', max: 10, start: 3, step: 3,
    desc: (l) => `Reeling ${l * 15}% faster`, next: '+15% reel speed' },
  { id: 'rod_strength', cat: 'rod', name: 'Rod Strength', max: 10, start: 4, step: 3.5,
    desc: (l) => `Line tension -${l * 7}%`, next: '-7% line tension (fewer snaps)' },
  { id: 'rod_hook', cat: 'rod', name: 'Sharp Hooks', max: 8, start: 3, step: 2,
    desc: (l) => `Hook window +${(l * 0.2).toFixed(1)}s, fish slip less`, next: '+0.2s to hook a bite' },
  { id: 'rod_line', cat: 'rod', name: 'Braided Line', max: 10, start: 5, step: 3.5, req: 3,
    desc: (l) => `+${(l * 0.3).toFixed(1)}% chance of a near-top catch`, next: '+0.3% near-top catch chance' },
  { id: 'rod_auto', cat: 'rod', name: 'Auto-Hook Reel', max: 1, start: 8, step: 0, req: 6,
    desc: (l) => (l ? 'Bites are hooked automatically' : 'Never miss a bite again'), next: 'Hook bites automatically' },
  { id: 'rod_double', cat: 'rod', name: 'Double Hook', max: 10, start: 7, step: 3.5, req: 5,
    desc: (l) => `${l * 2}% chance to catch 2 fish`, next: '+2% double-catch chance' },
  { id: 'rod_quality', cat: 'rod', name: 'Master Angler', max: 4, start: 8, step: 10, req: 5,
    desc: (l) => `Typical catches are ${(l * 0.25).toFixed(2).replace(/0$/, '')} levels closer to your level`, next: 'Catch fish closer to your level' },

  // ---------- C. BAIT ----------
  { id: 'bait_scent', cat: 'bait', name: 'Fragrant Bait', max: 10, start: 2, step: 3,
    desc: (l) => `Fish bite ${l * 7}% sooner`, next: '7% faster bites' },
  { id: 'bait_attract', cat: 'bait', name: 'Shiny Lures', max: 10, start: 6, step: 3.5, req: 4,
    desc: (l) => `+${(l * 0.3).toFixed(1)}% chance of a near-top catch`, next: '+0.3% near-top catch chance' },
  { id: 'bait_shrimp', cat: 'bait', name: 'Shrimp Bait', max: 1, start: 5, step: 0, req: 3,
    desc: () => 'Unlocks Shrimp: bites 40% faster', next: 'Unlock Shrimp bait' },
  { id: 'bait_squid', cat: 'bait', name: 'Squid Bait', max: 1, start: 12, step: 0, req: 9,
    desc: () => 'Unlocks Squid: 2x rare fish, bigger catches', next: 'Unlock Squid bait' },
  { id: 'bait_golden', cat: 'bait', name: 'Golden Lure', max: 1, start: 22, step: 0, req: 18,
    desc: () => 'Unlocks Golden Lure: 3x chance of a top-level catch', next: 'Unlock Golden Lure' },
  { id: 'bait_treasure', cat: 'bait', name: 'Treasure Magnet', max: 8, start: 4, step: 3, req: 2,
    desc: (l) => `+${l * 3}% treasure chance`, next: '+3% treasure chance' },
  { id: 'bait_frenzy', cat: 'bait', name: 'Chum Bucket', max: 8, start: 6, step: 3, req: 4,
    desc: (l) => `${l * 6}% chance of an instant bite`, next: '+6% instant-bite chance' },
  { id: 'bait_legend', cat: 'bait', name: 'Moonlight Bait', max: 8, start: 14, step: 3, req: 10,
    desc: (l) => `+${(l * 0.1).toFixed(1)}% chance to catch a fish at your level`, next: '+0.1% top-level catch chance' },

  // ---------- D. MERGING ----------
  { id: 'merge_bonus', cat: 'merge', name: 'Merge Bonus', max: 15, start: 2, step: 3,
    desc: (l) => `Merges pay ${2 + l * 2}s of the new fish's income`, next: '+2s merge coin reward' },
  { id: 'merge_xp', cat: 'merge', name: 'Wisdom of the Deep', max: 10, start: 3, step: 3.5,
    desc: (l) => `Level-up coin rewards +${l * 25}%`, next: '+25% level-up rewards' },
  { id: 'merge_lucky', cat: 'merge', name: 'Lucky Merge', max: 10, start: 8, step: 3.5, req: 6,
    desc: (l) => `${(l * 0.5).toFixed(1)}% chance a merge skips a level`, next: '+0.5% level-skip chance' },
  { id: 'merge_discount', cat: 'merge', name: 'Bulk Discount', max: 10, start: 3, step: 4,
    desc: (l) => `Fish cost ${l * 4}% less`, next: '-4% fish prices' },
  { id: 'merge_echo', cat: 'merge', name: 'Merge Echo', max: 10, start: 5, step: 3.5, req: 4,
    desc: (l) => `${(l * 1.5).toFixed(1)}% chance a merge spawns a free fish`, next: '+1.5% free-fish chance' },
  { id: 'merge_pearl', cat: 'merge', name: 'Pearl Diver', max: 10, start: 6, step: 3.5, req: 5,
    desc: (l) => `${(l * 1.5).toFixed(1)}% chance a merge finds a pearl`, next: '+1.5% pearl chance' },
  { id: 'merge_spawn', cat: 'merge', name: 'Spawning Grounds', max: 10, start: 3, step: 3,
    desc: (l) => `Free fish every ${spawnInterval(l)}s`, next: '-3s free-fish timer' },
  { id: 'merge_hatch', cat: 'merge', name: 'Hatchery Quality', max: 3, start: 10, step: 6, req: 8,
    desc: (l) => `Free fish are ${l} level${l === 1 ? '' : 's'} higher`, next: '+1 free-fish level' },

  // ---------- E. AQUARIUM & TRACK ----------
  { id: 'aq_slots', cat: 'aquarium', name: 'Bigger Aquarium', max: 8, start: 3, step: 5,
    desc: (l) => `${12 + l} fish slots`, next: '+1 fish slot' },
  { id: 'aq_capacity', cat: 'aquarium', name: 'Wider Channel', max: 10, start: 2, step: 4,
    desc: (l) => `${6 + l} fish can swim at once`, next: '+1 swimming fish' },
  { id: 'aq_speed', cat: 'aquarium', name: 'Swift Currents', max: 10, start: 4, step: 4, req: 2,
    desc: (l) => `Fish swim ${l * 8}% faster (more income)`, next: '+8% swim speed & income' },
  { id: 'aq_coral', cat: 'aquarium', name: 'Coral Gardens', max: 5, start: 5, step: 6, req: 3,
    desc: (l) => `Decor: +${l * 5}% income`, next: 'Grow coral (+5% income)' },
  { id: 'aq_castle', cat: 'aquarium', name: 'Sunken Castle', max: 5, start: 10, step: 6, req: 8,
    desc: (l) => `Decor: +${l * 5}% income`, next: 'Build castle (+5% income)' },
  { id: 'aq_lights', cat: 'aquarium', name: 'Lantern Lights', max: 5, start: 16, step: 6, req: 14,
    desc: (l) => `Decor: +${l * 5}% income`, next: 'Hang lanterns (+5% income)' },
  { id: 'env_reef', cat: 'aquarium', name: 'Coral Reef', max: 1, start: 7, step: 0, req: 5, env: 'reef',
    desc: () => 'New environment, +10% income', next: 'Unlock Coral Reef' },
  { id: 'env_kelp', cat: 'aquarium', name: 'Kelp Forest', max: 1, start: 13, step: 0, req: 11, env: 'kelp',
    desc: () => 'New environment, +10% income', next: 'Unlock Kelp Forest' },
  { id: 'env_arctic', cat: 'aquarium', name: 'Arctic Waters', max: 1, start: 19, step: 0, req: 17, env: 'arctic',
    desc: () => 'New environment, +10% income', next: 'Unlock Arctic Waters' },
  { id: 'env_abyss', cat: 'aquarium', name: 'Deep Abyss', max: 1, start: 27, step: 0, req: 25, env: 'abyss',
    desc: () => 'New environment, +10% income', next: 'Unlock Deep Abyss' },
  { id: 'env_volcano', cat: 'aquarium', name: 'Volcanic Vents', max: 1, start: 35, step: 0, req: 33, env: 'volcano',
    desc: () => 'New environment, +10% income', next: 'Unlock Volcanic Vents' },

  // ---------- F. SPECIAL BOOSTS ----------
  { id: 'boost_double', cat: 'special', name: 'Double Income', boost: true, pearls: 10, duration: 300,
    desc: () => '2x income for 5 minutes' },
  { id: 'boost_frenzy', cat: 'special', name: 'Mega Frenzy', boost: true, pearls: 15, duration: 60,
    desc: () => '5x income for 60 seconds' },
  { id: 'boost_luck', cat: 'special', name: 'Fishing Luck', boost: true, pearls: 8, duration: 180,
    desc: () => '2x rare & legendary catches, faster bites for 3 min' },
  { id: 'boost_spawn', cat: 'special', name: 'Fish Rain', boost: true, pearls: 8, duration: 180,
    desc: () => 'Free fish arrive 4x faster for 3 min' },
  { id: 'boost_offline_cap', cat: 'special', name: 'Long Nap', max: 10, start: 4, step: 2.5,
    desc: (l) => `Offline earnings up to ${2 + l} hours`, next: '+1 hour offline earnings' },
  { id: 'boost_offline_rate', cat: 'special', name: 'Night Shift', max: 6, start: 6, step: 3, req: 3,
    desc: (l) => `Offline earnings at ${40 + l * 10}%`, next: '+10% offline rate' },
  { id: 'boost_duration', cat: 'special', name: 'Boost Battery', max: 5, start: 8, step: 4, req: 6,
    desc: (l) => `Boosts last ${l * 20}% longer`, next: '+20% boost duration' },
];

export function spawnInterval(level) {
  return 45 - level * 3;
}

export const UPGRADES = U.map((u) => ({ mult: 1, req: 1, step: 1, ...u }));
export const UPGRADE_MAP = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

export function upgradeCost(def, level) {
  if (def.boost) return def.pearls;
  return Math.ceil(def.mult * 3 * basePrice(def.start + level * def.step));
}

export { pct };
