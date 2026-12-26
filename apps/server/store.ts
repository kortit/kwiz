/** Where questions and saved rooms live: Cosmos DB online, a local file and memory during development. */
import { CosmosClient, type Container } from '@azure/cosmos';
import { readFile } from 'node:fs/promises';
import { BANDS, bandOf, type Band, type Question, type Room } from '../../packages/rules/game.ts';
import { themesOf } from '../../packages/rules/themes.ts';
import type { Account, Session } from './accounts.ts';

export interface Feedback { questionId: string; kind: 'report' | 'alias'; text: string }
export interface Store {
  pick(theme: string, band: Band, exclude: string[]): Promise<Question | null>;
  saveRoom(room: Room): Promise<void>;
  loadRoom(code: string): Promise<Room | null>;
  feedback(f: Feedback): Promise<void>;
  loadAccount(id: string): Promise<Account | null>;
  saveAccount(a: Account): Promise<void>;
  dropAccount(id: string): Promise<void>;
  loadSession(id: string): Promise<Session | null>;
  saveSession(id: string, s: Session): Promise<void>;
  dropSession(id: string): Promise<void>;
}

interface Row { id: string; q: string; a: string[]; d: number }
const toQuestion = (r: Row): Question => ({ id: r.id, text: r.q, answers: r.a, difficulty: r.d });
export const slot = (theme: string, band: Band) => `${theme}|${band}`;

const ROOM_TTL = 2 * 3600, SESSION_TTL = 30 * 86400;
const drop = (c: Container, id: string) => c.item(id, id).delete().then(() => {}, e => { if (e.code !== 404) throw e; });

export class CosmosStore implements Store {
  private questions: Container;
  private rooms: Container;
  private notes: Container;
  private accounts: Container;
  private sessions: Container;

  /** `prefix` gives staging its own containers. The questions are the same for everyone. */
  constructor(client: CosmosClient, prefix = '') {
    const db = client.database('kwiz');
    this.questions = db.container('questions');
    this.rooms = db.container(`${prefix}rooms`);
    this.notes = db.container(`${prefix}feedback`);
    this.accounts = db.container(`${prefix}players`);
    this.sessions = db.container(`${prefix}sessions`);
  }

  async pick(theme: string, band: Band, exclude: string[]) {
    // Each question carries a fixed random number: start somewhere and take the next few.
    const from = async (s: string, start: number) => {
      const { resources, requestCharge } = await this.questions.items.query<Row>({
        query: 'SELECT TOP 10 c.id, c.q, c.a, c.d FROM c WHERE ARRAY_CONTAINS(c.slots, @s) AND c.rnd >= @r AND c.hidden = false ORDER BY c.rnd',
        parameters: [{ name: '@s', value: s }, { name: '@r', value: start }],
      }).fetchAll();
      console.log(JSON.stringify({ pick: s, found: resources.length, ru: Math.round(requestCharge) }));
      const ok = resources.filter(x => !exclude.includes(x.id));
      return ok.length ? toQuestion(ok[Math.floor(Math.random() * ok.length)]) : null;
    };
    for (const b of [band, ...BANDS.filter(x => x !== band)]) {
      const found = (await from(slot(theme, b), Math.random())) ?? (await from(slot(theme, b), 0));
      if (found) return found;
    }
    return null;
  }
  async saveRoom(room: Room) { await this.rooms.items.upsert({ id: room.code, room, ttl: ROOM_TTL }); }
  async loadRoom(code: string) { return (await this.rooms.item(code, code).read<{ room: Room }>()).resource?.room ?? null; }
  async feedback(f: Feedback) { await this.notes.items.create({ ...f, at: new Date().toISOString() }); }
  async loadAccount(id: string) {
    const r = (await this.accounts.item(id, id).read<Account>()).resource;
    return r ? { id: r.id, name: r.name, look: r.look, since: r.since } : null;
  }
  async saveAccount(a: Account) { await this.accounts.items.upsert(a); }
  dropAccount(id: string) { return drop(this.accounts, id); }
  async loadSession(id: string) { return (await this.sessions.item(id, id).read<Session>()).resource ?? null; }
  async saveSession(id: string, s: Session) { await this.sessions.items.upsert({ id, ...s, ttl: SESSION_TTL }); }
  dropSession(id: string) { return drop(this.sessions, id); }
}

/** A short-lived token from the app's own Azure identity, so there is no database key to keep. */
export function managedIdentity() {
  return {
    async getToken(scopes: string | string[]) {
      const resource = [scopes].flat()[0].replace(/\/\.default$/, ''), e = process.env;
      const r = await fetch(`${e.IDENTITY_ENDPOINT}?api-version=2019-08-01&resource=${encodeURIComponent(resource)}&client_id=${e.AZURE_CLIENT_ID}`,
        { headers: { 'X-IDENTITY-HEADER': e.IDENTITY_HEADER ?? '' } });
      if (!r.ok) throw new Error(`identity ${r.status} ${(await r.text()).slice(0, 200)}`);
      const t = await r.json() as { access_token: string; expires_on: string };
      return { token: t.access_token, expiresOnTimestamp: Number(t.expires_on) * 1000 };
    },
  };
}

interface Raw { question: string; answers: string[]; difficulty: number; tags?: string[] }
/** Cleans the original file: drops the former studio's in-jokes, duplicates and empty entries. */
export function prepare(raw: Raw[]) {
  const seen = new Set<string>(), out: (Row & { themes: string[]; slots: string[]; band: Band })[] = [];
  raw.forEach((x, i) => {
    const q = x.question.trim(), a = [...new Set((x.answers ?? []).map(s => s.trim()).filter(Boolean))], tags = x.tags ?? [];
    if (!q || !a.length || tags.includes('motion twin') || seen.has(q)) return;
    seen.add(q);
    const band = bandOf(x.difficulty), themes = themesOf(tags);
    out.push({ id: String(i), q, a, d: x.difficulty, band, themes, slots: themes.map(t => slot(t, band)) });
  });
  return out;
}

export class LocalStore implements Store {
  private rooms = new Map<string, string>();
  private bySlot: Map<string, Row[]>;
  notes: Feedback[] = [];
  private accounts = new Map<string, Account>();
  private sessions = new Map<string, Session>();

  constructor(raw: Raw[]) {
    this.bySlot = new Map();
    for (const r of prepare(raw)) for (const s of r.slots) this.bySlot.set(s, [...(this.bySlot.get(s) ?? []), r]);
  }
  static async open(file: string) { return new LocalStore(JSON.parse(await readFile(file, 'utf8'))); }
  async pick(theme: string, band: Band, exclude: string[]) {
    for (const b of [band, ...BANDS.filter(x => x !== band)]) {
      const rows = (this.bySlot.get(slot(theme, b)) ?? []).filter(r => !exclude.includes(r.id));
      if (rows.length) return toQuestion(rows[Math.floor(Math.random() * rows.length)]);
    }
    return null;
  }
  async saveRoom(room: Room) { this.rooms.set(room.code, JSON.stringify(room)); }
  async loadRoom(code: string) { const s = this.rooms.get(code); return s ? JSON.parse(s) as Room : null; }
  async feedback(f: Feedback) { this.notes.push(f); }
  async loadAccount(id: string) { return this.accounts.get(id) ?? null; }
  async saveAccount(a: Account) { this.accounts.set(a.id, a); }
  async dropAccount(id: string) { this.accounts.delete(id); }
  async loadSession(id: string) { return this.sessions.get(id) ?? null; }
  async saveSession(id: string, s: Session) { this.sessions.set(id, s); }
  async dropSession(id: string) { this.sessions.delete(id); }
}
