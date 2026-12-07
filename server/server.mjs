// Coyot Pulse · self-hosted server
// ─────────────────────────────────────────────────────────────────────────────
// • Serves the website (index.html, admin.html, …)
// • Real-time sync over Socket.IO (WebSockets) — same data model the pages use
// • Stores everything in one SQLite file (DATA_DIR/pulse.db) — no database server needed
// • Enforces the same access rules as firestore.rules
//
// Env: PORT (8080) · ADMIN_PASSWORD (required) · SECRET (required in production) · DATA_DIR (./data)
import http from 'node:http';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Server } from 'socket.io';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = Number(process.env.PORT) || 8080;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
let SECRET = process.env.SECRET || '';

if (ADMIN_PASSWORD.length < 8) {
  console.error('✖ Set ADMIN_PASSWORD (at least 8 characters) before starting Coyot Pulse.');
  process.exit(1);
}
if (!SECRET) {
  SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('⚠ SECRET is not set — using a random one. Everyone will be signed out when the server restarts.');
}

/* ═════════════════════ storage (SQLite document store) ═════════════════════ */

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'pulse.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS docs (path TEXT PRIMARY KEY, coll TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS docs_coll ON docs(coll);
`);
const qGet = db.prepare('SELECT data FROM docs WHERE path = ?');
const qPut = db.prepare('INSERT INTO docs (path, coll, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET data = excluded.data, updated = excluded.updated');
const qDel = db.prepare('DELETE FROM docs WHERE path = ?');
const qList = db.prepare('SELECT path, data FROM docs WHERE coll = ?');
const qDelTree = db.prepare('DELETE FROM docs WHERE path = ? OR path LIKE ?');

const PATH_RE = /^[\w@.\-]{1,120}(\/[\w@.\-]{1,120}){0,5}$/;
const collOf = p => p.slice(0, p.lastIndexOf('/'));
const idOf = p => p.slice(p.lastIndexOf('/') + 1);
const isDocPath = p => PATH_RE.test(p) && p.split('/').length % 2 === 0;
const isCollPath = p => PATH_RE.test(p) && p.split('/').length % 2 === 1;

function getDoc(p) { const r = qGet.get(p); return r ? JSON.parse(r.data) : null; }
function putDoc(p, d) { qPut.run(p, collOf(p), JSON.stringify(d), Date.now()); changed(p); }
function delDoc(p) { qDel.run(p); changed(p); }
function listColl(c, o = {}) {
  let out = qList.all(c).map(r => Object.assign({ id: idOf(r.path) }, JSON.parse(r.data)));
  if (o.where) { const [f, op, v] = o.where; if (op !== '==') throw new Error('Only == filters are supported'); out = out.filter(d => d[f] === v); }
  if (o.orderBy) { const [f, dir] = o.orderBy; out.sort((a, b) => ((a[f] || 0) - (b[f] || 0)) * (dir === 'desc' ? -1 : 1)); }
  return out;
}
function stamp(d) { // replace the client's "server timestamp" placeholder
  const now = Date.now(), out = {};
  for (const k of Object.keys(d)) out[k] = d[k] && typeof d[k] === 'object' && d[k].__serverTime ? now : d[k];
  return out;
}
function tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

/* ═════════════════════ access rules (mirror of firestore.rules) ═════════════════════ */

const onlyKeys = (d, keys) => Object.keys(d).every(k => keys.includes(k));
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

function allowed(user, op, p, data) { // op: read | list | create | update | delete
  const s = p.split('/'), admin = !!user.admin, read = op === 'read' || op === 'list';
  switch (s[0]) {
    case 'settings': return read || admin;
    case 'quizzes': return admin;
    case 'results': return admin;
    case 'polls':
      if (s.length <= 2) return read || admin;
      if (s[2] === 'responses' && op === 'create') {
        const poll = getDoc('polls/' + s[1]);
        return !!poll && poll.status === 'open' && onlyKeys(data, ['answers', 'createdAt']) && isObj(data.answers) && JSON.stringify(data).length < 20000;
      }
      return admin;
    case 'games':
      if (s.length === 1) return admin;              // listing all games
      if (s.length === 2) return op === 'read' || admin;
      if (s[2] === 'meta') return read || admin;
      if (s[2] === 'players') {
        if (read) return true;
        if (op === 'create') {
          const g = getDoc('games/' + s[1]);
          return !!user.uid && s[3] === user.uid && !!g && g.status !== 'ended'
            && onlyKeys(data, ['name', 'nameKey', 'avatar', 'score', 'correct', 'streak', 'lastPoints', 'lastCorrect', 'joinedAt'])
            && typeof data.name === 'string' && data.name.length > 0 && data.name.length <= 20
            && data.nameKey === data.name.toLowerCase()
            && typeof data.avatar === 'string' && data.avatar.length <= 8
            && data.score === 0 && data.correct === 0;
        }
        return admin;
      }
      if (s[2] === 'answers') {
        if (op === 'create') {
          const g = getDoc('games/' + s[1]);
          return !!user.uid && !!g && onlyKeys(data, ['uid', 'qIndex', 'choice', 'at'])
            && data.uid === user.uid && s[3] === data.qIndex + '_' + user.uid
            && Number.isInteger(data.choice) && g.status === 'question' && g.qIndex === data.qIndex;
        }
        return admin;
      }
      return admin;
    default: return false;
  }
}
function check(user, op, p, data) {
  if (!allowed(user, op, p, data)) throw new Error(op === 'create' && p.includes('/answers/') ? "Time's up for this question" : 'Permission denied');
}
// Times that matter for scoring are always set by the server, never trusted from a phone.
function serverTimes(p, d) {
  if (/^games\/[^/]+\/answers\//.test(p)) d.at = Date.now();
  if (/^games\/[^/]+\/players\//.test(p)) d.joinedAt = Date.now();
  if (/^polls\/[^/]+\/responses\//.test(p)) d.createdAt = Date.now();
  return d;
}

/* ═════════════════════ auth tokens ═════════════════════ */

const hmac = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const sign = o => { const p = Buffer.from(JSON.stringify(o)).toString('base64url'); return p + '.' + hmac(p); };
function verify(t) {
  if (typeof t !== 'string' || t.length > 500) return null;
  const [p, sig] = t.split('.');
  if (!p || !sig) return null;
  const want = Buffer.from(hmac(p)), got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); return o.exp && o.exp < Date.now() ? null : o; } catch { return null; }
}
const pwHash = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
const failed = new Map(); // ip → { n, until }

/* ═════════════════════ realtime subscriptions ═════════════════════ */

const docSubs = new Map();  // doc path → Set<sub>
const collSubs = new Map(); // collection path → Set<sub>

function changed(p) {
  const d = docSubs.get(p);
  if (d) { const data = getDoc(p); d.forEach(s => s.socket.emit('snap', s.id, data)); }
  const c = collSubs.get(collOf(p));
  if (c) c.forEach(s => { // coalesce bursts (e.g. 300 answers) into one update per ~150 ms
    if (s.timer) return;
    s.timer = setTimeout(() => { s.timer = null; s.socket.emit('snap', s.id, listColl(s.path, { where: s.where })); }, 150);
  });
}
function addSub(socket, id, kind, p, where) {
  removeSub(socket, id);
  const s = { socket, id, kind, path: p, where, timer: null };
  const map = kind === 'doc' ? docSubs : collSubs;
  if (!map.has(p)) map.set(p, new Set());
  map.get(p).add(s);
  socket.data.subs.set(id, s);
  socket.emit('snap', id, kind === 'doc' ? getDoc(p) : listColl(p, { where }));
}
function removeSub(socket, id) {
  const s = socket.data.subs.get(id); if (!s) return;
  clearTimeout(s.timer);
  const map = s.kind === 'doc' ? docSubs : collSubs;
  const set = map.get(s.path); if (set) { set.delete(s); if (!set.size) map.delete(s.path); }
  socket.data.subs.delete(id);
}

/* ═════════════════════ RPC ═════════════════════ */

function me(user) { return { uid: user.uid || null, admin: !!user.admin, player: !!user.playerUid }; }

function handle(socket, op, a) {
  const user = socket.data.user;
  const docP = () => { if (!isDocPath(a.path)) throw new Error('Bad path'); return a.path; };
  const collP = () => { if (!isCollPath(a.path)) throw new Error('Bad path'); return a.path; };
  switch (op) {
    case 'me': return me(user);
    case 'anon': {
      if (!user.playerUid) {
        user.playerUid = 'u' + crypto.randomBytes(9).toString('base64url');
        user.uid = user.playerUid;
        return { uid: user.uid, token: sign({ k: 'player', uid: user.uid }) };
      }
      return { uid: user.playerUid, token: null };
    }
    case 'login': {
      const fwd = String(socket.handshake.headers['x-forwarded-for'] || '').split(',')[0].trim(); // set by nginx
      const ip = fwd || socket.handshake.address, f = failed.get(ip);
      if (f && f.n >= 8 && f.until > Date.now()) throw new Error('Too many attempts — try again in 15 minutes');
      const got = crypto.createHash('sha256').update(String(a.password || '')).digest();
      if (!crypto.timingSafeEqual(got, pwHash)) {
        failed.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 15 * 60e3 });
        throw new Error('Wrong password');
      }
      failed.delete(ip);
      user.admin = true; if (!user.uid) user.uid = 'admin';
      return { token: sign({ k: 'admin', exp: Date.now() + 30 * 864e5 }) };
    }
    case 'logout': user.admin = false; if (user.uid === 'admin') user.uid = user.playerUid || null; return true;
    case 'get': { const p = docP(); check(user, 'read', p); return getDoc(p); }
    case 'list': { const p = collP(); check(user, 'list', p); return listColl(p, a); }
    case 'set': {
      const p = docP(), old = getDoc(p);
      const data = a.merge && old ? Object.assign({}, old, stamp(a.data)) : stamp(a.data);
      check(user, old ? 'update' : 'create', p, data);
      putDoc(p, old ? data : serverTimes(p, data)); return true;
    }
    case 'update': {
      const p = docP(), old = getDoc(p);
      if (!old) throw new Error('Not found');
      const data = Object.assign({}, old, stamp(a.data));
      check(user, 'update', p, data); putDoc(p, data); return true;
    }
    case 'create': {
      const p = docP();
      if (getDoc(p)) throw new Error('Already answered');
      const data = stamp(a.data);
      check(user, 'create', p, data); putDoc(p, serverTimes(p, data)); return true;
    }
    case 'add': {
      const c = collP(), p = c + '/' + crypto.randomBytes(10).toString('base64url').replace(/[-_]/g, 'x');
      const data = stamp(a.data);
      check(user, 'create', p, data); putDoc(p, serverTimes(p, data)); return idOf(p);
    }
    case 'del': {
      const p = docP(); check(user, 'delete', p);
      if (p.startsWith('games/') && p.split('/').length === 2) { qDelTree.run(p, p + '/%'); changed(p); }
      else delDoc(p);
      return true;
    }
    case 'batch': {
      const ops = Array.isArray(a.ops) ? a.ops.slice(0, 1000) : [];
      const touched = tx(() => ops.map(([p, patch]) => {
        if (!isDocPath(p)) throw new Error('Bad path');
        const old = getDoc(p); if (!old) return null;
        const data = Object.assign({}, old, stamp(patch));
        check(user, 'update', p, data);
        qPut.run(p, collOf(p), JSON.stringify(data), Date.now());
        return p;
      }));
      touched.forEach(p => p && changed(p));
      return true;
    }
    case 'sub': {
      const p = a.kind === 'doc' ? docP() : collP();
      check(user, a.kind === 'doc' ? 'read' : 'list', p);
      addSub(socket, String(a.id), a.kind, p, a.where || null); return true;
    }
    case 'unsub': removeSub(socket, String(a.id)); return true;
    default: throw new Error('Unknown operation');
  }
}

/* ═════════════════════ HTTP: website + health check ═════════════════════ */

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const BLOCKED = /^\/(server|data|node_modules|sheet-sync|\.)|\/\./;
const CONFIG_JS = "// Served by the Coyot Pulse server\nexport const BACKEND = 'server';\nexport const FIREBASE_CONFIG = {};\n";

const httpServer = http.createServer(async (req, res) => {
  const sec = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN' };
  try {
    let u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (u === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain', ...sec }); return res.end('ok'); }
    if (u === '/js/config.js') { res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store', ...sec }); return res.end(CONFIG_JS); }
    if (u.endsWith('/')) u += 'index.html';
    const ext = path.extname(u);
    const file = path.join(ROOT, path.normalize(u));
    if (!MIME[ext] || BLOCKED.test(u) || !file.startsWith(ROOT + path.sep)) throw Object.assign(new Error(), { code: 'ENOENT' });
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[ext], 'Cache-Control': ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=86400', ...sec });
    res.end(body);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain', ...sec });
    res.end(e.code === 'ENOENT' ? 'Not found' : 'Server error');
  }
});

const io = new Server(httpServer, { maxHttpBufferSize: 3e6, pingInterval: 20000, pingTimeout: 25000, serveClient: true });

io.on('connection', socket => {
  const { admin, player } = socket.handshake.auth || {};
  const a = verify(admin), p = verify(player);
  const playerUid = p && p.k === 'player' ? p.uid : null;
  const isAdmin = !!(a && a.k === 'admin');
  socket.data.user = { admin: isAdmin, playerUid, uid: playerUid || (isAdmin ? 'admin' : null) };
  socket.data.subs = new Map();
  socket.on('rpc', (op, args, ack) => {
    if (typeof ack !== 'function') return;
    try { ack({ ok: true, data: handle(socket, String(op), args || {}) }); }
    catch (e) { ack({ ok: false, error: e.message || 'Error' }); }
  });
  socket.on('disconnect', () => { [...socket.data.subs.keys()].forEach(id => removeSub(socket, id)); });
});

/* ═════════════════════ housekeeping ═════════════════════ */

function cleanup() { // remove live-game data older than 3 days (results are in the Sheet/CSV)
  const cutoff = Date.now() - 3 * 864e5;
  for (const g of listColl('games')) if ((g.createdAt || 0) < cutoff) qDelTree.run('games/' + g.id, 'games/' + g.id + '/%');
}
cleanup(); setInterval(cleanup, 6 * 3600e3).unref();

httpServer.listen(PORT, () => console.log(`✓ Coyot Pulse running on http://localhost:${PORT}  (data: ${DATA_DIR})`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { io.close(); httpServer.close(); db.close(); process.exit(0); });
