/**
 * Robot players, to try a table alone or to load the server.
 * node tools/bots.mjs <code> [how many=2] [server=http://localhost:8080] [origin=http://localhost:5173]
 * Use the word `public` as the code to send them to the public queue (only on this PC, with `npm run dev`).
 * With questions.json in the current folder, they know about half of the answers.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import WebSocket from 'ws';

const NAMES = ['Léa', 'Tom', 'Inès', 'Karim', 'Zoé', 'Hugo', 'Maya', 'Louis', 'Nina', 'Samir', 'Jade'];
const known = new Map(existsSync('questions.json') ? JSON.parse(readFileSync('questions.json', 'utf8')).map(q => [q.question.trim(), q.answers]) : []);
const some = a => a[Math.floor(Math.random() * a.length)];

/** A session for a made-up account, from the stand-in for Google in tools/dev.mjs. */
export async function fakeSession(name, server, origin) {
  const secret = randomBytes(32).toString('base64url'), nonce = createHash('sha256').update(secret).digest('base64url');
  const q = new URLSearchParams({ client_id: 'kwiz-dev', redirect_uri: origin, nonce, state: 'x', sub: `robot-${name}` });
  const there = await fetch(`http://localhost:5180/auth?${q}`, { redirect: 'manual' });
  const credential = new URLSearchParams(there.headers.get('location').split('#')[1]).get('id_token');
  const r = await fetch(`${server}/account/signin`, { method: 'POST', headers: { origin }, body: JSON.stringify({ credential, secret }) });
  if (!r.ok) throw new Error(`sign-in ${r.status}`);
  return (await r.json()).token;
}

export function bot(code, name, server, origin, { token = '', quick = false, log = () => {} } = {}) {
  const ws = new WebSocket(server.replace(/^http/, 'ws') + '/ws', { origin });
  let done = '', last = null;
  const act = m => { if (ws.readyState === 1) ws.send(JSON.stringify({ ...m, round: last.round })); };
  ws.on('open', () => ws.send(JSON.stringify(token ? { t: 'queue', token, name } : { t: 'join', code, name })));
  const beat = setInterval(() => { if (ws.readyState === 1) ws.send('{"t":"hb"}'); }, 20_000);
  const ping = setInterval(() => fetch(server + '/health').catch(() => {}), 60_000);
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.t === 'error') { log(name, 'refused:', m.code); ws.close(); return; }
    if (m.t !== 'view') return;
    const v = last = m.view, me = v.you.id;
    const step = `${v.round}/${v.phase}/${v.tie ? v.tie.n : v.phase === 'choice' ? v.masterId : v.ballots.length}`;
    if (step === done) return;
    done = step;
    const wait = f => setTimeout(f, 200 + Math.random() * (quick ? 60 : v.phase === 'question' ? 6000 : 1500));
    if (v.phase === 'choice' && v.masterId === me) wait(() => act({ t: 'choose', theme: some(v.offered), band: some(['facile', 'moyen', 'difficile']) }));
    if (v.phase === 'choice' && v.finale) wait(() => act({ t: 'theme', theme: some(v.offered) }));
    if (v.phase === 'question' && !v.you.watching) wait(() => {
      const right = known.get(v.question.text)?.[0] ?? '', luck = Math.random();
      const text = luck < .45 ? right : luck < .65 && right.length > 5 ? right.slice(0, 2) + right.slice(3)
        : luck < .9 ? some(['Napoléon', 'Paris', '42', 'Johnny Hallyday', 'la baguette']) : '';
      if (v.you.jokersLeft && Math.random() < .25) act({ t: 'joker' });
      act({ t: 'lock', text });
    });
    if (v.phase === 'vote') wait(() => v.ballots.filter(b => b.canVote).forEach(b => act({ t: 'vote', ballot: b.i, yes: Math.random() < .7 })));
    if (v.phase === 'guess' && !v.you.watching) wait(() => act({ t: 'lock', text: String(Math.round(10 ** (1 + Math.random() * 4))) }));
    if (v.phase === 'reveal' || v.phase === 'closest') wait(() => act({ t: 'ready' }));
  });
  ws.on('error', e => log(name, e.message));
  ws.on('close', () => { clearInterval(beat); clearInterval(ping); });
  return { ws, get view() { return last; } };
}

if (process.argv[1]?.endsWith('bots.mjs')) {
  const [code, n = '2', server = 'http://localhost:8080', origin = 'http://localhost:5173'] = process.argv.slice(2);
  if (!code) {
    console.log('Usage: node tools/bots.mjs <code> [how many] [server] [origin]');
    process.exit(1);
  }
  for (let i = 0; i < Number(n); i++) {
    const name = NAMES[i % NAMES.length], token = code === 'public' ? await fakeSession(name, server, origin) : '';
    bot(code.toUpperCase(), name, server, origin, { token, log: console.log });
  }
  console.log(`${n} robots à la table ${code}. Ctrl+C pour les renvoyer.`);
}
