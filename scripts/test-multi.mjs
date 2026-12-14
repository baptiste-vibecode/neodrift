// Tests du serveur multijoueur (salons) contre le Worker local.
// Préparation :  npm run multi   (dans un autre terminal, port 8790)
// Usage :        npm run test:multi            (ou : node scripts/test-multi.mjs ws://127.0.0.1:8790)
// Il faut Node.js 22 ou plus récent (WebSocket intégré).

import assert from 'node:assert/strict';

const BASE = (process.argv[2] || 'ws://127.0.0.1:8790') + '/room/';
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = () => Array.from({ length: 4 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join('');

/** Client de test : file des messages reçus, attente d'un message d'un type donné. */
function client(roomCode, { create = false } = {}) {
  const ws = new WebSocket(BASE + roomCode + (create ? '?create=1' : ''));
  const inbox = [];
  const waiters = [];
  let closed = null;
  ws.onmessage = (e) => {
    if (e.data === 'pong') return;
    const msg = JSON.parse(e.data);
    const i = waiters.findIndex((w) => w.type === msg.t);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
    else inbox.push(msg);
  };
  ws.onclose = (e) => {
    closed = e.code;
    for (const w of waiters.splice(0)) w.reject(new Error(`fermée (${e.code}) en attendant « ${w.type} »`));
  };
  const opened = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('connexion impossible : npm run multi est-il lancé ?'));
  });
  return {
    ws,
    opened,
    send: (msg) => ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)),
    next(type, ms = 3000) {
      const i = inbox.findIndex((m) => m.t === type);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      if (closed !== null) return Promise.reject(new Error(`déjà fermée (${closed})`));
      return new Promise((resolve, reject) => {
        const w = { type, resolve, reject };
        waiters.push(w);
        setTimeout(() => {
          const j = waiters.indexOf(w);
          if (j >= 0) {
            waiters.splice(j, 1);
            reject(new Error(`pas de « ${type} » reçu`));
          }
        }, ms);
      });
    },
    /** Aucun message de ce type pendant `ms` (ex. pas d'écho de sa propre position). */
    async none(type, ms = 300) {
      await new Promise((r) => setTimeout(r, ms));
      assert.equal(inbox.filter((m) => m.t === type).length, 0, `« ${type} » reçu alors qu'il ne devait pas l'être`);
    },
    close: () => ws.close(1000),
  };
}

