/**
 * The rules of a game, with no network, storage or clock inside.
 * `apply` changes the room for one event and returns what the server must do next.
 */
import * as looks from './look.ts';
import { match, normalize } from './match.ts';
import { THEMES } from './themes.ts';

export type Band = 'facile' | 'moyen' | 'difficile';
export type Mode = 'vote' | 'auto' | 'arbitre';
export type Phase = 'lobby' | 'choice' | 'loading' | 'question' | 'vote' | 'reveal' | 'guess' | 'closest' | 'final';
export interface Question { id: string; text: string; answers: string[]; difficulty: number }
/** A tie-break question: the closest number wins. */
export interface Estimate { id: string; text: string; answer: number; unit: string }
/** `laps`: how many times each player chooses. 0 lets the size of the table decide. */
export interface Options { laps: number; seconds: number; mode: Mode; jokers: boolean; themes: string[] }
export interface Player {
  id: string; name: string; look: string; key: string; connected: boolean; offAt: number; left: boolean;
  watching: boolean; late: boolean;
  score: number; correct: number; weight: number; jokers: number; contests: number;
  /** Public tables only: whose account it is, and how many questions in a row went by without a sign of life. */
  account?: string; missed?: number;
}
export type Verdict = 'ok' | 'wrong' | 'none' | 'pending';
/** `bonus`: what the joker brought, already counted in `gain`. */
export interface Entry { text: string; locked: boolean; joker: boolean; verdict: Verdict; gain: number; bonus: number; rare: boolean; voted: boolean }
export interface Ballot { text: string; pids: string[]; votes: Record<string, boolean>; result: boolean | null }
export interface Room {
  code: string; solo: boolean; public?: boolean; hostId: string; phase: Phase; deadline: number; options: Options; players: Player[];
  /** `due`: who still has to choose in this lap. `finale`: the last round, where the whole table votes in `picks`. */
  laps: number; lap: number; due: string[]; finale: boolean; picks: Record<string, string>;
  round: number; masterId: string; offered: string[]; theme: string; band: Band; used: string[];
  question: Question | null; entries: Record<string, Entry>; ballots: Ballot[]; ready: string[];
  /** A tie for first place: which question we are at, who can still win, and who was closest. */
  tie: { n: number; pids: string[]; closest: string[] } | null;
  estimate: Estimate | null;
  /** Set when a tie for first place was settled, or shared. */
  winners: string[];
}
export type Event =
  | { t: 'join'; id: string; name: string; look?: string; key: string; account?: string }
  | { t: 'look'; id: string; look: string }
  | { t: 'online' | 'offline' | 'leave' | 'back' | 'start' | 'ready' | 'contest' | 'again' | 'joker'; id: string }
  | { t: 'configure'; id: string; options: Partial<Options> }
  | { t: 'choose'; id: string; theme: string; band: Band }
  | { t: 'theme'; id: string; theme: string }
  | { t: 'draft'; id: string; text: string }
  | { t: 'lock'; id: string; text: string }
  | { t: 'vote'; id: string; ballot: number; yes: boolean }
  | { t: 'question'; question: Question | null }
  | { t: 'estimate'; estimate: Estimate | null }
  | { t: 'tick' };
export type Effect = { t: 'pick'; theme: string; band: Band; exclude: string[] } | { t: 'estimate'; exclude: string[] } | { t: 'alias'; questionId: string; text: string };
export interface Ctx { now: number; random: () => number }

