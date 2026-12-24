/**
 * The rules of a game, with no network, storage or clock inside.
 * `apply` changes the room for one event and returns what the server must do next.
 */
import { match, normalize } from './match.ts';
import { THEMES } from './themes.ts';

export type Band = 'facile' | 'moyen' | 'difficile';
export type Mode = 'vote' | 'auto' | 'arbitre';
export type Phase = 'lobby' | 'theme' | 'band' | 'loading' | 'question' | 'vote' | 'reveal' | 'final';
export interface Question { id: string; text: string; answers: string[]; difficulty: number }
/** `laps`: how many times each player chooses. 0 lets the size of the table decide. */
export interface Options { laps: number; seconds: number; mode: Mode; jokers: boolean; themes: string[] }
export interface Player {
  id: string; name: string; key: string; connected: boolean; offAt: number; left: boolean;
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
}
export type Event =
  | { t: 'join'; id: string; name: string; key: string; account?: string }
  | { t: 'online' | 'offline' | 'leave' | 'back' | 'start' | 'ready' | 'contest' | 'again' | 'joker'; id: string }
  | { t: 'configure'; id: string; options: Partial<Options> }
  | { t: 'theme'; id: string; theme: string }
  | { t: 'band'; id: string; band: Band }
  | { t: 'draft'; id: string; text: string }
  | { t: 'lock'; id: string; text: string }
  | { t: 'vote'; id: string; ballot: number; yes: boolean }
  | { t: 'question'; question: Question | null }
  | { t: 'tick' };
export type Effect = { t: 'pick'; theme: string; band: Band; exclude: string[] } | { t: 'alias'; questionId: string; text: string };
export interface Ctx { now: number; random: () => number }

export const MAX_PLAYERS = 12, MIN_PUBLIC = 3, MAX_JOKERS = 2, MAX_CONTESTS = 2, MAX_TEXT = 80, MAX_LAPS = 5;
/** A joker pays by the share of opponents who fail, if you are right yourself, so it is worth the same at any table. */
export const JOKER_MIN = 2, JOKER_MAX = 6;
export function jokerBonus(failed: number, opponents: number) {
  if (!failed || failed * 2 < opponents) return 0;
  if (opponents === 1) return JOKER_MIN;  // a single failure is not a feat
  return failed === opponents ? JOKER_MAX : failed * 4 >= opponents * 3 ? 4 : JOKER_MIN;
}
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
const TIME = { theme: 15_000, band: 12_000, away: 3_000, vote: 15_000, reveal: 14_000 };

