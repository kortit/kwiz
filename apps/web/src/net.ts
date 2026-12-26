/** The connection to the game server: waking it, staying connected, and coming back after a drop. */
import type { Band, Options, Reaction, View } from '../../../packages/rules/game.ts';

export const BASE: string = import.meta.env.VITE_SERVER ?? 'http://localhost:8080';
export type Link = 'idle' | 'opening' | 'open' | 'lost';
export interface State { link: Link; view: View | null; error: string; signin?: boolean }
type First = { t: 'create'; name: string; look: string; solo: boolean } | { t: 'join'; code: string; name: string; look: string } | { t: 'queue'; token: string; name: string; look: string } | { t: 'resume'; code: string; token: string };
type Act = { t: 'start' | 'ready' | 'contest' | 'back' | 'again' | 'report' | 'joker' } | { t: 'configure'; options: Partial<Options> } | { t: 'choose'; theme: string; band: Band } | { t: 'theme'; theme: string }
  | { t: 'draft'; text: string } | { t: 'lock'; text: string } | { t: 'vote'; ballot: number; yes: boolean } | { t: 'react'; kind: Reaction } | { t: 'look'; look: string };

const ERRORS: Record<string, string> = {
  unknown: "Aucune table n'a ce code. Vérifie-le avec la personne qui t'invite.",
  full: 'Cette table est complète.',
  slow: "Trop d'essais d'affilée. Réessaie dans une minute.",
  gone: "Cette table n'existe plus.",
  busy: 'Le serveur a un souci. Réessaie dans un instant.',
  elsewhere: 'Ta partie est ouverte dans un autre onglet.',
};

let state: State = { link: 'idle', view: null, error: '' }, listener: (s: State) => void = () => {};
const set = (s: Partial<State>) => { state = { ...state, ...s }; listener(state); };
let reacted: (id: string, kind: Reaction) => void = () => {};
export const onReaction = (f: typeof reacted) => { reacted = f; };
export const subscribe = (f: (s: State) => void) => { listener = f; f(state); };

/** Server time minus ours, so every phone shows the same countdown. */
let skew = 0;
export const serverNow = () => Date.now() + skew;

// One seat per tab: it survives a reload, and two tabs can be two players.
interface Saved { code: string; token: string }
const saved = (): Saved | null => { try { return JSON.parse(sessionStorage.getItem('kwiz.seat') ?? 'null'); } catch { return null; } };
const keep = (s: Saved | null) => { try { s ? sessionStorage.setItem('kwiz.seat', JSON.stringify(s)) : sessionStorage.removeItem('kwiz.seat'); } catch { /* private mode */ } };
let seat = saved();

/** The server sleeps when nobody plays. Any request wakes it, and one a minute keeps it up during a game. */
export const wake = () => fetch(`${BASE}/health`).then(r => r.ok).catch(() => false);
setInterval(() => { if (seat) void wake(); }, 60_000);

let ws: WebSocket | null = null, first: First | null = null, tries = 0, retry = 0, heard = 0;
const drop = () => { const w = ws; ws = null; if (w) { w.onclose = w.onmessage = w.onopen = null; w.close(); } };

function open() {
  clearTimeout(retry);
  drop();
  const hello = first ?? (seat && { t: 'resume' as const, ...seat });
  if (!hello) return;
  const w = ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/ws`);
  heard = Date.now();
  w.onopen = () => w.send(JSON.stringify(hello));
  w.onmessage = e => {
    heard = Date.now();
    const m = JSON.parse(e.data);
    if (m.t === 'seat') { first = null; seat = { code: m.code, token: m.token }; keep(seat); }
    else if (m.t === 'view') {
      tries = 0;
      skew = m.view.now - Date.now();
      set({ link: 'open', view: m.view, error: '' });
    } else if (m.t === 'react') reacted(m.id, m.kind);
    else if (m.t === 'error') {
      const final = !(m.code === 'busy' && seat);
      if (final && m.code === 'signin') { end(); set({ signin: true }); return; }
      if (final) end(ERRORS[m.code] ?? ERRORS.busy);
    }
  };
  w.onclose = e => {
    if (ws !== w) return;
    ws = null;
    if (e.code === 4001) { seat = null; keep(null); set({ link: 'idle', view: null, error: ERRORS.elsewhere }); return; }
    again();
  };
}
function again() {
  if (!seat && !first) return;
  if (first && tries >= 6) return end(ERRORS.busy);
  set({ link: state.view ? 'lost' : 'opening' });
  // Wake the server by a plain request first: it waits while the server starts, a WebSocket may not.
  const delay = Math.min(5000, 300 * 2 ** tries++);
  clearTimeout(retry);
  retry = window.setTimeout(() => void wake().then(() => { if (!ws) open(); }), delay);
}
function end(error = '') {
  first = null; seat = null; tries = 0;
  clearTimeout(retry);
  keep(null);
  drop();
  set({ link: 'idle', view: null, error });
}

export function enter(f: First) {
  first = f; seat = null; tries = 0;
  set({ link: 'opening', error: '', view: null, signin: false });
  void wake().then(() => { if (first === f) open(); });
}
export function comeBack() {
  if (!seat) return false;
  set({ link: 'opening' });
  void wake().then(open);
  return true;
}
export function act(a: Act) {
  if (ws?.readyState !== WebSocket.OPEN || !state.view) return;
  const tied = a.t !== 'configure' && a.t !== 'start' && a.t !== 'again' && a.t !== 'back';
  ws.send(JSON.stringify(tied ? { ...a, round: state.view.round } : a));
}
export function leave() {
  if (ws?.readyState === WebSocket.OPEN) ws.send('{"t":"leave"}');
  const w = ws;
  ws = null;
  if (w) { w.onclose = w.onmessage = null; setTimeout(() => w.close(), 200); }
  end();
}
/** Going back to a seat we had, rather than asking for a new one. */
export const returning = () => !first;
export const clearError = () => set({ error: '' });

/** Phones freeze sockets without closing them: check when the page comes back, and every 20 s. */
function beat() {
  if (!seat) return;
  if (!ws) { if (state.link === 'lost') { tries = 0; again(); } return; }
  if (ws.readyState !== WebSocket.OPEN) return;
  const sent = Date.now(), w = ws;
  w.send('{"t":"hb"}');
  setTimeout(() => { if (ws === w && heard < sent) { drop(); tries = 0; again(); } }, 5000);
}
setInterval(beat, 20_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) beat(); });
addEventListener('online', beat);