async function hello(c, pseudo, car = 'pulse') {
  await c.opened;
  c.send({ t: 'hello', pseudo, car, look: { paint: 'orange' } });
  return c.next('welcome');
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const room = code();
console.log(`Serveur multijoueur (${BASE}${room})`);
const a = client(room, { create: true });
let b;
let ids = {};

await test('rejoindre un salon qui n’existe pas : refusé', async () => {
  const x = client(code());
  await x.opened;
  const err = await x.next('err');
  assert.equal(err.code, 'notfound');
});

await test('création du salon : l’hôte est le créateur', async () => {
  const w = await hello(a, 'Alice');
  ids.a = w.id;
  assert.equal(w.room.host, w.id);
  assert.equal(w.room.code, room);
  assert.equal(w.room.players.length, 1);
});

await test('créer un salon avec un code déjà pris : refusé', async () => {
  const x = client(room, { create: true });
  await x.opened;
  assert.equal((await x.next('err')).code, 'taken');
});

await test('pseudo refusé (trop court)', async () => {
  const x = client(room);
  await x.opened;
  x.send({ t: 'hello', pseudo: 'ab', car: 'pulse' });
  assert.equal((await x.next('err')).code, 'pseudo');
});

await test('un 2e joueur rejoint : les deux voient la liste à jour', async () => {
  b = client(room);
  const w = await hello(b, 'Bob', 'kaze');
  ids.b = w.id;
  assert.equal(w.room.players.length, 2);
  const r = await a.next('room');
  assert.deepEqual(r.room.players.map((p) => p.pseudo), ['Alice', 'Bob']);
  assert.equal(r.room.players[1].car, 'kaze');
});

await test('positions relayées aux autres (pas à l’expéditeur), arrondies', async () => {
  a.send({ t: 's', p: [1.23456, 2, 3], q: [0, 0, 0, 1], b: 1 });
  const s = await b.next('s');
  assert.equal(s.id, ids.a);
  assert.deepEqual(s.p, [1.23, 2, 3]);
  assert.equal(s.b, 1);
  await a.none('s');
});

await test('positions invalides ignorées', async () => {
  a.send({ t: 's', p: [1, 'x', 3], q: [0, 0, 0, 1] });
  a.send('pas du JSON');
  await b.none('s');
});

await test('« ping » répondu automatiquement', async () => {
  const got = new Promise((resolve) => {
    const prev = a.ws.onmessage;
    a.ws.onmessage = (e) => {
      if (e.data === 'pong') {
        a.ws.onmessage = prev;
        resolve();
      } else prev(e);
    };
  });
  a.send('ping');
  await got;
});

await test('seul l’hôte lance une course', async () => {
  b.send({ t: 'race', track: 'col' });
  await a.none('race');
  a.send({ t: 'race', track: 'lune' });
  await b.none('race');
});

let race;
await test('course lancée par l’hôte : départ commun pour tous', async () => {
  a.send({ t: 'race', track: 'col' });
  const [ra, rb] = await Promise.all([a.next('race'), b.next('race')]);
  race = ra.race;
  assert.equal(race.track, 'col');
  assert.deepEqual(race.players, [ids.a, ids.b]);
  assert.equal(rb.race.id, race.id);
  assert.ok(ra.in >= 3000);
});

await test('arrivée : temps diffusé à tous, temps absurde ignoré', async () => {
  b.send({ t: 'fin', race: race.id, time: 5 });
  await a.none('fin');
  b.send({ t: 'fin', race: race.id, time: 95_000 });
  const [fa, fb] = await Promise.all([a.next('fin'), b.next('fin')]);
  assert.equal(fa.id, ids.b);
  assert.equal(fa.time, 95_000);
  assert.equal(fb.time, 95_000);
});

await test('voiture changée : liste mise à jour', async () => {
  b.send({ t: 'car', car: 'titan', look: { paint: 'noir' } });
  const r = await a.next('room');
  assert.equal(r.room.players.find((p) => p.id === ids.b).car, 'titan');
});

await test('un joueur qui arrive pendant la course la voit, sans y être inscrit', async () => {
  const c = client(room);
  const w = await hello(c, 'Chloé');
  assert.equal(w.race.id, race.id);
  assert.ok(!w.race.players.includes(w.id));
  await a.next('room');
  await b.next('room');
  c.close();
  await a.next('room');
  await b.next('room');
});

await test('l’hôte termine la course : retour en balade pour tous', async () => {
  a.send({ t: 'lobby' });
  await Promise.all([a.next('lobby'), b.next('lobby')]);
});

await test('salon complet à 4 joueurs', async () => {
  const c = client(room);
  const d = client(room);
  await hello(c, 'Chloé');
  await hello(d, 'David');
  const e = client(room);
  await e.opened;
  assert.equal((await e.next('err')).code, 'full');
  c.close();
  d.close();
  await new Promise((r) => setTimeout(r, 300));
});

await test('l’hôte part : le joueur suivant devient l’hôte', async () => {
  a.close();
  let r;
  do r = await b.next('room');
  while (r.room.players.length > 1);
  assert.equal(r.room.host, ids.b);
});

await test('dernier joueur parti : le code redevient libre', async () => {
  b.close();
  await new Promise((r) => setTimeout(r, 400));
  const x = client(room);
  await x.opened;
  assert.equal((await x.next('err')).code, 'notfound');
});

console.log(`${passed} tests réussis.`);
process.exit(0);
