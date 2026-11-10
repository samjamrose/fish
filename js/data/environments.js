// Visual themes for the pond. The first one is free; others unlock via upgrades.
// ground: [base, base2, mottle1, mottle2, detail] · texture: grass | sand | rock
export const ENVIRONMENTS = [
  { id: 'lagoon', name: 'Meadow Lagoon', upgrade: null, texture: 'grass',
    ground: ['#4f7a35', '#5d8a3c', 'rgb(70,108,44)', 'rgb(104,140,62)', 'rgb(132,160,80)'],
    stone: ['#8c8a80', '#a29d90'], shallow: '#3f9fa8', deep: '#14566e', reed: '#5f7f35', field: '#567f38', water: '#2d7f94' },
  { id: 'reef', name: 'Coral Reef', upgrade: 'env_reef', texture: 'sand',
    ground: ['#d8c49a', '#e4d2a9', 'rgb(200,180,140)', 'rgb(232,220,188)', 'rgb(180,160,120)'],
    stone: ['#c9b9a4', '#e0d2c0'], shallow: '#3fc6c4', deep: '#0f6f8c', reed: '#7c9a4a', field: '#dcc89e', water: '#24a1b0' },
  { id: 'kelp', name: 'Kelp Forest', upgrade: 'env_kelp', texture: 'rock',
    ground: ['#3c4a3a', '#46563f', 'rgb(52,70,48)', 'rgb(78,96,64)', 'rgb(98,110,80)'],
    stone: ['#5d665a', '#727b6c'], shallow: '#3c8f7c', deep: '#123f3c', reed: '#6f8f2f', field: '#435240', water: '#226357' },
  { id: 'arctic', name: 'Arctic Waters', upgrade: 'env_arctic', texture: 'sand',
    ground: ['#dfe9ef', '#eef4f7', 'rgb(200,216,226)', 'rgb(248,252,255)', 'rgb(170,190,205)'],
    stone: ['#9fb0bc', '#c3d0d9'], shallow: '#5fb0d6', deep: '#163f6a', reed: '#8aa0a8', field: '#e5eef3', water: '#3b84b5' },
  { id: 'abyss', name: 'Deep Abyss', upgrade: 'env_abyss', texture: 'rock',
    ground: ['#1d2433', '#252e40', 'rgb(30,38,56)', 'rgb(46,56,78)', 'rgb(70,90,120)'],
    stone: ['#3a4458', '#4c5870'], shallow: '#2a5c9a', deep: '#071a3a', reed: '#3e8f8a', field: '#212a3b', water: '#163a70' },
  { id: 'volcano', name: 'Volcanic Vents', upgrade: 'env_volcano', texture: 'rock',
    ground: ['#2e2624', '#3a302c', 'rgb(40,32,30)', 'rgb(70,52,44)', 'rgb(150,70,30)'],
    stone: ['#3f3735', '#57504c'], shallow: '#3f6f80', deep: '#10222c', reed: '#7a5a2a', field: '#342b28', water: '#24495a' },
];

export const ENV_MAP = Object.fromEntries(ENVIRONMENTS.map((e) => [e.id, e]));
