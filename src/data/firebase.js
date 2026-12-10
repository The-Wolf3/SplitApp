// Firebase backend: Auth (Google or email/password) + Firestore with offline cache.
// Access control lives in firestore.rules — only group members can read or write a group.
import { newId, newInviteCode, nowIso } from './util.js';

export async function createFirebaseBackend(config) {
  const v = config.firebaseSdkVersion;
  const base = `https://www.gstatic.com/firebasejs/${v}`;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);
  const app = initializeApp(config.firebase);
  const auth = A.getAuth(app);
  let fs;
  try {
    fs = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  } catch {
    fs = F.getFirestore(app);
  }
  const { doc, collection, query, where, onSnapshot, setDoc, updateDoc, deleteDoc, getDoc, getDocs, writeBatch, arrayUnion } = F;

  let user = null;
  const toUser = (u) => u && { uid: u.uid, name: u.displayName || (u.email || '').split('@')[0], email: u.email || '' };
  const need = () => { if (!user) throw new Error('Please sign in first.'); return user; };
  const strip = (o) => JSON.parse(JSON.stringify(o)); // Firestore rejects undefined
  const gRef = (id) => doc(fs, 'groups', id);
  const eCol = (gid) => collection(fs, 'groups', gid, 'entries');
  const inviteOf = (g) => ({
    groupId: g.id, groupName: g.name,
    members: g.members.map((m) => ({ id: m.id, name: m.name, claimed: !!m.uid })),
  });
  const syncInvite = async (gid) => {
    const g = (await getDoc(gRef(gid))).data();
    if (g?.inviteCode) await setDoc(doc(fs, 'invites', g.inviteCode), inviteOf({ ...g, id: gid }));
  };
  const logErr = (e) => console.error('[splitapp] listener error', e);

  return {
    kind: 'firebase',
    capabilities: { multiUser: true, signInMethods: ['google', 'password'] },

    onAuth(cb) { return A.onAuthStateChanged(auth, (u) => { user = toUser(u); cb(user); }); },
    async signIn(method, opts = {}) {
      if (method === 'google') return A.signInWithPopup(auth, new A.GoogleAuthProvider());
      if (method === 'password') {
        if (opts.create) {
          const cred = await A.createUserWithEmailAndPassword(auth, opts.email, opts.password);
          if (opts.name) await A.updateProfile(cred.user, { displayName: opts.name });
          user = toUser(cred.user);
          return cred;
        }
        return A.signInWithEmailAndPassword(auth, opts.email, opts.password);
      }
      if (method === 'reset') return A.sendPasswordResetEmail(auth, opts.email);
      throw new Error(`Unknown sign-in method ${method}`);
    },
    signOut: () => A.signOut(auth),

    watchGroups(cb) {
      const u = need();
      const q = query(collection(fs, 'groups'), where('memberUids', 'array-contains', u.uid));
      return onSnapshot(q, (s) => cb(s.docs.map((d) => ({ ...d.data(), id: d.id }))
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))), logErr);
    },
    watchGroup(id, cb) {
      return onSnapshot(gRef(id), (d) => cb(d.exists() ? { ...d.data(), id: d.id } : null), (e) => { logErr(e); cb(null); });
    },
    async createGroup({ name, currency = 'USD', date = '', members = [], simplify = true }) {
      const u = need();
      const id = newId();
      const t = nowIso();
      const g = {
        name, currency, date, simplify,
        members: members.map((m) => ({ id: m.id || newId(8), name: m.name, uid: m.uid || null, email: m.email || '', phone: m.phone || '', venmo: m.venmo || '' })),
        memberUids: [u.uid], inviteCode: newInviteCode(), createdBy: u.uid, createdAt: t, updatedAt: t,
      };
      await setDoc(gRef(id), strip(g));
      await setDoc(doc(fs, 'invites', g.inviteCode), inviteOf({ ...g, id }));
      return id;
    },
    async updateGroup(id, patch) {
      await updateDoc(gRef(id), strip({ ...patch, updatedAt: nowIso() }));
      if (patch.members || patch.name) await syncInvite(id);
    },
    async deleteGroup(id) {
      const g = (await getDoc(gRef(id))).data();
      const entries = await getDocs(eCol(id));
      // Batches cap at 500 writes.
      for (let i = 0; i < entries.docs.length; i += 450) {
        const b = writeBatch(fs);
        entries.docs.slice(i, i + 450).forEach((d) => b.delete(d.ref));
        await b.commit();
      }
      if (g?.inviteCode) await deleteDoc(doc(fs, 'invites', g.inviteCode)).catch(() => {});
      await deleteDoc(gRef(id));
    },

    watchEntries(gid, cb) {
      return onSnapshot(eCol(gid), (s) => cb(s.docs.map((d) => ({ ...d.data(), id: d.id }))
        .filter((e) => !e.deleted)
        .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''))), logErr);
    },
    async addEntry(gid, entry) {
      const u = need();
      const id = newId();
      const t = nowIso();
      await setDoc(doc(eCol(gid), id), strip({ ...entry, createdBy: u.uid, createdAt: t, updatedAt: t, deleted: false }));
      updateDoc(gRef(gid), { updatedAt: t }).catch(() => {});
      return id;
    },
    async updateEntry(gid, id, patch) {
      await updateDoc(doc(eCol(gid), id), strip({ ...patch, updatedAt: nowIso(), updatedBy: need().uid }));
    },
    async deleteEntry(gid, id) {
      await updateDoc(doc(eCol(gid), id), { deleted: true, updatedAt: nowIso(), updatedBy: need().uid });
    },

    async previewInvite(code) {
      need();
      const d = await getDoc(doc(fs, 'invites', code.trim().toUpperCase()));
      return d.exists() ? d.data() : null;
    },
    async joinGroup(code, { memberId, name } = {}) {
      const u = need();
      code = code.trim().toUpperCase();
      const inv = (await getDoc(doc(fs, 'invites', code))).data();
      if (!inv) throw new Error('That invite code doesn’t exist.');
      // We can't read the group before joining, so the join write proves knowledge of the
      // code (joinCode must equal the group's inviteCode — enforced by firestore.rules)
      // and adds only ourselves.
      const claim = memberId
        ? { memberId }
        : { newMember: { id: newId(8), name: name || u.name, uid: u.uid, email: u.email, phone: '', venmo: '' } };
      await updateDoc(gRef(inv.groupId), {
        memberUids: arrayUnion(u.uid), joinCode: code, joinClaim: strip({ uid: u.uid, ...claim }), updatedAt: nowIso(),
      });
      // Now a member: finish linking the member record.
      const g = (await getDoc(gRef(inv.groupId))).data();
      let list = g.members;
      if (memberId) list = list.map((m) => (m.id === memberId && !m.uid ? { ...m, uid: u.uid, email: m.email || u.email } : m));
      else list = [...list, claim.newMember];
      await updateDoc(gRef(inv.groupId), { members: list, joinClaim: null, updatedAt: nowIso() });
      await syncInvite(inv.groupId);
      return inv.groupId;
    },

    async exportAll() {
      const u = need();
      const gs = await getDocs(query(collection(fs, 'groups'), where('memberUids', 'array-contains', u.uid)));
      const groups = [];
      for (const g of gs.docs) {
        const es = await getDocs(eCol(g.id));
        groups.push({ ...g.data(), id: g.id, entries: es.docs.map((d) => ({ ...d.data(), id: d.id })) });
      }
      return { version: 1, exportedAt: nowIso(), groups };
    },
    async importAll(data) {
      const u = need();
      let n = 0;
      for (const g of data?.groups || []) {
        const { entries = [], id: _old, ...group } = g;
        const id = newId();
        const code = newInviteCode();
        // Re-link: the importer becomes the only signed-in member; others stay as named members.
        const members = (group.members || []).map((m) => ({ ...m, uid: null }));
        await setDoc(gRef(id), strip({ ...group, members, memberUids: [u.uid], inviteCode: code, createdBy: u.uid, updatedAt: nowIso() }));
        await setDoc(doc(fs, 'invites', code), inviteOf({ ...group, members, id }));
        for (let i = 0; i < entries.length; i += 450) {
          const b = writeBatch(fs);
          entries.slice(i, i + 450).forEach((e) => b.set(doc(eCol(id), e.id || newId()), strip(e)));
          await b.commit();
        }
        n++;
      }
      return n;
    },
  };
}
