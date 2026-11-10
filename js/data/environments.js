// Visual themes for the pond. The first one is free; others unlock via upgrades.
export const ENVIRONMENTS = [
  { id: 'lagoon', name: 'Sunny Lagoon', upgrade: null,
    field: '#5cc85a', field2: '#4fb84f', border: '#3f9a44', water: '#3cc3f0', water2: '#1f9fd8', lane: '#9be7ff', sand: '#f3d98c', tile: '#7ad86a', tileEdge: '#45a646', accent: '#ffd23f', plant: '#2f8f3a' },
  { id: 'reef', name: 'Coral Reef', upgrade: 'env_reef',
    field: '#f2d48a', field2: '#e8c676', border: '#d1a95a', water: '#2fd3d8', water2: '#13a7bd', lane: '#a8fbff', sand: '#fff0c2', tile: '#ffe5a8', tileEdge: '#d9b061', accent: '#ff7a8a', plant: '#ff6f91' },
  { id: 'kelp', name: 'Kelp Forest', upgrade: 'env_kelp',
    field: '#3f8f6a', field2: '#367f5d', border: '#2a6a4b', water: '#2ba58c', water2: '#167a68', lane: '#8ff0d6', sand: '#c9c58a', tile: '#5aa982', tileEdge: '#2f7556', accent: '#c7f05a', plant: '#7ccf3c' },
  { id: 'arctic', name: 'Arctic Waters', upgrade: 'env_arctic',
    field: '#e6f4fb', field2: '#d6ecf7', border: '#a9cfe3', water: '#5ab0e8', water2: '#2f86c9', lane: '#d8f3ff', sand: '#ffffff', tile: '#f3fbff', tileEdge: '#9cc6de', accent: '#6fd3ff', plant: '#b6e4f7' },
  { id: 'abyss', name: 'Deep Abyss', upgrade: 'env_abyss',
    field: '#24305e', field2: '#1e2852', border: '#141b3d', water: '#2d4fb0', water2: '#1a2f7a', lane: '#6f8cff', sand: '#3b4a85', tile: '#34437a', tileEdge: '#1a2350', accent: '#4ff0d0', plant: '#4ff0d0' },
  { id: 'volcano', name: 'Volcanic Vents', upgrade: 'env_volcano',
    field: '#4a3536', field2: '#3f2c2d', border: '#2b1d1e', water: '#4a3f8a', water2: '#2e2766', lane: '#ff9a4a', sand: '#6d4c45', tile: '#5f4546', tileEdge: '#2e2021', accent: '#ffb02e', plant: '#ff7b2e' },
];

export const ENV_MAP = Object.fromEntries(ENVIRONMENTS.map((e) => [e.id, e]));
