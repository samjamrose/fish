// Fish species data. Each species is one merge level: two fish of level N merge into level N+1.
export const RARITIES = {
  common:    { name: 'Common',    color: '#8fd16a', weight: 1.0 },
  uncommon:  { name: 'Uncommon',  color: '#4fc3f7', weight: 0.75 },
  rare:      { name: 'Rare',      color: '#7c6cff', weight: 0.5 },
  epic:      { name: 'Epic',      color: '#e05cf0', weight: 0.33 },
  legendary: { name: 'Legendary', color: '#ffb300', weight: 0.22 },
  ancient:   { name: 'Prehistoric', color: '#c9874a', weight: 0.15 },
  mythic:    { name: 'Mythic',    color: '#ff4f70', weight: 0.1 },
};

// [id, name, rarity, blurb]
const RAW = [
  ['minnow', 'Minnow', 'common', 'Tiny, silver and always in a hurry.'],
  ['guppy', 'Guppy', 'common', 'Shows off a fan-shaped rainbow tail.'],
  ['goldfish', 'Goldfish', 'common', 'The classic orange pond buddy.'],
  ['bluegill', 'Bluegill', 'common', 'A sunny little panfish with a blue ear flap.'],
  ['clownfish', 'Clownfish', 'common', 'Orange with bold white stripes.'],
  ['neon_tetra', 'Neon Tetra', 'common', 'Glows with an electric blue stripe.'],
  ['betta', 'Betta', 'common', 'Flowing, dramatic fins of royal color.'],
  ['angelfish', 'Angelfish', 'common', 'Tall, striped and elegant.'],
  ['koi', 'Koi', 'uncommon', 'Patterned pond royalty with whiskers.'],
  ['pufferfish', 'Pufferfish', 'uncommon', 'Round, spiky and a little grumpy.'],
  ['rainbow_trout', 'Rainbow Trout', 'uncommon', 'Speckled with a pink rainbow band.'],
  ['catfish', 'Catfish', 'uncommon', 'Long whiskers and a big friendly mouth.'],
  ['bass', 'Largemouth Bass', 'uncommon', 'Green, bold and always hungry.'],
  ['salmon', 'Salmon', 'uncommon', 'Swims upstream with a hooked jaw.'],
  ['lionfish', 'Lionfish', 'uncommon', 'A striped mane of venomous spines.'],
  ['discus', 'Discus', 'uncommon', 'A round, swirling living disc.'],
  ['piranha', 'Piranha', 'rare', 'Red belly, sharp grin.'],
  ['arowana', 'Arowana', 'rare', 'Big shining scales and an upturned jaw.'],
  ['seahorse', 'Seahorse', 'rare', 'Swims upright with a curly tail.'],
  ['jellyfish', 'Jellyfish', 'rare', 'A glowing bell trailing tentacles.'],
  ['electric_eel', 'Electric Eel', 'rare', 'Crackles with 600 volts of charm.'],
  ['moray_eel', 'Moray Eel', 'rare', 'Spotted, toothy and sneaky.'],
  ['mahi_mahi', 'Mahi-Mahi', 'rare', 'Blunt head and dazzling gold-green sides.'],
  ['barracuda', 'Barracuda', 'rare', 'A silver torpedo with fangs.'],
  ['stingray', 'Stingray', 'rare', 'Glides like a living kite.'],
  ['octopus', 'Octopus', 'rare', 'Eight arms and a big brain.'],
  ['swordfish', 'Swordfish', 'epic', 'Leads with a long flat sword.'],
  ['sailfish', 'Sailfish', 'epic', 'The fastest fish, with a huge blue sail.'],
  ['manta_ray', 'Manta Ray', 'epic', 'A gentle giant with wing-like fins.'],
  ['bluefin_tuna', 'Bluefin Tuna', 'epic', 'Built for speed and power.'],
  ['hammerhead', 'Hammerhead Shark', 'epic', 'A head shaped like a hammer.'],
  ['great_white', 'Great White Shark', 'epic', 'The ocean\'s apex predator.'],
  ['coelacanth', 'Coelacanth', 'epic', 'A living fossil with lobed fins.'],
  ['oarfish', 'Oarfish', 'epic', 'A ribbon-long silver sea serpent with a red crest.'],
  ['whale_shark', 'Whale Shark', 'legendary', 'The biggest living fish, dappled with starlike spots.'],
  ['giant_squid', 'Giant Squid', 'legendary', 'A deep-sea titan with eyes the size of plates.'],
  ['dragonfish', 'Dragonfish', 'legendary', 'A fanged shadow strung with glowing lights.'],
  ['anglerfish', 'Deep-Sea Anglerfish', 'legendary', 'Lures prey toward its jaws with a glowing bulb.'],
  ['ghost_shark', 'Ghost Shark', 'legendary', 'A pale, translucent chimaera of the abyss.'],
  ['dunkleosteus', 'Dunkleosteus', 'ancient', 'A Devonian monster with armored, shearing jaw plates.'],
  ['helicoprion', 'Helicoprion', 'ancient', 'An ancient shark with a spiral buzz-saw of teeth.'],
  ['xiphactinus', 'Xiphactinus', 'ancient', 'A bulldog-faced Cretaceous fish that swallowed prey whole.'],
  ['leedsichthys', 'Leedsichthys', 'ancient', 'The largest bony fish that ever lived.'],
  ['ichthyosaurus', 'Ichthyosaurus', 'ancient', 'A dolphin-shaped sea reptile with enormous eyes.'],
  ['plesiosaurus', 'Plesiosaurus', 'ancient', 'Long neck, four flippers and a Jurassic mystery.'],
  ['mosasaurus', 'Mosasaurus', 'ancient', 'The lizard king of the Cretaceous seas.'],
  ['megalodon', 'Megalodon', 'ancient', 'The colossal prehistoric shark with teeth like daggers.'],
  ['kraken', 'Kraken', 'mythic', 'The many-armed terror of sailors\' tales.'],
  ['sea_serpent', 'Mythical Sea Serpent', 'mythic', 'A coiling serpent from the edges of old maps.'],
  ['hydra', 'Sea Hydra', 'mythic', 'Three heads, one endless appetite.'],
  ['phoenix_fish', 'Phoenix Fish', 'mythic', 'Its fins burn with living flame that water cannot quench.'],
  ['cosmic_manta', 'Cosmic Manta', 'mythic', 'Its wings hold a starry night sky.'],
  ['sea_dragon', 'Dragon King', 'mythic', 'The ancient dragon who rules the tides.'],
  ['leviathan', 'Leviathan', 'mythic', 'An armored colossus older than the oceans.'],
  ['golden_koi', 'Legendary Golden Koi', 'mythic', 'Grants endless fortune to whoever finds it.'],
];

export const FISH = RAW.map(([id, name, rarity, blurb], i) => ({
  id, name, rarity, blurb, level: i + 1,
}));

export const MAX_LEVEL = FISH.length;

export function fishByLevel(level) {
  return FISH[Math.max(1, Math.min(MAX_LEVEL, level)) - 1];
}

// Base coins per second while swimming.
export function baseIncome(level) {
  return 1.5 * Math.pow(2.0, level - 1);
}

// Base purchase price before discounts / escalation.
export function basePrice(level) {
  return 30 * Math.pow(2.8, level - 1) * Math.pow(1.1, Math.max(0, level - 18));
}

// Relative fishing catch weight for a species (rarer fish bite less often).
export function catchWeight(level) {
  return RARITIES[fishByLevel(level).rarity].weight;
}