export const MAX_PLAYERS = 12, MIN_PUBLIC = 3, MAX_JOKERS = 2, MAX_CONTESTS = 2, MAX_TEXT = 80, MAX_LAPS = 5;
/** A joker pays by the share of opponents who fail, if you are right yourself, so it is worth the same at any table. */
export const JOKER_MIN = 2, JOKER_MAX = 6;
export function jokerBonus(failed: number, opponents: number) {
  if (!failed || failed * 2 < opponents) return 0;
  if (opponents === 1) return JOKER_MIN;  // a single failure is not a feat
  return failed === opponents ? JOKER_MAX : failed * 4 >= opponents * 3 ? 4 : JOKER_MIN;
}
/** Small reactions to send while waiting for the others. */
export const REACTIONS = ['sante', 'rire', 'hmm', 'vite'] as const;
export type Reaction = (typeof REACTIONS)[number];
/** One reaction at most in this many ms, per player. */
export const REACT_EVERY = 700;
export const BANDS: Band[] = ['facile', 'moyen', 'difficile'];
export const bandOf = (d: number): Band => (d < 55 ? 'facile' : d < 85 ? 'moyen' : 'difficile');
export const pointsFor = (d: number) => 1 + Math.floor(d / 25);
/** The last round: points count double, but not what a joker brings. */
export const FINALE = 2;
const SOLO_ROUNDS = 10;
/** Everyone chooses equally often, in a game of about ten rounds. */
export const lapsFor = (players: number) => Math.min(MAX_LAPS, Math.max(1, Math.round(9 / Math.max(1, players))));
/** Answers still in flight when the clock hits zero are accepted for this long. */
export const GRACE = 600;
export const HOST_AWAY = 30_000;
/** A reload or a lost signal shorter than this does not count as being away. */
export const BLIP = 8_000;
/** A public table doesn't keep a seat longer than this before the game starts. */
export const SEAT_HELD = 60_000;
const COUNTDOWN = 30_000, COUNTDOWN_FULL = 5_000, MAX_MISSED = 2;
const TIME = { choice: 15_000, away: 3_000, vote: 15_000, reveal: 14_000, guess: 30_000 };
/** After this many tie-break questions, the players still tied share the win. */
export const MAX_TIES = 3;

export const newRoom = (code: string, solo = false, open = false): Room => ({
  code, solo, public: open, hostId: '', phase: 'lobby', deadline: 0,
  options: { laps: 0, seconds: 30, mode: 'vote', jokers: true, themes: Object.keys(THEMES) },
  players: [], laps: 1, lap: 0, due: [], finale: false, picks: {}, round: 0, masterId: '', offered: [], theme: '', band: 'moyen', used: [],
  question: null, entries: {}, ballots: [], ready: [], tie: null, estimate: null, winners: [],
});

const find = (r: Room, id: string) => r.players.find(p => p.id === id && !p.left);
/** Players taking part in the current round. */
const playing = (r: Room) => r.players.filter(p => !p.left && !p.watching);
/** Strangers shouldn't wait for someone who went away without closing the page. */
const idle = (r: Room, p: Player) => !!r.public && (p.missed ?? 0) >= MAX_MISSED;
const present = (p: Player, c: Ctx) => p.connected || (!p.left && c.now - p.offAt < BLIP);

