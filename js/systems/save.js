// Local save system (localStorage) with a backup slot and validation.
import { normalizeState } from './state.js';

export const SAVE_KEY = 'fishmerge.save.v1';
const BACKUP_KEY = 'fishmerge.save.v1.bak';

function safeStorage(storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!s) return null;
    const k = '__fm_test__';
    s.setItem(k, '1'); s.removeItem(k);
    return s;
  } catch { return null; }
}

export class SaveSystem {
  constructor(storage) {
    this.storage = safeStorage(storage);
    this.memory = null; // fallback when storage is blocked (private mode etc.)
  }

  save(state, now = Date.now()) {
    state.lastSave = now;
    const json = JSON.stringify(state);
    this.memory = json;
    if (!this.storage) return false;
    try {
      const prev = this.storage.getItem(SAVE_KEY);
      if (prev) this.storage.setItem(BACKUP_KEY, prev);
      this.storage.setItem(SAVE_KEY, json);
      return true;
    } catch { return false; }
  }

  load(now = Date.now()) {
    const tryParse = (txt) => { try { const o = JSON.parse(txt); return o && typeof o === 'object' ? o : null; } catch { return null; } };
    let raw = null;
    if (this.storage) {
      try {
        raw = tryParse(this.storage.getItem(SAVE_KEY)) || tryParse(this.storage.getItem(BACKUP_KEY));
      } catch { raw = null; }
    }
    if (!raw && this.memory) raw = tryParse(this.memory);
    return raw ? normalizeState(raw, now) : null;
  }

  clear() {
    this.memory = null;
    if (!this.storage) return;
    try { this.storage.removeItem(SAVE_KEY); this.storage.removeItem(BACKUP_KEY); } catch { /* ignore */ }
  }
}
