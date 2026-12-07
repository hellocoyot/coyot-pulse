// Coyot Pulse · data layer
// One small API used by every page. Three interchangeable backends:
//   • "server"   → the self-hosted Coyot Pulse server (Socket.IO + SQLite) — the AIC deployment
//   • "firebase" → Firebase (Firestore realtime + Auth), optional
//   • "demo"     → this browser's localStorage, synced across tabs (no setup needed)
import { BACKEND, FIREBASE_CONFIG } from './config.js';

const fbConfigured = !!(FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey);
export const MODE = BACKEND === 'server' ? 'server' : BACKEND === 'firebase' && fbConfigured ? 'live' : 'demo';
export const TS = { __serverTime: true }; // "server timestamp" placeholder

let A = null;
const ready = (async () => {
  A = MODE === 'server' ? await serverAdapter() : MODE === 'live' ? await firebaseAdapter(FIREBASE_CONFIG) : demoAdapter();
})();
const ad = async () => { await ready; return A; };

/* ═════════════════════════ Public API ═════════════════════════ */

export const Auth = {
  async onChange(cb) { (await ad()).auth.onChange(cb); },
  async google() { return (await ad()).auth.google(); },
  async login(password) { return (await ad()).auth.login(password); }, // server mode: admin password
  async anon() { return (await ad()).auth.anon(); },
  async signOut() { return (await ad()).auth.signOut(); },
  async isAdmin(user) {
    if (MODE === 'server') return !!(user && user.admin);
    if (!user || !user.email) return false;
    if (MODE === 'demo') return true;
    try { return !!(await (await ad()).get('admins/' + user.email.toLowerCase())); } catch (e) { return false; }
  }
};

export const Settings = {
  async get() { return (await (await ad()).get('settings/app')) || {}; },
  async save(patch) { return (await ad()).set('settings/app', patch, { merge: true }); }
};

export const Polls = {
  async list() { return (await ad()).list('polls', { orderBy: ['createdAt', 'desc'] }); },
  async get(id) { const d = await (await ad()).get('polls/' + id); return d ? Object.assign({ id }, d) : null; },
  async save(p) {
    const a = await ad();
    const data = pick(p, ['sessionName', 'sessionDate', 'clientName', 'logo', 'brandColor', 'showCoyot', 'thankYou', 'questions', 'status']);
    data.updatedAt = TS;
    if (p.id) { await a.set('polls/' + p.id, data, { merge: true }); return p.id; }
    data.status = data.status || 'open'; data.createdAt = TS;
    return a.add('polls', data);
  },
  async setStatus(id, status) { return (await ad()).set('polls/' + id, { status }, { merge: true }); },
  async remove(id) { return (await ad()).del('polls/' + id); },
  async submit(pollId, answers) { return (await ad()).add('polls/' + pollId + '/responses', { answers, createdAt: TS }); },
  async responses(pollId) { return (await ad()).list('polls/' + pollId + '/responses', { orderBy: ['createdAt', 'asc'] }); }
};

export const Quizzes = {
  async list() { return (await ad()).list('quizzes', { orderBy: ['createdAt', 'desc'] }); },
  async get(id) { const d = await (await ad()).get('quizzes/' + id); return d ? Object.assign({ id }, d) : null; },
  async save(q) {
    const a = await ad();
    const data = pick(q, ['title', 'clientName', 'logo', 'brandColor', 'showCoyot', 'questions']);
    data.updatedAt = TS;
    if (q.id) { await a.set('quizzes/' + q.id, data, { merge: true }); return q.id; }
    data.createdAt = TS;
    return a.add('quizzes', data);
  },
  async remove(id) { return (await ad()).del('quizzes/' + id); }
};