function shuffled<T>(a: T[], c: Ctx): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(c.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function cleanName(r: Room, raw: string) {
  const name = raw.replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Invité';
  let out = name, n = 2;
  while (r.players.some(p => !p.left && p.name.toLowerCase() === out.toLowerCase())) out = `${name.slice(0, 13)} ${n++}`;
  return out;
}

/** The animal they chose, or one nobody has here. */
function lookOf(r: Room, raw = '') {
  let i = 0;
  while (i < MAX_PLAYERS && r.players.some(p => !p.left && p.look === looks.spare(i))) i++;
  return looks.clean(raw) || looks.spare(i);
}

function passHost(r: Room) {
  const next = r.players.find(p => !p.left && p.connected && p.id !== r.hostId);
  if (next) r.hostId = next.id;
}

const lapsOf = (r: Room) => (r.solo ? SOLO_ROUNDS : r.options.laps || lapsFor(r.players.filter(p => !p.left).length));

function begin(r: Room, c: Ctx): Effect[] {
  Object.assign(r, { laps: lapsOf(r), lap: 0, due: [], finale: false, round: 0, tie: null, estimate: null, winners: [] });
  return nextRound(r, c);
}

/** How many rounds the game will have, as far as we can tell: it changes when players come and go. */
function total(r: Room) {
  const here = r.players.filter(p => !p.left && !idle(r, p)), last = r.solo ? 0 : 1;
  if (r.phase === 'lobby') return lapsOf(r) * here.length + last;
  if (r.phase === 'final' || r.finale) return r.round;
  return r.round + here.filter(p => r.due.includes(p.id)).length + (r.laps - r.lap) * here.length + last;
}

/**
 * Who chooses next. In each lap every player chooses once. Someone away is passed over and chooses
 * later in the lap if they come back. Returns null when all laps are done.
 */
function nextMaster(r: Room, c: Ctx): Player | null {
  for (;;) {
    const due = playing(r).filter(p => r.due.includes(p.id));
    const p = due.find(x => x.connected) ?? due.find(x => present(x, c));
    if (p) { r.due = r.due.filter(id => id !== p.id); return p; }
    if (r.lap >= r.laps) return null;
    r.lap++;
    r.due = r.players.filter(x => !x.left).map(x => x.id);
  }
}

const blank = (): Entry => ({ text: '', locked: false, joker: false, verdict: 'none', gain: 0, bonus: 0, rare: false, voted: false });

function finish(r: Room, winners: string[] = []): Effect[] {
  Object.assign(r, { phase: 'final', deadline: 0, tie: null, winners });
  return [];
}

/** Still at the table, or gone for less than a minute. */
const around = (r: Room, id: string, c: Ctx) => {
  const p = find(r, id);
  return !!p && !p.watching && (p.connected || c.now - p.offAt < SEAT_HELD);
};

/** The game is over, unless first place is tied. */
function settleFirst(r: Room, c: Ctx): Effect[] {
  const ranked = r.players.filter(p => !p.late), top = Math.max(...ranked.map(p => p.score));
  const first = ranked.filter(p => p.score === top);
  if (r.solo || first.length < 2) return finish(r);
  return breakTie(r, c, first.map(p => p.id));
}

/** Another question for the players still tied, unless only one is left at the table. */
function breakTie(r: Room, c: Ctx, tied: string[]): Effect[] {
  const pids = tied.filter(id => around(r, id, c)), n = (r.tie?.n ?? 0) + 1;
  if (pids.length < 2) return finish(r, pids);
  if (n > MAX_TIES) return finish(r, pids);
  r.entries = {}; r.ballots = []; r.ready = []; r.question = null; r.estimate = null;
  // Everyone may guess, but only the tied players can win.
  for (const p of playing(r)) r.entries[p.id] = blank();
  r.tie = { n, pids, closest: [] };
  r.phase = 'loading'; r.deadline = 0;
  return [{ t: 'estimate', exclude: r.used }];
}

/** What a player typed, as a number: 1 000, 1.000 and 1000 are the same, and 37,9 is 37.9. */
export function toNumber(s: string): number | null {
  const t = s.replace(/[\s\u00a0\u202f']/g, '');
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replaceAll('.', ''));
  return t.length <= 15 && /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : null;
}

const gap = (r: Room, id: string) => {
  const x = toNumber(r.entries[id]?.text ?? '');
  // Rounded, so that 37.8 and 38 are equally far from 37.9.
  return x === null ? Infinity : Math.round(Math.abs(x - r.estimate!.answer) * 1000) / 1000;
};

function endGuess(r: Room, c: Ctx) {
  for (const e of Object.values(r.entries)) e.locked = true;
  const here = r.tie!.pids.filter(id => find(r, id)), best = Math.min(...here.map(id => gap(r, id)));
  r.tie!.closest = here.filter(id => gap(r, id) === best);
  r.phase = 'closest'; r.ready = []; r.deadline = c.now + TIME.reveal;
}

function nextRound(r: Room, c: Ctx): Effect[] {
  for (const p of r.players) if (!p.left) p.watching = idle(r, p);
  r.entries = {}; r.ballots = []; r.ready = []; r.question = null; r.picks = {};
  const alone = r.public && playing(r).filter(p => p.connected || c.now - p.offAt < SEAT_HELD).length < 2;
  const master = alone || r.finale ? null : nextMaster(r, c);
  if (r.finale && !alone) return settleFirst(r, c);
  if (alone || (!master && r.solo) || !playing(r).length) return finish(r);
  r.finale = !master;
  r.masterId = master?.id ?? '';
  r.round++;
  for (const p of playing(r)) r.entries[p.id] = blank();
  const fresh = r.options.themes.filter(t => !r.offered.includes(t)), stale = r.options.themes.filter(t => r.offered.includes(t));
  r.offered = [...shuffled(fresh, c), ...shuffled(stale, c)].slice(0, 3);
  r.phase = 'choice';
  r.deadline = c.now + (r.finale || master?.connected ? TIME.choice : TIME.away);
  return [];
}

function choose(r: Room, theme: string, band: Band): Effect[] {
  r.theme = theme; r.band = band; r.phase = 'loading'; r.deadline = 0;
  return [{ t: 'pick', theme, band, exclude: r.used }];
}

/** The finale's theme is the one with the most votes. A tie, or no vote at all, is left to chance. */
function closePoll(r: Room, c: Ctx): Effect[] {
  const votes = (t: string) => Object.values(r.picks).filter(x => x === t).length;
  const most = Math.max(...r.offered.map(votes)), best = r.offered.filter(t => votes(t) === most);
  return choose(r, best[Math.floor(c.random() * best.length)], 'moyen');
}

function settle(r: Room) {
  const points = pointsFor(r.question!.difficulty), all = Object.values(r.entries);
  const right = all.filter(e => e.verdict === 'ok').length;
  // Someone who left or lost their connection before answering is no prize.
  const failed = r.players.filter(p => !p.left && r.entries[p.id] && r.entries[p.id].verdict !== 'ok' && (p.connected || r.entries[p.id].text.trim())).length;
  for (const e of all) {
    e.rare = e.verdict === 'ok' && right === 1 && all.length >= 3;
    e.bonus = e.joker && e.verdict === 'ok' ? jokerBonus(failed, failed + right - 1) : 0;
    e.gain = e.verdict === 'ok' ? (points + (e.rare ? 1 : 0)) * (r.finale ? FINALE : 1) + e.bonus : 0;
  }
}

function reveal(r: Room, c: Ctx) {
  settle(r);
  r.phase = 'reveal'; r.ready = []; r.deadline = c.now + TIME.reveal;
}

/** Who may judge a ballot: everyone who didn't write that answer, or the host alone in "arbitre" mode. */
export function voters(r: Room, b: Ballot): Player[] {
  const others = playing(r).filter(p => !b.pids.includes(p.id));
  const host = others.filter(p => p.id === r.hostId);
  return r.options.mode === 'arbitre' && host.length ? host : others;
}

function openVote(r: Room, c: Ctx): Effect[] {
  r.phase = 'vote'; r.deadline = c.now + TIME.vote;
  return closeVote(r, c, false);
}

function endQuestion(r: Room, c: Ctx): Effect[] {
  const groups = new Map<string, Ballot>();
  for (const p of playing(r)) {
    const e = r.entries[p.id];
    if (!e) continue;
    p.missed = e.locked || e.text.trim() ? 0 : (p.missed ?? 0) + 1;
    e.locked = true;
    if (!e.text.trim()) { e.verdict = 'none'; continue; }
    const m = match(e.text, r.question!.answers);
    if (m === 'ok' || m === 'wrong') e.verdict = m;
    else if (r.options.mode === 'auto') e.verdict = m === 'typo' ? 'ok' : 'wrong';
    else {
      e.verdict = 'pending'; e.voted = true;
      const k = normalize(e.text), b = groups.get(k) ?? { text: e.text.trim(), pids: [], votes: {}, result: null };
      b.pids.push(p.id);
      groups.set(k, b);
    }
  }
  r.ballots = [...groups.values()];
  if (r.ballots.length) return openVote(r, c);
  reveal(r, c);
  return [];
}

function closeVote(r: Room, c: Ctx, force: boolean): Effect[] {
  const open = r.ballots.filter(b => b.result === null);
  if (!force && open.some(b => voters(r, b).some(p => present(p, c) && !(p.id in b.votes)))) return [];
  const out: Effect[] = [];
  for (const b of open) {
    const v = Object.values(b.votes), yes = v.filter(Boolean).length;
    b.result = yes * 2 >= v.length;  // a tie accepts the answer
    for (const id of b.pids) if (r.entries[id]) r.entries[id].verdict = b.result ? 'ok' : 'wrong';
    if (b.result && yes) out.push({ t: 'alias', questionId: r.question!.id, text: b.text });
  }
  reveal(r, c);
  return out;
}

function endReveal(r: Room, c: Ctx): Effect[] {
  if (r.ballots.some(b => b.result === null)) return openVote(r, c);
  for (const p of r.players) {
    const e = r.entries[p.id];
    if (!e) continue;
    p.score += e.gain;
    if (e.verdict === 'ok') { p.correct++; p.weight += r.question!.difficulty; }
  }
  return nextRound(r, c);
}

/** Moves on as soon as everyone present has done their part. */
function advance(r: Room, c: Ctx): Effect[] {
  const p = playing(r).filter(x => present(x, c));
  if (!p.length) return [];
  if (r.phase === 'choice' && r.finale && p.every(x => x.id in r.picks)) return closePoll(r, c);
  if (r.phase === 'question' && p.every(x => r.entries[x.id]?.locked)) return endQuestion(r, c);
  if (r.phase === 'guess' && p.every(x => r.entries[x.id]?.locked)) { endGuess(r, c); return []; }
  if (r.phase === 'closest' && p.every(x => r.ready.includes(x.id))) return breakTie(r, c, r.tie!.closest);
  if (r.phase === 'vote') return closeVote(r, c, false);
  if (r.phase === 'reveal' && p.every(x => r.ready.includes(x.id))) return endReveal(r, c);
  return [];
}

function timeout(r: Room, c: Ctx): Effect[] {
  switch (r.phase) {
    case 'choice':
      if (r.finale) return closePoll(r, c);
      return choose(r, r.offered[Math.floor(c.random() * r.offered.length)], BANDS[Math.floor(c.random() * BANDS.length)]);
    case 'question': return endQuestion(r, c);
    case 'vote': return closeVote(r, c, true);
    case 'reveal': return endReveal(r, c);
    case 'guess': endGuess(r, c); return [];
    case 'closest': return breakTie(r, c, r.tie!.closest);
    case 'loading':  // the server restarted while looking for a tie-break question
      r.deadline = 0;
      return r.tie ? [{ t: 'estimate', exclude: r.used }] : [];
    case 'lobby':
      r.deadline = 0;
      if (!r.public) return [];
      r.players = r.players.filter(p => present(p, c));
      return r.players.length >= MIN_PUBLIC ? begin(r, c) : [];
    default: r.deadline = 0; return [];
  }
}

export function cleanOptions(o: Partial<Options>, old: Options): Options {
  const n = (v: unknown, min: number, max: number, d: number) => (Number.isInteger(v) ? Math.min(max, Math.max(min, v as number)) : d);
  const themes = Array.isArray(o.themes) ? [...new Set(o.themes.filter(t => typeof t === 'string' && Object.hasOwn(THEMES, t)))] : old.themes;
  return {
    laps: n(o.laps, 0, MAX_LAPS, old.laps),
    seconds: n(o.seconds, 15, 60, old.seconds),
    mode: o.mode === 'vote' || o.mode === 'auto' || o.mode === 'arbitre' ? o.mode : old.mode,
    jokers: typeof o.jokers === 'boolean' ? o.jokers : old.jokers,
    themes: themes.length >= 3 ? themes : old.themes,
  };
}

/** A public table has no host: it starts by itself, once enough players are there. */
function countdown(r: Room, c: Ctx) {
  r.players = r.players.filter(p => p.connected || c.now - p.offAt < SEAT_HELD);
  const n = r.players.filter(p => present(p, c)).length;
  if (n < MIN_PUBLIC) r.deadline = 0;
  else r.deadline = Math.min(r.deadline || Infinity, c.now + (n >= MAX_PLAYERS ? COUNTDOWN_FULL : COUNTDOWN));
}

export function apply(r: Room, e: Event, c: Ctx): Effect[] {
  const effects = step(r, e, c);
  if (r.public && r.phase === 'lobby') countdown(r, c);
  return effects;
}

function step(r: Room, e: Event, c: Ctx): Effect[] {
  if (e.t === 'tick') {
    const host = r.players.find(p => p.id === r.hostId);
    if (!host || host.left || (!host.connected && c.now - host.offAt > HOST_AWAY)) passHost(r);
    return r.deadline && c.now >= r.deadline + (r.phase === 'question' || r.phase === 'guess' ? GRACE : 0) ? timeout(r, c) : advance(r, c);
  }
  if (e.t === 'estimate') {
    if (r.phase !== 'loading' || !r.tie) return [];
    if (!e.estimate) return finish(r, r.tie.pids);  // nothing to decide with: they share the win
    r.estimate = e.estimate;
    r.used.push(e.estimate.id);
    r.phase = 'guess';
    r.deadline = c.now + TIME.guess;
    return [];
  }
  if (e.t === 'question') {
    if (r.phase !== 'loading' || r.tie) return [];
    // No question could be found: give the round back rather than lose it.
    if (!e.question) {
      r.round--;
      if (r.finale) r.finale = false; else r.due.unshift(r.masterId);
      return nextRound(r, c);
    }
    r.question = e.question;
    r.used.push(e.question.id);
    r.phase = 'question';
    r.deadline = c.now + r.options.seconds * 1000;
    return [];
  }
  if (e.t === 'join') {
    if (find(r, e.id) || r.players.filter(p => !p.left).length >= MAX_PLAYERS) return [];
    const started = r.phase !== 'lobby';
    r.players.push({
      id: e.id, name: cleanName(r, e.name), look: lookOf(r, e.look), key: e.key, connected: true, offAt: 0, left: false,
      watching: started, late: started && r.phase !== 'final', score: 0, correct: 0, weight: 0, jokers: 0, contests: 0,
      account: e.account, missed: 0,
    });
    r.hostId ||= e.id;
    return [];
  }
  const p = find(r, e.id);
  if (!p) return [];
  const entry = r.entries[p.id], host = r.hostId === p.id && !r.public;
  if (e.t !== 'online' && e.t !== 'offline' && e.t !== 'leave') p.missed = 0;
  switch (e.t) {
    case 'online':
      // A room nobody was watching stands still: give the first person back a moment.
      if (!r.players.some(x => x.connected) && r.deadline) r.deadline = Math.max(r.deadline, c.now + 8000);
      p.connected = true; p.offAt = 0;
      return [];
    case 'offline':
      p.connected = false; p.offAt = c.now;
      return advance(r, c);
    case 'leave':
      p.left = true; p.connected = false;
      if (r.hostId === p.id) passHost(r);
      if (r.phase === 'lobby') r.players = r.players.filter(x => x !== p);
      if (r.masterId === p.id && r.phase === 'choice') r.deadline = Math.min(r.deadline, c.now + TIME.away);
      return advance(r, c);
    case 'back': return [];  // signs of life are noted above; the next round counts this player in
    case 'look':
      if (r.phase === 'lobby') p.look = looks.clean(e.look) || p.look;
      return [];
    case 'configure':
      if (host && r.phase === 'lobby') r.options = cleanOptions(e.options, r.options);
      return [];
    case 'start':
      return host && r.phase === 'lobby' && (r.solo || r.players.filter(x => x.connected).length >= 2) ? begin(r, c) : [];
    case 'theme':  // a vote in the finale
      if (r.phase !== 'choice' || !r.finale || !entry || !r.offered.includes(e.theme)) return [];
      r.picks[p.id] = e.theme;
      return advance(r, c);
    case 'choose':
      return r.phase === 'choice' && r.masterId === p.id && r.offered.includes(e.theme) && BANDS.includes(e.band) ? choose(r, e.theme, e.band) : [];
    case 'draft':
      if ((r.phase === 'question' || r.phase === 'guess') && entry && !entry.locked) entry.text = e.text.slice(0, MAX_TEXT);
      return [];
    case 'joker':
      // Any time while the question is open, even after locking in an answer.
      if (r.phase === 'question' && entry && !entry.joker && jokersLeft(r, p)) { entry.joker = true; p.jokers++; }
      return [];
    case 'lock':
      if ((r.phase !== 'question' && r.phase !== 'guess') || !entry || entry.locked) return [];
      entry.text = e.text.slice(0, MAX_TEXT);
      entry.locked = true;
      return advance(r, c);
    case 'vote': {
      const b = r.ballots[e.ballot];
      if (r.phase !== 'vote' || !b || b.result !== null || !voters(r, b).some(x => x.id === p.id)) return [];
      b.votes[p.id] = e.yes;
      return advance(r, c);
    }
    case 'contest':
      if (!canContest(r, p)) return [];
      p.contests++;
      entry.voted = true;
      r.ballots.push({ text: entry.text.trim(), pids: [p.id], votes: {}, result: null });
      return [];
    case 'ready':
      if ((r.phase === 'reveal' || r.phase === 'closest') && entry && !r.ready.includes(p.id)) r.ready.push(p.id);
      return advance(r, c);
    case 'again':
      if (!host || r.phase !== 'final') return [];
      r.players = r.players.filter(x => !x.left);
      for (const x of r.players) Object.assign(x, { score: 0, correct: 0, weight: 0, jokers: 0, contests: 0, late: false, watching: false });
      Object.assign(r, { phase: 'lobby', round: 0, deadline: 0, masterId: '', finale: false, tie: null, estimate: null, winners: [] });
      return r.solo ? begin(r, c) : [];
  }
}

/** Alone, there is nobody to outdo. */
const jokersLeft = (r: Room, p: Player) => (r.options.jokers && !r.solo ? MAX_JOKERS - p.jokers : 0);

const canContest = (r: Room, p: Player) => {
  const e = r.entries[p.id];
  return r.phase === 'reveal' && !r.solo && r.options.mode !== 'auto' && e?.verdict === 'wrong' && !e.voted && p.contests < MAX_CONTESTS;
};

/** Reactions are for people who wait: someone still answering has better things to do. They change nothing in the game. */
export function canReact(r: Room, id: string): boolean {
  if (r.solo || !find(r, id)) return false;
  if (r.phase === 'question' || r.phase === 'guess') return r.entries[id]?.locked ?? true;
  return r.phase === 'choice' || r.phase === 'vote' || r.phase === 'reveal' || r.phase === 'closest';
}

/** Best first. Players who joined late come after, unranked. */
export const ranking = (r: Room) => r.players.filter(p => !p.left || p.score !== 0)
  .sort((a, b) => Number(a.late) - Number(b.late) || b.score - a.score
    || Number(r.winners.includes(b.id)) - Number(r.winners.includes(a.id)) || b.correct - a.correct || b.weight - a.weight);

/** Everything one player is allowed to see, and nothing more. */
export function view(r: Room, id: string, now: number) {
  const open = r.phase === 'vote' || r.phase === 'reveal', done = r.phase === 'reveal';
  const q = r.question, me = find(r, id), mine = r.entries[id];
  return {
    now, code: r.code, solo: r.solo, public: !!r.public, phase: r.phase, deadline: r.deadline, options: r.options, hostId: r.hostId, masterId: r.masterId, round: r.round, total: total(r), finale: r.finale,
    offered: r.phase === 'choice' ? r.offered : [], tally: r.phase === 'choice' && r.finale ? r.offered.map(t => Object.values(r.picks).filter(x => x === t).length) : [],
    theme: r.theme, band: r.band, ready: r.ready,
    question: q && { id: q.id, text: q.text, points: pointsFor(q.difficulty) * (r.finale ? FINALE : 1), answer: open ? q.answers[0] : null },
    tie: r.tie && { n: r.tie.n, pids: r.tie.pids, closest: r.phase === 'closest' ? r.tie.closest : [] }, winners: r.winners,
    estimate: r.estimate && (r.phase === 'guess' || r.phase === 'closest') ? { id: r.estimate.id, text: r.estimate.text, unit: r.estimate.unit, answer: r.phase === 'closest' ? r.estimate.answer : null } : null,
    you: me ? {
      id, idle: idle(r, me), text: mine?.text ?? '', locked: !!mine?.locked, joker: !!mine?.joker, watching: me.watching, pick: r.picks[id] ?? '',
      jokersLeft: jokersLeft(r, me), canContest: canContest(r, me), contested: r.phase === 'reveal' && r.ballots.some(b => b.result === null && b.pids.includes(id)),
    } : null,
    players: (r.phase === 'final' ? ranking(r) : r.players.filter(p => !p.left)).map(p => {
      const e = r.entries[p.id];
      return {
        id: p.id, name: p.name, look: p.look, connected: p.connected, watching: p.watching, late: p.late, left: p.left, correct: p.correct,
        score: p.score + (done && e ? e.gain : 0), locked: !!e?.locked || (r.phase === 'choice' && p.id in r.picks),
        joker: !!e?.joker && (done || p.id === id),  // a surprise for the others until the reveal
        guess: r.phase === 'closest' && e ? toNumber(e.text) : null,
        answer: done && e ? { text: e.text, verdict: e.verdict, gain: e.gain, rare: e.rare, joker: e.joker, bonus: e.bonus } : null,
      };
    }),
    ballots: r.phase !== 'vote' ? [] : r.ballots.map((b, i) => ({
      i, text: b.text, mine: b.pids.includes(id), open: b.result === null, canVote: voters(r, b).some(p => p.id === id), vote: b.votes[id] ?? null,
    })).filter(b => b.open),
  };
}
export type View = ReturnType<typeof view>;
