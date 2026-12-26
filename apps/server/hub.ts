/** Live rooms: who is connected, when the next timer fires, and what gets saved. */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import { apply, BLIP, canReact, GRACE, HOST_AWAY, MAX_PLAYERS, newRoom, REACT_EVERY, REACTIONS, SEAT_HELD, view, type Event, type Reaction, type Room } from '../../packages/rules/game.ts';
import { spare } from '../../packages/rules/look.ts';
import { pickEstimate } from './estimates.ts';
import type { Store } from './store.ts';

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ23456789';  // no vowels, so codes never spell words
const MAX_ROOMS = 400, FORGET = 10 * 60_000;
export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const send = (ws: WebSocket, m: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };

interface Live { room: Room; sockets: Map<string, WebSocket>; timer?: NodeJS.Timeout; saved: string; saving: Promise<void>; reported: Set<string>; reacted: Map<string, number>; next?: Live }
export interface Seat { live: Live; id: string }

export class Hub {
  private rooms = new Map<string, Live>();
  private loading = new Map<string, Promise<Live | null>>();
  constructor(private store: Store) {}
  get size() { return this.rooms.size; }
  get players() { let n = 0; for (const l of this.rooms.values()) n += l.sockets.size; return n; }

  private open(room: Room): Live {
    const live: Live = { room, sockets: new Map(), saved: '', saving: Promise.resolve(), reported: new Set(), reacted: new Map() };
    this.rooms.set(room.code, live);
    return live;
  }

  private async find(code: string): Promise<Live | null> {
    const live = this.rooms.get(code);
    if (live) return live;
    let p = this.loading.get(code);
    if (!p) {
      p = this.store.loadRoom(code).then(room => {
        if (!room) return null;
        // Saved before games were counted in laps: finish with the last round.
        if (!room.due) Object.assign(room, { laps: 1, lap: 1, due: [], finale: false, picks: {}, options: { ...room.options, laps: 0 } });
        // Saved before ties were broken by a question.
        if (!room.winners) Object.assign(room, { tie: null, estimate: null, winners: [] });
        // Saved before players had an animal.
        room.players.forEach((x, i) => { x.look ||= spare(i); });
        // The server restarted or the room was forgotten: nobody is connected yet.
        for (const x of room.players) { x.connected = false; x.offAt = Date.now(); }
        // Rooms saved by an earlier version may be in a phase that no longer exists.
        if (room.tie && room.phase === 'loading') room.deadline = Date.now();
        else if (['loading', 'joker', 'theme', 'band'].includes(room.phase)) { room.phase = 'choice'; room.deadline = Date.now(); }
        return this.rooms.get(code) ?? this.open(room);
      }).finally(() => this.loading.delete(code));
      this.loading.set(code, p);
    }
    return p;
  }

  private code() {
    let code = '';
    do code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    return code;
  }

  create(ws: WebSocket, name: string, solo: boolean, look = ''): Seat | string {
    if (this.rooms.size >= MAX_ROOMS) return 'full';
    const seat = this.sit(ws, this.open(newRoom(this.code(), solo)), name, look);
    if (solo) this.do(seat.live, { t: 'start', id: seat.id });
    return seat;
  }

  async join(ws: WebSocket, code: string, name: string, look = ''): Promise<Seat | string> {
    const live = await this.find(code);
    if (!live || live.room.solo || live.room.public) return 'unknown';
    if (live.room.players.filter(p => !p.left).length >= MAX_PLAYERS) return 'full';
    return this.sit(ws, live, name, look);
  }

  /** The public queue: the oldest table still filling up, or a new one. An account holds one seat at a time. */
  queue(ws: WebSocket, account: string, name: string, look = '', prefer?: Live): Seat | string {
    const all = [...this.rooms.values()].filter(l => l.room.public);
    for (const live of all) {
      const p = live.room.phase !== 'final' && live.room.players.find(x => x.account === account && !x.left);
      if (!p) continue;
      const token = randomBytes(24).toString('base64url');
      p.key = hash(token);
      send(ws, { t: 'seat', code: live.room.code, token });
      return this.back(ws, live, p.id);
    }
    const open = (l?: Live) => !!l && l.room.phase === 'lobby' && l.room.players.length < MAX_PLAYERS
      && l.room.players.some(p => p.connected || Date.now() - p.offAt < BLIP);  // someone reloading the page still counts
    let live = open(prefer) ? prefer : all.find(open);
    if (!live) {
      if (this.rooms.size >= MAX_ROOMS) return 'full';
      live = this.open(newRoom(this.code(), false, true));
    }
    return this.sit(ws, live, name, look, account);
  }

  /** After a public game, whoever wants to go on meets at the same next table. */
  again(ws: WebSocket, seat: Seat): Seat | string | null {
    const { live, id } = seat, p = live.room.players.find(x => x.id === id);
    if (live.room.phase !== 'final' || !p?.account) return null;
    this.leave(seat);
    const next = this.queue(ws, p.account, p.name, p.look, live.next);
    if (typeof next !== 'string') live.next = next.live;
    return next;
  }

