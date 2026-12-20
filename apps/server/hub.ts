/** Live rooms: who is connected, when the next timer fires, and what gets saved. */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import { apply, BLIP, GRACE, HOST_AWAY, MAX_PLAYERS, newRoom, view, type Event, type Room } from '../../packages/rules/game.ts';
import type { Store } from './store.ts';

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ23456789';  // no vowels, so codes never spell words
const MAX_ROOMS = 400, FORGET = 10 * 60_000;
export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const send = (ws: WebSocket, m: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };

interface Live { room: Room; sockets: Map<string, WebSocket>; timer?: NodeJS.Timeout; saved: string; saving: Promise<void>; reported: Set<string> }
export interface Seat { live: Live; id: string }

export class Hub {
  private rooms = new Map<string, Live>();
  private loading = new Map<string, Promise<Live | null>>();
  constructor(private store: Store) {}
  get size() { return this.rooms.size; }
  get players() { let n = 0; for (const l of this.rooms.values()) n += l.sockets.size; return n; }

  private open(room: Room): Live {
    const live: Live = { room, sockets: new Map(), saved: '', saving: Promise.resolve(), reported: new Set() };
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
        // The server restarted or the room was forgotten: nobody is connected yet.
        for (const x of room.players) { x.connected = false; x.offAt = Date.now(); }
        if (room.phase === 'loading') { room.phase = 'band'; room.deadline = Date.now(); }
        return this.rooms.get(code) ?? this.open(room);
      }).finally(() => this.loading.delete(code));
      this.loading.set(code, p);
    }
    return p;
  }

  create(ws: WebSocket, name: string, solo: boolean): Seat | string {
    if (this.rooms.size >= MAX_ROOMS) return 'full';
    let code = '';
    do code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    const seat = this.sit(ws, this.open(newRoom(code, solo)), name);
    if (solo) this.do(seat.live, { t: 'start', id: seat.id });
    return seat;
  }

  async join(ws: WebSocket, code: string, name: string): Promise<Seat | string> {
    const live = await this.find(code);
    if (!live || live.room.solo) return 'unknown';
    if (live.room.players.filter(p => !p.left).length >= MAX_PLAYERS) return 'full';
    return this.sit(ws, live, name);
  }

  private sit(ws: WebSocket, live: Live, name: string): Seat {
    const token = randomBytes(24).toString('base64url'), id = randomBytes(6).toString('base64url');
    live.sockets.set(id, ws);
    send(ws, { t: 'seat', code: live.room.code, token });
    this.do(live, { t: 'join', id, name, key: hash(token) });
    return { live, id };
  }

  async resume(ws: WebSocket, code: string, token: string): Promise<Seat | string> {
    const live = await this.find(code), key = hash(token), p = live?.room.players.find(x => x.key === key && !x.left);
    if (!live || !p) return 'gone';
    const old = live.sockets.get(p.id);
    live.sockets.set(p.id, ws);
    if (old && old !== ws) old.close(4001, 'opened elsewhere');
    this.do(live, { t: 'online', id: p.id });
    return { live, id: p.id };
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
    const q = seat.live.room.question, k = `${seat.id}/${q?.id}`;
    if (!q || seat.live.reported.has(k)) return;
    seat.live.reported.add(k);
    this.store.feedback({ questionId: q.id, kind: 'report', text: q.text }).catch(e => console.error('report', e.message));
  }

  do(live: Live, e: Event) {
    const effects = apply(live.room, e, { now: Date.now(), random: Math.random });
    for (const f of effects) {
      if (f.t === 'pick') {
        const pick = () => this.store.pick(f.theme, f.band, f.exclude);
        pick().catch(() => pick()).catch(err => { console.error('pick', err.message); return null; })
          .then(question => this.do(live, { t: 'question', question }));
      } else this.store.feedback({ questionId: f.questionId, kind: 'alias', text: f.text }).catch(err => console.error('alias', err.message));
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
    if (r.deadline) at.push(r.deadline + (r.phase === 'question' ? GRACE : 0));
    if (host && !host.connected && host.offAt + HOST_AWAY + 50 > now) at.push(host.offAt + HOST_AWAY + 50);
    for (const p of r.players) if (!p.connected && !p.left && p.offAt + BLIP + 50 > now) at.push(p.offAt + BLIP + 50);
    if (at.length) live.timer = setTimeout(() => this.do(live, { t: 'tick' }), Math.max(20, Math.min(...at) - now + 5));
  }

  /** Saves when the phase or the seats change, not on every keystroke. */
  private save(live: Live, force = false) {
    const r = live.room, mark = [r.phase, r.round, r.hostId, r.ballots.length, ...r.players.map(p => p.id + p.left)].join();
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