export const newRoom = (code: string, solo = false, open = false): Room => ({
  code, solo, public: open, hostId: '', phase: 'lobby', deadline: 0,
  options: { laps: 0, seconds: 30, mode: 'vote', jokers: true, themes: Object.keys(THEMES) },
  players: [], laps: 1, lap: 0, due: [], finale: false, picks: {}, round: 0, masterId: '', offered: [], theme: '', band: 'moyen', used: [],
  question: null, entries: {}, ballots: [], ready: [],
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

function passHost(r: Room) {
  const next = r.players.find(p => !p.left && p.connected && p.id !== r.hostId);
  if (next) r.hostId = next.id;
}

const lapsOf = (r: Room) => (r.solo ? SOLO_ROUNDS : r.options.laps || lapsFor(r.players.filter(p => !p.left).length));

function begin(r: Room, c: Ctx) {
  Object.assign(r, { laps: lapsOf(r), lap: 0, due: [], finale: false, round: 0 });
  nextRound(r, c);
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

function nextRound(r: Room, c: Ctx) {
  for (const p of r.players) if (!p.left) p.watching = idle(r, p);
  r.entries = {}; r.ballots = []; r.ready = []; r.question = null; r.picks = {};
  const alone = r.public && playing(r).filter(p => p.connected || c.now - p.offAt < SEAT_HELD).length < 2;
  const master = alone || r.finale ? null : nextMaster(r, c);
  if (alone || r.finale || (!master && r.solo) || !playing(r).length) { r.phase = 'final'; r.deadline = 0; return; }
  r.finale = !master;
  r.masterId = master?.id ?? '';
  r.round++;
  for (const p of playing(r)) r.entries[p.id] = { text: '', locked: false, joker: false, verdict: 'none', gain: 0, bonus: 0, rare: false, voted: false };
  const fresh = r.options.themes.filter(t => !r.offered.includes(t)), stale = r.options.themes.filter(t => r.offered.includes(t));
  r.offered = [...shuffled(fresh, c), ...shuffled(stale, c)].slice(0, 3);
  r.phase = 'theme';
  r.deadline = c.now + (r.finale || master?.connected ? TIME.theme : TIME.away);
}

function chooseTheme(r: Room, c: Ctx, theme: string) {
  r.theme = theme;
  r.phase = 'band';
  r.deadline = c.now + (find(r, r.masterId)?.connected ? TIME.band : TIME.away);
}

function chooseBand(r: Room, band: Band): Effect[] {
  r.band = band; r.phase = 'loading'; r.deadline = 0;
  return [{ t: 'pick', theme: r.theme, band, exclude: r.used }];
}

/** The finale's theme is the one with the most votes. A tie, or no vote at all, is left to chance. */
function closePoll(r: Room, c: Ctx): Effect[] {
  const votes = (t: string) => Object.values(r.picks).filter(x => x === t).length;
  const most = Math.max(...r.offered.map(votes)), best = r.offered.filter(t => votes(t) === most);
  r.theme = best[Math.floor(c.random() * best.length)];
  return chooseBand(r, 'moyen');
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
  nextRound(r, c);
  return [];
}

/** Moves on as soon as everyone present has done their part. */
function advance(r: Room, c: Ctx): Effect[] {
  const p = playing(r).filter(x => present(x, c));
  if (!p.length) return [];
  if (r.phase === 'theme' && r.finale && p.every(x => x.id in r.picks)) return closePoll(r, c);
  if (r.phase === 'question' && p.every(x => r.entries[x.id]?.locked)) return endQuestion(r, c);
  if (r.phase === 'vote') return closeVote(r, c, false);
  if (r.phase === 'reveal' && p.every(x => r.ready.includes(x.id))) return endReveal(r, c);
  return [];
}

function timeout(r: Room, c: Ctx): Effect[] {
  switch (r.phase) {
    case 'theme':
      if (r.finale) return closePoll(r, c);
      chooseTheme(r, c, r.offered[Math.floor(c.random() * r.offered.length)]); return [];
    case 'band': return chooseBand(r, r.finale ? 'moyen' : BANDS[Math.floor(c.random() * 3)]);
    case 'question': return endQuestion(r, c);
    case 'vote': return closeVote(r, c, true);
    case 'reveal': return endReveal(r, c);
    case 'lobby':
      r.deadline = 0;
      if (!r.public) return [];
      r.players = r.players.filter(p => present(p, c));
      if (r.players.length >= MIN_PUBLIC) begin(r, c);
      return [];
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
    return r.deadline && c.now >= r.deadline + (r.phase === 'question' ? GRACE : 0) ? timeout(r, c) : advance(r, c);
  }
  if (e.t === 'question') {
    if (r.phase !== 'loading') return [];
    // No question could be found: give the round back rather than lose it.
    if (!e.question) {
      r.round--;
      if (r.finale) r.finale = false; else r.due.unshift(r.masterId);
      nextRound(r, c);
      return [];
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
      id: e.id, name: cleanName(r, e.name), key: e.key, connected: true, offAt: 0, left: false,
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
      if (r.masterId === p.id && (r.phase === 'theme' || r.phase === 'band')) r.deadline = Math.min(r.deadline, c.now + TIME.away);
      return advance(r, c);
    case 'back': return [];  // signs of life are noted above; the next round counts this player in
    case 'configure':
      if (host && r.phase === 'lobby') r.options = cleanOptions(e.options, r.options);
      return [];
    case 'start':
      if (host && r.phase === 'lobby' && (r.solo || r.players.filter(x => x.connected).length >= 2)) begin(r, c);
      return [];
    case 'theme':
      if (r.phase === 'theme' && r.finale && entry && r.offered.includes(e.theme)) { r.picks[p.id] = e.theme; return advance(r, c); }
      if (r.phase === 'theme' && r.masterId === p.id && r.offered.includes(e.theme)) chooseTheme(r, c, e.theme);
      return [];
    case 'band':
      return r.phase === 'band' && r.masterId === p.id && BANDS.includes(e.band) ? chooseBand(r, e.band) : [];
    case 'draft':
      if (r.phase === 'question' && entry && !entry.locked) entry.text = e.text.slice(0, MAX_TEXT);
      return [];
    case 'joker':
      // Any time while the question is open, even after locking in an answer.
      if (r.phase === 'question' && entry && !entry.joker && jokersLeft(r, p)) { entry.joker = true; p.jokers++; }
      return [];
    case 'lock':
      if (r.phase !== 'question' || !entry || entry.locked) return [];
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
      if (r.phase === 'reveal' && entry && !r.ready.includes(p.id)) r.ready.push(p.id);
      return advance(r, c);
    case 'again':
      if (!host || r.phase !== 'final') return [];
      r.players = r.players.filter(x => !x.left);
      for (const x of r.players) Object.assign(x, { score: 0, correct: 0, weight: 0, jokers: 0, contests: 0, late: false, watching: false });
      Object.assign(r, { phase: 'lobby', round: 0, deadline: 0, masterId: '', finale: false });
      if (r.solo) begin(r, c);
      return [];
  }
}

/** Alone, there is nobody to outdo. */
const jokersLeft = (r: Room, p: Player) => (r.options.jokers && !r.solo ? MAX_JOKERS - p.jokers : 0);

const canContest = (r: Room, p: Player) => {
  const e = r.entries[p.id];
  return r.phase === 'reveal' && !r.solo && r.options.mode !== 'auto' && e?.verdict === 'wrong' && !e.voted && p.contests < MAX_CONTESTS;
};

/** Best first. Players who joined late come after, unranked. */
export const ranking = (r: Room) => r.players.filter(p => !p.left || p.score !== 0)
  .sort((a, b) => Number(a.late) - Number(b.late) || b.score - a.score || b.correct - a.correct || b.weight - a.weight);

/** Everything one player is allowed to see, and nothing more. */
export function view(r: Room, id: string, now: number) {
  const open = r.phase === 'vote' || r.phase === 'reveal', done = r.phase === 'reveal';
  const q = r.question, me = find(r, id), mine = r.entries[id];
  return {
    now, code: r.code, solo: r.solo, public: !!r.public, phase: r.phase, deadline: r.deadline, options: r.options, hostId: r.hostId, masterId: r.masterId, round: r.round, total: total(r), finale: r.finale,
    offered: r.phase === 'theme' ? r.offered : [], tally: r.phase === 'theme' && r.finale ? r.offered.map(t => Object.values(r.picks).filter(x => x === t).length) : [],
    theme: r.theme, band: r.band, ready: r.ready,
    question: q && { id: q.id, text: q.text, points: pointsFor(q.difficulty) * (r.finale ? FINALE : 1), answer: open ? q.answers[0] : null },
    you: me ? {
      id, idle: idle(r, me), text: mine?.text ?? '', locked: !!mine?.locked, joker: !!mine?.joker, watching: me.watching, pick: r.picks[id] ?? '',
      jokersLeft: jokersLeft(r, me), canContest: canContest(r, me), contested: r.phase === 'reveal' && r.ballots.some(b => b.result === null && b.pids.includes(id)),
    } : null,
    players: (r.phase === 'final' ? ranking(r) : r.players.filter(p => !p.left)).map(p => {
      const e = r.entries[p.id];
      return {
        id: p.id, name: p.name, connected: p.connected, watching: p.watching, late: p.late, left: p.left, correct: p.correct,
        score: p.score + (done && e ? e.gain : 0), locked: !!e?.locked || (r.phase === 'theme' && p.id in r.picks), joker: !!e?.joker,
        answer: done && e ? { text: e.text, verdict: e.verdict, gain: e.gain, rare: e.rare, joker: e.joker, bonus: e.bonus } : null,
      };
    }),
    ballots: r.phase !== 'vote' ? [] : r.ballots.map((b, i) => ({
      i, text: b.text, mine: b.pids.includes(id), open: b.result === null, canVote: voters(r, b).some(p => p.id === id), vote: b.votes[id] ?? null,
    })).filter(b => b.open),
  };
}
export type View = ReturnType<typeof view>;
