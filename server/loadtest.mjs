// Coyot Pulse · load test
// Simulates a full live quiz: 1 host + N players on phones, answering every question.
//   URL=http://localhost:8080 ADMIN_PASSWORD=… PLAYERS=300 QUESTIONS=5 npm run loadtest
// Run it against a staging copy or outside session hours — it creates a real (test) quiz and game.
import { io } from 'socket.io-client';

const URL = process.env.URL || 'http://localhost:8080';
const N = Number(process.env.PLAYERS) || 300;
const QN = Number(process.env.QUESTIONS) || 5;
const PW = process.env.ADMIN_PASSWORD;
const SPREAD = Number(process.env.JOIN_SPREAD_MS) || 3000;            // players join over this many ms
const TRANSPORTS = (process.env.TRANSPORTS || 'websocket').split(','); // 'polling,websocket' = what browsers do
if (!PW) { console.error('Set ADMIN_PASSWORD'); process.exit(1); }

const TS = { __serverTime: true };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pct = (arr, p) => { const a = arr.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0; };
const connect = auth => new Promise((res, rej) => {
  const s = io(URL, { auth, transports: TRANSPORTS, reconnection: false, timeout: 20000 });
  s.once('connect', () => res(s)); s.once('connect_error', rej);
});
const rpc = async (s, op, args) => { const r = await s.timeout(30000).emitWithAck('rpc', op, args); if (!r.ok) throw new Error(op + ': ' + r.error); return r.data; };

const stats = { joinMs: [], answerAckMs: [], pushMs: [], errors: 0, snapsToPlayers: 0 };

// ── host: create quiz + game
const host = await connect({});
const { token } = await rpc(host, 'login', { password: PW });
host.disconnect();
const admin = await connect({ admin: token });
const questions = Array.from({ length: QN }, (_, i) => ({ id: 'q' + i, type: 'mc', text: 'Load test question ' + (i + 1), options: ['A', 'B', 'C', 'D'], correct: [i % 4], time: 15, points: 1000 }));
const quizId = await rpc(admin, 'add', { path: 'quizzes', data: { title: `Load test · ${N} players`, questions, brandColor: '#7c5cff', showCoyot: true, createdAt: TS } });
const pin = String(100000 + Math.floor(Math.random() * 900000));
await rpc(admin, 'set', { path: `games/${pin}/meta/brand`, data: { title: 'Load test', brandColor: '#7c5cff', showCoyot: true } });
await rpc(admin, 'set', { path: `games/${pin}`, data: { pin, quizId, title: 'Load test', total: QN, status: 'lobby', qIndex: -1, current: null, reveal: null, createdAt: TS } });
console.log(`Game ${pin} created. Connecting ${N} players…`);

