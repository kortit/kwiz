import { CosmosClient } from '@azure/cosmos';
import { createServer, type IncomingMessage } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_TEXT, type Event } from '../../packages/rules/game.ts';
import { clean, MAX_LOOK } from '../../packages/rules/look.ts';
import { Accounts } from './accounts.ts';
import { Hub, type Seat } from './hub.ts';
import { CosmosStore, LocalStore, managedIdentity } from './store.ts';

const env = process.env, port = Number(env.PORT ?? 8080);
const origins = (env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://localhost:4173').split(',');
const store = env.COSMOS_ENDPOINT
  ? new CosmosStore(new CosmosClient({ endpoint: env.COSMOS_ENDPOINT, aadCredentials: managedIdentity() }), env.COSMOS_PREFIX)
  : await LocalStore.open(env.QUESTIONS ?? 'questions.json');
const hub = new Hub(store);
// The stand-in for Google is refused as soon as the real database is in use.
const accounts = new Accounts(store, env.GOOGLE_CLIENT_ID ?? '', env.COSMOS_ENDPOINT ? '' : env.GOOGLE_STANDIN ?? '');

/** Allows `n` uses per `ms`, for each key. */
class Limit {
  private uses = new Map<string, { n: number; end: number }>();
  constructor(private n: number, private ms: number) {}
  ok(key: string) {
    const now = Date.now();
    if (this.uses.size > 5000) for (const [k, u] of this.uses) if (u.end < now) this.uses.delete(k);
    const u = this.uses.get(key);
    if (!u || u.end < now) { this.uses.set(key, { n: 1, end: now + this.ms }); return true; }
    return ++u.n <= this.n;
  }
}
const creates = new Limit(20, 10 * 60_000), joins = new Limit(60, 60_000), connects = new Limit(120, 60_000), signs = new Limit(30, 60_000);
// Azure's front end appends the real address last. Anything before it could be made up.
const address = (q: IncomingMessage) => String(q.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim() || q.socket.remoteAddress || '';

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const lookIn = (m: Record<string, unknown>) => clean(str(m.look, MAX_LOOK));
const tidyName = (s: string) => s.replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16);

async function body(q: IncomingMessage): Promise<Record<string, unknown>> {
  let s = '';
  for await (const part of q.setEncoding('utf8')) if ((s += part).length > 8192) throw new SyntaxError('too long');
  const m = JSON.parse(s);
  return m && typeof m === 'object' ? m : {};
}
/** Sign-in requests. The session travels in the body: a cookie would be blocked, and an address can leak. */
async function account(q: IncomingMessage): Promise<[number, object]> {
  if (!origins.includes(q.headers.origin ?? '')) return [403, {}];
  if (!signs.ok(address(q))) return [429, {}];
  try {
    const m = await body(q), token = str(m.token, 64);
    switch (q.url) {
      case '/account/signin': { const s = await accounts.signIn(str(m.credential, 6000), str(m.secret, 128)); return s ? [200, s] : [401, {}]; }
      case '/account/me': {  // who is signed in here, and their new nickname or animal if they changed it
        const a = await accounts.who(token);
        if (!a) return [401, {}];
        const { name, look = '' } = await accounts.update(a, tidyName(str(m.name, 40)), lookIn(m));
        return [200, { name, look }];
      }
      case '/account/signout': await accounts.signOut(token); return [200, {}];
      case '/account/delete': await accounts.remove(token); return [200, {}];
    }
    return [404, {}];
  } catch (e) {
    if (e instanceof SyntaxError) return [400, {}];
    console.error('account', (e as Error).message);
    return [503, {}];
  }
}

const http = createServer(async (q, r) => {
  const origin = q.headers.origin;
  if (origin && origins.includes(origin)) r.setHeader('Access-Control-Allow-Origin', origin);
  r.setHeader('Vary', 'Origin');
  r.setHeader('Cache-Control', 'no-store');
  if (q.method === 'POST' && q.url?.startsWith('/account/')) {
    const [status, answer] = await account(q);
    r.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
    return;
  }
  if (q.url !== '/health') { r.statusCode = 404; r.end(); return; }
  r.setHeader('Content-Type', 'application/json');
  r.end(JSON.stringify({ ok: true, up: Math.round(process.uptime()) }));
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
http.on('upgrade', (q, socket, head) => {
  const refuse = (s: string) => socket.end(`HTTP/1.1 ${s}\r\nConnection: close\r\n\r\n`);
  if (q.url !== '/ws' || !origins.includes(q.headers.origin ?? '')) return refuse('403 Forbidden');
  if (!connects.ok(address(q))) return refuse('429 Too Many Requests');
  wss.handleUpgrade(q, socket, head, ws => serve(ws, address(q)));
});

function serve(ws: WebSocket, ip: string) {
  let seat: Seat | null = null, busy = false, heard = Date.now();
  const rate = new Limit(60, 5000);
  const error = (code: string) => ws.send(JSON.stringify({ t: 'error', code }));
  const queue = async (token: string, name: string, look: string) => {
    const known = await accounts.who(token);
    if (!known) return 'signin';
    const a = await accounts.update(known, tidyName(name) || known.name || 'Invité', look);
    return ws.readyState === ws.OPEN ? hub.queue(ws, a.id, a.name, a.look) : 'gone';
  };
  const take = (s: Seat | string) => {
    if (typeof s === 'string') error(s);
    else if (ws.readyState !== ws.OPEN) hub.offline(ws, s);
    else seat = s;
  };
  // Browsers say something every 20 s, or every minute in a background tab. Silence means the phone is gone without saying goodbye.
  const watch = setInterval(() => { if (Date.now() - heard > 100_000) ws.terminate(); }, 10_000);
  ws.on('error', () => {});
  ws.on('close', () => { clearInterval(watch); if (seat) hub.offline(ws, seat); seat = null; });
  ws.on('message', async raw => {
    heard = Date.now();
    if (!rate.ok('')) return ws.close(1008, 'too many messages');
    let m: Record<string, unknown>;
    try { m = JSON.parse(String(raw)); } catch { return ws.close(1007, 'bad message'); }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hb') return ws.send('{"t":"hb"}');
    if (!seat) {
      if (busy) return;
      busy = true;
      try {
        const code = str(m.code, 12).toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (m.t === 'create') take(creates.ok(ip) ? hub.create(ws, str(m.name, 40), m.solo === true, lookIn(m)) : 'slow');
        else if (m.t === 'join') take(joins.ok(ip) ? await hub.join(ws, code, str(m.name, 40), lookIn(m)) : 'slow');
        else if (m.t === 'queue') take(joins.ok(ip) ? await queue(str(m.token, 64), str(m.name, 40), lookIn(m)) : 'slow');
        else if (m.t === 'resume') take(joins.ok(ip) ? await hub.resume(ws, code, str(m.token, 64)) : 'slow');
      } catch (e) { console.error('seat', (e as Error).message); error('busy'); } finally { busy = false; }
      return;
    }
    const { live, id } = seat;
    if (m.t === 'again' && live.room.public) {
      const next = hub.again(ws, seat);
      if (next) { seat = null; take(next); }
      return;
    }
    let e: Event | null = null;
    switch (m.t) {
      case 'start': case 'ready': case 'contest': case 'back': case 'again': case 'joker': e = { t: m.t, id }; break;
      case 'configure': e = { t: 'configure', id, options: m.options && typeof m.options === 'object' ? m.options : {} }; break;
      case 'look': e = { t: 'look', id, look: lookIn(m) }; break;
      case 'theme': e = { t: 'theme', id, theme: str(m.theme, 20) }; break;
      case 'choose': e = { t: 'choose', id, theme: str(m.theme, 20), band: str(m.band, 20) as never }; break;
      case 'draft': e = { t: 'draft', id, text: str(m.text, MAX_TEXT) }; break;
      case 'lock': e = { t: 'lock', id, text: str(m.text, MAX_TEXT) }; break;
      case 'vote': e = { t: 'vote', id, ballot: Number(m.ballot), yes: m.yes === true }; break;
      case 'react': hub.react(seat, str(m.kind, 10)); return;
      case 'report': hub.report(seat); return;
      case 'leave': hub.leave(seat); seat = null; return;
    }
    // Late clicks must not land on the next question: the browser says which round it was looking at.
    if (e && (m.round === undefined || m.round === live.room.round)) hub.do(live, e);
  });
}

let stopping = false;
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, async () => {
  if (stopping) return;
  stopping = true;
  http.close();
  await Promise.race([hub.close(), new Promise(r => setTimeout(r, 8000))]);
  setTimeout(() => process.exit(0), 300);
});
setInterval(() => { if (hub.size) console.log(JSON.stringify({ rooms: hub.size, players: hub.players, mb: Math.round(process.memoryUsage().rss / 1e6) })); }, 60_000).unref();
http.listen(port, () => console.log(`kwiz server on ${port}, ${env.COSMOS_ENDPOINT ? 'Cosmos' : 'local questions'}`));