export const Games = {
  // Creates a live game with a fresh 6-digit PIN. Branding lives in a separate doc so the
  // fast-changing game doc stays tiny for every player's phone.
  async create(quiz, coyotLogo) {
    const a = await ad();
    let pin;
    for (let i = 0; i < 8; i++) {
      pin = String(100000 + Math.floor(Math.random() * 900000));
      if (!(await a.get('games/' + pin))) break;
    }
    await a.set('games/' + pin + '/meta/brand', {
      title: quiz.title || 'Live quiz', clientName: quiz.clientName || '', logo: quiz.logo || '',
      brandColor: quiz.brandColor || '#7c5cff', showCoyot: quiz.showCoyot !== false, coyotLogo: quiz.showCoyot !== false ? (coyotLogo || '') : ''
    });
    await a.set('games/' + pin, {
      pin, quizId: quiz.id, title: quiz.title || 'Live quiz', total: quiz.questions.length,
      status: 'lobby', qIndex: -1, current: null, reveal: null, top: [], createdAt: TS, qStartedAt: null
    });
    return pin;
  },
  async get(pin) { return (await ad()).get('games/' + pin); },
  async brand(pin) { return (await (await ad()).get('games/' + pin + '/meta/brand')) || {}; },
  async watch(pin, cb) { return (await ad()).onDoc('games/' + pin, cb); },
  async update(pin, patch) { return (await ad()).update('games/' + pin, patch); },
  async watchPlayers(pin, cb) { return (await ad()).onColl('games/' + pin + '/players', cb); },
  async players(pin) { return (await ad()).list('games/' + pin + '/players'); },
  async player(pin, uid) { return (await ad()).get('games/' + pin + '/players/' + uid); },
  // Each phone listens to its own player doc only (cheap even with hundreds of players).
  async watchPlayer(pin, uid, cb) { return (await ad()).onDoc('games/' + pin + '/players/' + uid, cb); },
  async nameTaken(pin, name) {
    return (await (await ad()).list('games/' + pin + '/players', { where: ['nameKey', '==', name.toLowerCase()] })).length > 0;
  },
  async join(pin, uid, name, avatar) {
    return (await ad()).set('games/' + pin + '/players/' + uid,
      { name, nameKey: name.toLowerCase(), avatar, score: 0, correct: 0, streak: 0, lastPoints: 0, lastCorrect: null, joinedAt: TS });
  },
  async kick(pin, uid) { return (await ad()).del('games/' + pin + '/players/' + uid); },
  async answer(pin, qIndex, uid, choice) {
    return (await ad()).create('games/' + pin + '/answers/' + qIndex + '_' + uid, { uid, qIndex, choice, at: TS });
  },
  async watchAnswers(pin, qIndex, cb) { return (await ad()).onColl('games/' + pin + '/answers', cb, { where: ['qIndex', '==', qIndex] }); },
  async answers(pin, qIndex) { return (await ad()).list('games/' + pin + '/answers', { where: ['qIndex', '==', qIndex] }); },
  async updatePlayers(pin, updates) { // [{uid, patch}]
    return (await ad()).batch(updates.map(u => ['games/' + pin + '/players/' + u.uid, u.patch]));
  }
};

// Final results of finished live games (kept permanently; live game data is cleaned up after 3 days).
export const Results = {
  async save(id, data) { return (await ad()).set('results/' + id, Object.assign({}, data, { endedAt: TS })); },
  async forQuiz(quizId) { return (await ad()).list('results', { where: ['quizId', '==', quizId], orderBy: ['endedAt', 'desc'] }); },
  async remove(id) { return (await ad()).del('results/' + id); }
};

function pick(o, keys) { const r = {}; keys.forEach(k => { if (o[k] !== undefined) r[k] = o[k]; }); return r; }

/* ═════════════════════════ Self-hosted server backend ═════════════════════════ */

