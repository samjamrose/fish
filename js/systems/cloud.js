// Account-backed save: keeps a private copy of each player's progress on Claude's
// servers (the artifact's `db` capability, under data/users/<their id>/game).
// The device copy in localStorage stays the fast path; whichever copy is newer wins.
// Outside a Claude artifact viewer this does nothing and the game is device-only.

const CLOUD_VERSION = 1;

// Fields that change on their own every frame; they alone don't trigger an upload.
const VOLATILE = new Set(['coins', 'lastSave', 'lastTick', 'spawnTimer', 'xp']);

export function progressSignature(state) {
  const parts = [];
  for (const k of Object.keys(state).sort()) if (!VOLATILE.has(k)) parts.push(k, JSON.stringify(state[k]));
  return parts.join('|');
}

/** Pick the newer save of two raw states (null-safe). */
export function newerState(local, cloud) {
  if (!cloud) return 'local';
  if (!local) return 'cloud';
  return (cloud.lastSave || 0) > (local.lastSave || 0) ? 'cloud' : 'local';
}

function timeout(promise, ms) {
  return Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej({ code: 'timeout' }), ms))]);
}

export class CloudSave {
  constructor(game, { onRestore = () => {}, onStatus = () => {} } = {}) {
    this.game = game;
    this.onRestore = onRestore;
    this.onStatus = onStatus;
    this.ref = null;
    this.ready = false; // true once the server copy has been read for real
    this.writing = false;
    this.queued = false;
    this.lastSig = '';
    this.lastPush = 0;
    this.status = 'device'; // device | connecting | on | error
  }

  setStatus(s) { this.status = s; this.onStatus(s); }

  async start() {
    const claude = typeof window !== 'undefined' ? window.claude : null;
    if (!claude || typeof claude.use !== 'function') return;
    this.setStatus('connecting');
    let db, user;
    try { [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); } catch { db = null; }
    if (!db || !user) { this.setStatus('device'); return; }
    let id = null;
    try { id = await user.id(); } catch { id = null; }
    if (!id) { this.setStatus('device'); return; }
    try { this.ref = db.doc(`data/users/${id}/game`); } catch { this.setStatus('device'); return; }
    await this.read();
  }

  // Read the server copy. Retries a few times; never writes before a confirmed read.
  async read(attempt = 0) {
    let snap;
    try {
      snap = await timeout(this.ref.get(), 15000);
    } catch (e) {
      if (attempt < 3 && (!e || e.code === 'timeout' || e.code === 'unavailable')) {
        setTimeout(() => this.read(attempt + 1), 4000 * (attempt + 1));
        return;
      }
      this.setStatus('error');
      return;
    }
    if (!snap.exists && snap.metadata && snap.metadata.fromCache) {
      // An unconfirmed "nothing saved" must not be trusted: try again shortly.
      if (attempt < 3) setTimeout(() => this.read(attempt + 1), 3000);
      else this.setStatus('error');
      return;
    }
    let cloudState = null;
    if (snap.exists) {
      const body = snap.data() || {};
      try { cloudState = typeof body.save === 'string' ? JSON.parse(body.save) : null; } catch { cloudState = null; }
    }
    this.ready = true;
    this.setStatus('on');
    if (newerState(this.game.state, cloudState) === 'cloud') {
      this.onRestore(cloudState);
      this.lastSig = progressSignature(this.game.state);
    } else if (cloudState) {
      this.lastSig = progressSignature(cloudState);
      this.push(); // device is ahead: bring the server copy up to date
    } else if (this.game.state.stats.bought > 0 || this.game.state.highest > 1) {
      this.push(); // first time on the server for an existing player
    }
  }

  /** Upload if progress changed (or `force`). One write at a time; extra calls coalesce. */
  async push(force = false) {
    if (!this.ready || !this.ref) return;
    const sig = progressSignature(this.game.state);
    if (!force && sig === this.lastSig) return;
    if (this.writing) { this.queued = true; return; }
    this.writing = true;
    try {
      this.game.state.lastSave = this.game.now();
      await this.ref.set({ save: JSON.stringify(this.game.state), savedAt: this.game.state.lastSave, v: CLOUD_VERSION });
      this.lastSig = sig;
      this.lastPush = Date.now();
      if (this.status !== 'on') this.setStatus('on');
    } catch (e) {
      const code = e && e.code;
      if (code === 'revoked' || code === 'not_granted' || code === 'invalid_argument' || code === 'capability_disabled') { this.ready = false; this.setStatus('device'); }
      else this.setStatus('error');
    } finally {
      this.writing = false;
      if (this.queued) { this.queued = false; setTimeout(() => this.push(), 1000); }
    }
  }
}
