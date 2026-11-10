// Board operations: placing, moving, swapping and merging fish.
import { MAX_LEVEL } from '../data/fish.js';

export function firstEmptySlot(state, slots) {
  for (let i = 0; i < slots; i++) if (!state.board[i]) return i;
  return -1;
}

export function emptySlotCount(state, slots) {
  let n = 0;
  for (let i = 0; i < slots; i++) if (!state.board[i]) n++;
  return n;
}

export function newFish(state, level) {
  return { id: state.nextId++, level };
}

// Place a fish at the first empty slot. Returns slot index or -1.
export function placeFish(state, level, slots) {
  const i = firstEmptySlot(state, slots);
  if (i < 0) return -1;
  state.board[i] = newFish(state, level);
  return i;
}

export function canMerge(a, b) {
  return !!a && !!b && a.level === b.level && a.level < MAX_LEVEL;
}

/**
 * Drag result: drop the fish from slot `from` onto slot `to`.
 * Returns { type: 'none' | 'move' | 'swap' | 'merge', level?, skipped? }.
 */
export function dropFish(state, from, to, slots, mods, rng = Math.random) {
  if (from === to || from < 0 || to < 0 || from >= slots || to >= slots) return { type: 'none' };
  const a = state.board[from];
  const b = state.board[to];
  if (!a) return { type: 'none' };
  if (!b) {
    state.board[to] = a;
    state.board[from] = null;
    return { type: 'move' };
  }
  if (canMerge(a, b)) {
    let level = a.level + 1;
    let skipped = false;
    if (level < MAX_LEVEL && rng() < (mods ? mods.skipChance : 0)) { level++; skipped = true; }
    state.board[from] = null;
    state.board[to] = newFish(state, level);
    // the merged fish keeps swimming if either parent was swimming
    if (a.swim || b.swim) state.board[to].swim = true;
    return { type: 'merge', level, skipped, from, to, swim: !!(a.swim || b.swim) };
  }
  state.board[to] = a;
  state.board[from] = b;
  return { type: 'swap' };
}