async function serverAdapter() {
  await new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'socket.io/socket.io.min.js'; s.onload = res; s.onerror = () => rej(new Error('Could not reach the Pulse server'));
    document.head.appendChild(s);
  });
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } }
  };
  // Starts with plain HTTPS requests, then upgrades to WebSocket when the network/proxy allows it.
  const sock = window.io({ auth: cb => cb({ admin: LS.get('pulse_admin'), player: LS.get('pulse_player') }) });
  const subs = new Map(), listeners = new Set();
  let me = null, n = 0;

  const rpc = async (op, args) => {
    const r = await sock.timeout(20000).emitWithAck('rpc', op, args || {});
    if (!r.ok) throw new Error(r.error);
    return r.data;
  };
  const view = u => !u ? null : u.admin
    ? { uid: u.uid, email: 'admin', name: 'Admin', admin: true, anonymous: false }
    : u.uid ? { uid: u.uid, admin: false, anonymous: true } : null;
  const refresh = async () => { me = await rpc('me'); listeners.forEach(cb => cb(view(me))); return me; };

  sock.on('snap', (id, data) => { const s = subs.get(id); if (s) s.cb(data); });
  sock.on('connect', () => {
    subs.forEach((s, id) => sock.emit('rpc', 'sub', { id, kind: s.kind, path: s.path, where: s.where }, () => { }));
    refresh().catch(() => { });
  });
  const subscribe = (kind, path, cb, where) => {
    const id = 's' + (++n);
    subs.set(id, { kind, path, cb, where: where || null });
    if (sock.connected) sock.emit('rpc', 'sub', { id, kind, path, where: where || null }, r => { if (r && !r.ok) console.error(r.error); });
    return () => { subs.delete(id); sock.emit('rpc', 'unsub', { id }, () => { }); };
  };

  return {
    get: p => rpc('get', { path: p }),
    set: (p, d, o) => rpc('set', { path: p, data: d, merge: !!(o && o.merge) }),
    update: (p, d) => rpc('update', { path: p, data: d }),
    create: (p, d) => rpc('create', { path: p, data: d }),
    add: (c, d) => rpc('add', { path: c, data: d }),
    del: p => rpc('del', { path: p }),
    list: (c, o = {}) => rpc('list', { path: c, where: o.where, orderBy: o.orderBy }),
    onDoc: (p, cb) => subscribe('doc', p, cb),
    onColl: (c, cb, o = {}) => subscribe('coll', c, cb, o.where),
    batch: list => rpc('batch', { ops: list }),
    auth: {
      onChange: cb => { listeners.add(cb); if (me) cb(view(me)); },
      google: async () => { throw new Error('Use the admin password to sign in'); },
      login: async password => { const r = await rpc('login', { password }); LS.set('pulse_admin', r.token); return view(await refresh()); },
      anon: async () => {
        const r = await rpc('anon');
        if (r.token) LS.set('pulse_player', r.token);
        await refresh();
        return { uid: r.uid, anonymous: true };
      },
      signOut: async () => { LS.del('pulse_admin'); await rpc('logout'); await refresh(); }
    }
  };
}

/* ═════════════════════════ Firebase backend ═════════════════════════ */

async function firebaseAdapter(cfg) {
  const base = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const [app, fs, au] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-firestore.js'), import(base + 'firebase-auth.js')
  ]);
  const fb = app.initializeApp(cfg);
  const db = fs.getFirestore(fb);
  const auth = au.getAuth(fb);

  const enc = data => {
    const out = {};
    Object.keys(data).forEach(k => { out[k] = data[k] && data[k].__serverTime ? fs.serverTimestamp() : data[k]; });
    return out;
  };
  const dec = snap => {
    if (!snap.exists()) return null;
    const d = snap.data({ serverTimestamps: 'estimate' });
    Object.keys(d).forEach(k => { if (d[k] && typeof d[k].toMillis === 'function') d[k] = d[k].toMillis(); });
    return d;
  };
  const q = (path, o = {}) => {
    const parts = [];
    if (o.where) parts.push(fs.where(o.where[0], o.where[1], o.where[2]));
    if (o.orderBy) parts.push(fs.orderBy(o.orderBy[0], o.orderBy[1] || 'asc'));
    return fs.query(fs.collection(db, path), ...parts);
  };
  const docs = snap => snap.docs.map(s => Object.assign({ id: s.id }, dec(s)));
  const toUser = u => u && { uid: u.uid, email: u.email || '', name: u.displayName || '', photo: u.photoURL || '', anonymous: u.isAnonymous };

  return {
    get: async p => dec(await fs.getDoc(fs.doc(db, p))),
    set: (p, d, o) => fs.setDoc(fs.doc(db, p), enc(d), o && o.merge ? { merge: true } : {}),
    update: (p, d) => fs.updateDoc(fs.doc(db, p), enc(d)), // replaces each top-level field
    create: (p, d) => fs.setDoc(fs.doc(db, p), enc(d)), // rules forbid overwriting answers
    add: async (c, d) => (await fs.addDoc(fs.collection(db, c), enc(d))).id,
    del: p => fs.deleteDoc(fs.doc(db, p)),
    list: async (c, o) => docs(await fs.getDocs(q(c, o))),
    onDoc: (p, cb) => fs.onSnapshot(fs.doc(db, p), s => cb(dec(s)), e => console.error(e)),
    onColl: (c, cb, o) => fs.onSnapshot(q(c, o), s => cb(docs(s)), e => console.error(e)),
    batch: async list => {
      for (let i = 0; i < list.length; i += 400) {
        const b = fs.writeBatch(db);
        list.slice(i, i + 400).forEach(([p, d]) => b.update(fs.doc(db, p), enc(d)));
        await b.commit();
      }
    },
    auth: {
      onChange: cb => au.onAuthStateChanged(auth, u => cb(toUser(u))),
      google: async () => toUser((await au.signInWithPopup(auth, new au.GoogleAuthProvider())).user),
      anon: async () => toUser(auth.currentUser || (await au.signInAnonymously(auth)).user),
      login: async () => { throw new Error('Use Google sign-in'); },
      signOut: () => au.signOut(auth)
    }
  };
}

