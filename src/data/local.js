// Single-device backend on localStorage. Same contract as the Firebase adapter.
import { newId, newInviteCode, nowIso } from './util.js';

const KEY = 'splitapp:v1';
const USER = { uid: 'local', name: 'You', email: '' };

export function createLocalBackend(storage = globalThis.localStorage) {
  const load = () => {
    try { return JSON.parse(storage.getItem(KEY)) || { groups: {}, entries: {} }; }
    catch { return { groups: {}, entries: {} }; }
  };
  let db = load();
  const listeners = new Set();
  const save = () => { storage.setItem(KEY, JSON.stringify(db)); listeners.forEach((l) => l()); };
  // Keep tabs in sync.
  globalThis.addEventListener?.('storage', (e) => { if (e.key === KEY) { db = load(); listeners.forEach((l) => l()); } });
  const watch = (fn) => { fn(); listeners.add(fn); return () => listeners.delete(fn); };
  const clone = (x) => (x == null ? x : structuredClone(x));
  const groupsList = () => Object.values(db.groups).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

  const api = {
    kind: 'local',
    capabilities: { multiUser: false, signInMethods: [] },
    onAuth(cb) { cb(USER); return () => {}; },
    async signIn() {},
    async signOut() {},

    watchGroups: (cb) => watch(() => cb(clone(groupsList()))),
    watchGroup: (id, cb) => watch(() => cb(clone(db.groups[id] || null))),
    async createGroup({ name, currency = 'USD', date = '', members = [], simplify = true }) {
      const id = newId();
      const t = nowIso();
      db.groups[id] = {
        id, name, currency, date, simplify,
        members: members.map((m) => ({ id: m.id || newId(8), name: m.name, uid: m.uid || null })),
        memberUids: [USER.uid], inviteCode: newInviteCode(), createdBy: USER.uid, createdAt: t, updatedAt: t,
      };
      db.entries[id] = {};
      save();
      return id;
    },
    async updateGroup(id, patch) {
      if (!db.groups[id]) throw new Error('Group not found');
      Object.assign(db.groups[id], clone(patch), { updatedAt: nowIso() });
      save();
    },
    async deleteGroup(id) { delete db.groups[id]; delete db.entries[id]; save(); },

    watchEntries: (gid, cb) => watch(() => cb(clone(Object.values(db.entries[gid] || {}))
      .filter((e) => !e.deleted)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)))),
    async addEntry(gid, entry) {
      const id = newId();
      const t = nowIso();
      (db.entries[gid] ||= {})[id] = { ...clone(entry), id, createdBy: USER.uid, createdAt: t, updatedAt: t, deleted: false };
      if (db.groups[gid]) db.groups[gid].updatedAt = t;
      save();
      return id;
    },
    async updateEntry(gid, id, patch) {
      const e = db.entries[gid]?.[id];
      if (!e) throw new Error('Expense not found');
      Object.assign(e, clone(patch), { updatedAt: nowIso() });
      save();
    },
    async deleteEntry(gid, id) { return api.updateEntry(gid, id, { deleted: true }); },

    async previewInvite() { return null; },
    async joinGroup() { throw new Error('Joining by code needs the shared (Firebase) backend.'); },

    async exportAll() {
      return {
        version: 1, exportedAt: nowIso(),
        groups: groupsList().map((g) => ({ ...clone(g), entries: clone(Object.values(db.entries[g.id] || {})) })),
      };
    },
    async importAll(data) {
      let n = 0;
      for (const g of data?.groups || []) {
        const { entries = [], ...group } = g;
        let id = group.id || newId();
        if (db.groups[id]) id = newId();
        db.groups[id] = { ...group, id, memberUids: [USER.uid] };
        db.entries[id] = Object.fromEntries(entries.map((e) => [e.id || newId(), e]));
        n++;
      }
      save();
      return n;
    },
  };
  return api;
}