  private sit(ws: WebSocket, live: Live, name: string, look: string, account?: string): Seat {
    const token = randomBytes(24).toString('base64url'), id = randomBytes(6).toString('base64url');
    live.sockets.set(id, ws);
    send(ws, { t: 'seat', code: live.room.code, token });
    this.do(live, { t: 'join', id, name, look, key: hash(token), account });
    return { live, id };
  }

  async resume(ws: WebSocket, code: string, token: string): Promise<Seat | string> {
    const live = await this.find(code), key = hash(token), p = live?.room.players.find(x => x.key === key && !x.left);
    if (!live || !p) return 'gone';
    return this.back(ws, live, p.id);
  }

  private back(ws: WebSocket, live: Live, id: string): Seat {
    const old = live.sockets.get(id);
    live.sockets.set(id, ws);
    if (old && old !== ws) old.close(4001, 'opened elsewhere');
    this.do(live, { t: 'online', id });
    return { live, id };
  }

  offline(ws: WebSocket, seat: Seat) {
    if (seat.live.sockets.get(seat.id) !== ws) return;  // already replaced by a newer connection
    seat.live.sockets.delete(seat.id);
    this.do(seat.live, { t: 'offline', id: seat.id });
  }

  leave(seat: Seat) {
    seat.live.sockets.delete(seat.id);
    this.do(seat.live, { t: 'leave', id: seat.id });
  }

  report(seat: Seat) {
    const q = seat.live.room.estimate ?? seat.live.room.question, k = `${seat.id}/${q?.id}`;
    if (!q || seat.live.reported.has(k)) return;
    seat.live.reported.add(k);
    this.store.feedback({ questionId: q.id, kind: 'report', text: q.text }).catch(e => console.error('report', e.message));
  }

  /** Passed on to the others and forgotten: a reaction is not part of the game. */
  react({ live, id }: Seat, kind: string) {
    const now = Date.now();
    // A little slack, as messages sent evenly don't arrive evenly.
    if (!REACTIONS.includes(kind as Reaction) || !canReact(live.room, id) || now - (live.reacted.get(id) ?? 0) < REACT_EVERY / 2) return;
    live.reacted.set(id, now);
    for (const [to, ws] of live.sockets) if (to !== id) send(ws, { t: 'react', id, kind });
  }

  do(live: Live, e: Event) {
    const effects = apply(live.room, e, { now: Date.now(), random: Math.random });
    for (const f of effects) {
      if (f.t === 'pick') {
        const pick = () => this.store.pick(f.theme, f.band, f.exclude);
        pick().catch(() => pick()).catch(err => { console.error('pick', err.message); return null; })
          .then(question => this.do(live, { t: 'question', question }));
      } else if (f.t === 'estimate') void Promise.resolve().then(() => this.do(live, { t: 'estimate', estimate: pickEstimate(f.exclude) }));
      else this.store.feedback({ questionId: f.questionId, kind: 'alias', text: f.text }).catch(err => console.error('alias', err.message));
    }
    if (e.t !== 'draft') this.show(live);
    this.save(live);
    this.schedule(live);
  }

  private show(live: Live) {
    const now = Date.now();
    for (const [id, ws] of live.sockets) send(ws, { t: 'view', view: view(live.room, id, now) });
  }

  private schedule(live: Live) {
    clearTimeout(live.timer);
    const r = live.room, now = Date.now();
    if (!live.sockets.size) {  // an empty room stands still, then leaves memory. Its saved copy lasts 2 hours.
      live.timer = setTimeout(() => { if (!live.sockets.size) this.rooms.delete(r.code); }, FORGET);
      return;
    }
    const host = r.players.find(p => p.id === r.hostId), at: number[] = [];
    if (r.deadline) at.push(r.deadline + (r.phase === 'question' || r.phase === 'guess' ? GRACE : 0));
    if (host && !host.connected && host.offAt + HOST_AWAY + 50 > now) at.push(host.offAt + HOST_AWAY + 50);
    for (const p of r.players) if (!p.connected && !p.left && p.offAt + BLIP + 50 > now) at.push(p.offAt + BLIP + 50);
    if (r.public && r.phase === 'lobby') for (const p of r.players) if (!p.connected) at.push(p.offAt + SEAT_HELD + 50);
    if (at.length) live.timer = setTimeout(() => this.do(live, { t: 'tick' }), Math.max(20, Math.min(...at) - now + 5));
  }

  /** Saves when the phase or the seats change, not on every keystroke. */
  private save(live: Live, force = false) {
    const r = live.room, mark = [r.phase, r.round, r.hostId, r.ballots.length, ...r.players.map(p => p.id + p.left + p.look)].join();
    if (mark === live.saved && !force) return live.saving;
    live.saved = mark;
    return live.saving = live.saving.then(() => this.store.saveRoom(r)).catch(e => console.error('save', e.message));
  }

  /** The server is about to stop: save everything and let browsers reconnect to its successor. */
  async close() {
    await Promise.all([...this.rooms.values()].map(l => { clearTimeout(l.timer); return this.save(l, true); }));
    for (const l of this.rooms.values()) for (const ws of l.sockets.values()) ws.close(1012, 'restarting');
  }
}