/* ═════════════════════════ Demo backend (localStorage) ═════════════════════════ */

function demoAdapter() {
  const K = 'pulse-demo:';
  const subs = new Set();
  const emit = path => subs.forEach(fn => fn(path));
  window.addEventListener('storage', e => { if (e.key && e.key.startsWith(K)) emit(e.key.slice(K.length)); });

  const read = p => { try { return JSON.parse(localStorage.getItem(K + p)); } catch (e) { return null; } };
  const write = (p, d) => { localStorage.setItem(K + p, JSON.stringify(d)); emit(p); };
  const enc = d => { const o = {}; Object.keys(d).forEach(k => { o[k] = d[k] && d[k].__serverTime ? Date.now() : d[k]; }); return o; };
  const childOf = (c, p) => p.startsWith(c + '/') && p.slice(c.length + 1).indexOf('/') === -1;
  const list = (c, o = {}) => {
    let out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(K) && childOf(c, k.slice(K.length))) out.push(Object.assign({ id: k.slice(K.length + c.length + 1) }, read(k.slice(K.length))));
    }
    if (o.where) out = out.filter(d => d[o.where[0]] === o.where[2]);
    if (o.orderBy) { const [f, dir] = o.orderBy; out.sort((a, b) => ((a[f] || 0) - (b[f] || 0)) * (dir === 'desc' ? -1 : 1)); }
    return out;
  };
  const rid = () => Math.random().toString(36).slice(2, 12);
  const later = v => new Promise(r => setTimeout(() => r(v), 30));

  // Each tab is a separate "player"; the admin is always signed in.
  let player = null;
  try { player = sessionStorage.getItem('pulse-demo-uid'); } catch (e) { }

  return {
    get: async p => later(read(p)),
    set: async (p, d, o) => write(p, Object.assign(o && o.merge ? (read(p) || {}) : {}, enc(d))),
    update: async (p, d) => write(p, Object.assign(read(p) || {}, enc(d))),
    create: async (p, d) => { if (read(p)) throw new Error('Already answered'); write(p, enc(d)); },
    add: async (c, d) => { const id = rid(); write(c + '/' + id, enc(d)); return id; },
    del: async p => { localStorage.removeItem(K + p); emit(p); },
    list: async (c, o) => later(list(c, o)),
    onDoc: (p, cb) => { const fn = x => x === p && cb(read(p)); subs.add(fn); setTimeout(() => cb(read(p))); return () => subs.delete(fn); },
    onColl: (c, cb, o) => { const fn = x => childOf(c, x) && cb(list(c, o)); subs.add(fn); setTimeout(() => cb(list(c, o))); return () => subs.delete(fn); },
    batch: async l => l.forEach(([p, d]) => write(p, Object.assign(read(p) || {}, enc(d)))),
    auth: {
      onChange: cb => setTimeout(() => cb({ uid: player || 'demo-admin', email: 'admin@demo', name: 'Demo admin', anonymous: false })),
      google: async () => ({ uid: 'demo-admin', email: 'admin@demo', name: 'Demo admin' }),
      login: async () => ({ uid: 'demo-admin', email: 'admin@demo', name: 'Demo admin' }),
      anon: async () => {
        if (!player) { player = 'u' + rid(); try { sessionStorage.setItem('pulse-demo-uid', player); } catch (e) { } }
        return { uid: player, anonymous: true };
      },
      signOut: async () => { }
    }
  };
}