// ── players
const players = [];
const t0 = Date.now();
await Promise.all(Array.from({ length: N }, async (_, i) => {
  await sleep(Math.random() * SPREAD); // people don't all tap "join" in the same millisecond
  const start = Date.now();
  try {
    let s = await connect({});
    const a = await rpc(s, 'anon');
    s.disconnect();
    s = await connect({ player: a.token });
    const name = 'Player ' + (i + 1);
    await rpc(s, 'list', { path: `games/${pin}/players`, where: ['nameKey', '==', name.toLowerCase()] });
    await rpc(s, 'set', { path: `games/${pin}/players/${a.uid}`, data: { name, nameKey: name.toLowerCase(), avatar: '🦊', score: 0, correct: 0, streak: 0, lastPoints: 0, lastCorrect: null, joinedAt: TS } });
    const p = { s, uid: a.uid, answered: new Set() };
    s.on('snap', (id, g) => {
      stats.snapsToPlayers++;
      if (id !== 'g' || !g || g.status !== 'question' || p.answered.has(g.qIndex)) return;
      p.answered.add(g.qIndex);
      if (p.lastPushAt) stats.pushMs.push(Date.now() - p.lastPushAt);
      setTimeout(async () => { // think time 1–8 s
        const t = Date.now();
        try { await rpc(s, 'create', { path: `games/${pin}/answers/${g.qIndex}_${a.uid}`, data: { uid: a.uid, qIndex: g.qIndex, choice: Math.floor(Math.random() * 4), at: TS } }); stats.answerAckMs.push(Date.now() - t); }
        catch (e) { stats.errors++; }
      }, 1000 + Math.random() * 7000);
    });
    s.on('snap', (id, me) => { if (id === 'me') p.me = me; });
    await rpc(s, 'sub', { id: 'g', kind: 'doc', path: `games/${pin}` });
    await rpc(s, 'sub', { id: 'me', kind: 'doc', path: `games/${pin}/players/${a.uid}` });
    players.push(p);
    stats.joinMs.push(Date.now() - start);
  } catch (e) { stats.errors++; console.error('join failed', e.message); }
}));
console.log(`${players.length}/${N} players joined in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

// ── run the game the same way host.html does
let answersSeen = 0;
admin.on('snap', (id, list) => { if (id === 'ans') answersSeen = list.length; });
const perQ = [];
for (let i = 0; i < QN; i++) {
  const q = questions[i];
  answersSeen = 0;
  await rpc(admin, 'sub', { id: 'ans', kind: 'coll', path: `games/${pin}/answers`, where: ['qIndex', '==', i] });
  const pushAt = Date.now(); players.forEach(p => p.lastPushAt = pushAt);
  await rpc(admin, 'update', { path: `games/${pin}`, data: { status: 'question', qIndex: i, reveal: null, qStartedAt: TS, current: { text: q.text, options: q.options, time: q.time, points: q.points, type: 'mc', image: '' } } });
  const qStart = Date.now();
  while (answersSeen < players.length && Date.now() - qStart < q.time * 1000 + 600) await sleep(100);
  const answeredIn = Date.now() - qStart;

  const r0 = Date.now();
  const [fresh, answers, list] = await Promise.all([rpc(admin, 'get', { path: `games/${pin}` }), rpc(admin, 'list', { path: `games/${pin}/answers`, where: ['qIndex', '==', i] }), rpc(admin, 'list', { path: `games/${pin}/players` })]);
  const by = {}; answers.forEach(a => by[a.uid] = a);
  const updates = list.map(p => {
    const a = by[p.id], ok = !!a && q.correct.includes(a.choice);
    const t = a ? Math.min(Math.max(0, a.at - fresh.qStartedAt), q.time * 1000) : q.time * 1000;
    const gained = ok ? Math.round(q.points * (1 - (t / (q.time * 1000)) / 2)) : 0;
    return { uid: p.id, patch: { score: (p.score || 0) + gained, correct: (p.correct || 0) + (ok ? 1 : 0), lastPoints: gained, lastCorrect: ok } };
  }).sort((a, b) => b.patch.score - a.patch.score);
  updates.forEach((u, k) => { u.patch.rank = k + 1; });
  await rpc(admin, 'batch', { ops: updates.map(u => [`games/${pin}/players/${u.uid}`, u.patch]) });
  await rpc(admin, 'update', { path: `games/${pin}`, data: { status: 'reveal', reveal: { correct: q.correct, counts: [0, 0, 0, 0] } } });
  const revealMs = Date.now() - r0;
  await rpc(admin, 'unsub', { id: 'ans' });
  perQ.push({ q: i + 1, answers: answers.length, allAnsweredAfterS: +(answeredIn / 1000).toFixed(1), revealMs });
  await sleep(1500);
  await rpc(admin, 'update', { path: `games/${pin}`, data: { status: 'leaderboard' } });
  await sleep(500);
}
await rpc(admin, 'update', { path: `games/${pin}`, data: { status: 'ended' } });
await sleep(1000);

const ranked = players.filter(p => p.me && p.me.rank).length;
console.table(perQ);
console.log({
  players: players.length,
  'join p50/p95 ms': `${pct(stats.joinMs, .5)} / ${pct(stats.joinMs, .95)}`,
  'question push to phones p50/p95 ms': `${pct(stats.pushMs, .5)} / ${pct(stats.pushMs, .95)}`,
  'answer saved p50/p95 ms': `${pct(stats.answerAckMs, .5)} / ${pct(stats.answerAckMs, .95)}`,
  'players who received their rank': ranked,
  'updates pushed to phones': stats.snapsToPlayers,
  errors: stats.errors
});

// clean up the test game + quiz
await rpc(admin, 'del', { path: `games/${pin}` });
await rpc(admin, 'del', { path: `quizzes/${quizId}` });
players.forEach(p => p.s.disconnect()); admin.disconnect();
process.exit(stats.errors ? 1 : 0);
