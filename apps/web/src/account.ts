/** Sign-in with Google. The page goes to Google and comes back with a signed proof, which our server checks. */
import { BASE } from './net.ts';

const CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
// Development uses a stand-in, see tools/dev.mjs.
const GOOGLE: string = import.meta.env.VITE_GOOGLE_STANDIN || 'https://accounts.google.com/o/oauth2/v2/auth';
/** Public play needs accounts: without them, the menu doesn't offer it. */
export const ready = !!CLIENT_ID;

const KEY = 'kwiz.account', TRIP = 'kwiz.signin';
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const b64 = (a: Uint8Array) => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

let token = '';
try { token = localStorage.getItem(KEY) ?? ''; } catch { /* private mode */ }
export const session = () => token;
export function forget() { token = ''; try { localStorage.removeItem(KEY); } catch { /* private mode */ } }

const post = (what: string, body: object) => fetch(`${BASE}/account/${what}`, { method: 'POST', body: JSON.stringify(body) });

/** Where to go on after the trip to Google: the public queue, or simply back to the menu. */
export type Then = 'public' | 'menu';
export async function goToGoogle(then: Then) {
  const state = random(), secret = random();
  const nonce = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));
  sessionStorage.setItem(TRIP, JSON.stringify({ state, secret, then }));
  // "openid" alone: Google tells us neither the name nor the email.
  location.assign(`${GOOGLE}?${new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: location.origin, response_type: 'id_token', scope: 'openid', state, nonce, prompt: 'select_account',
  })}`);
}

export type Back = ({ name: string; look: string } | { error: string }) & { then: Then };
interface Trip { state: string; secret: string; then: Then }
/** Called once when the page opens. Returns null unless we are coming back from Google. */
export function backFromGoogle(): Promise<Back> | null {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('state')) return null;
  history.replaceState(null, '', location.pathname);
  let trip: Trip | null = null;
  try { trip = JSON.parse(sessionStorage.getItem(TRIP) ?? 'null'); sessionStorage.removeItem(TRIP); } catch { /* private mode */ }
  return finish(p, trip).then(r => ({ ...r, then: trip?.then ?? 'menu' }));
}
async function finish(p: URLSearchParams, trip: Trip | null): Promise<{ name: string; look: string } | { error: string }> {
  if (p.get('error') === 'access_denied') return { error: 'Connexion annulée.' };
  const failed = { error: "La connexion avec Google n'a pas marché. Réessaie." }, credential = p.get('id_token');
  if (!trip || trip.state !== p.get('state') || !credential) return failed;
  for (let i = 0; i < 3; i++) {
    const r = await post('signin', { credential, secret: trip.secret }).catch(() => null);
    if (r?.ok) {
      const m = await r.json() as { token: string; name: string; look: string };
      token = m.token;
      try { localStorage.setItem(KEY, token); } catch { /* private mode */ }
      return { name: m.name, look: m.look };
    }
    if (r && r.status < 500) return failed;
    await new Promise(f => setTimeout(f, 1000 * (i + 1)));  // the server may still be waking up
  }
  return { error: 'Le serveur a un souci. Réessaie dans un instant.' };
}

/** Asks the server who we are, and saves a new nickname or animal if there is one. Null if it can't tell right now. */
export async function me(name = '', look = ''): Promise<{ name: string; look: string } | 'expired' | null> {
  const t = token, r = await post('me', { token: t, name, look }).catch(() => null);
  if (r?.status === 401 && t === token) { forget(); return 'expired'; }
  return r?.ok && t === token ? await r.json() as { name: string; look: string } : null;
}

export function signOut() { const t = token; forget(); void post('signout', { token: t }).catch(() => {}); }
export async function remove() {
  const ok = await post('delete', { token }).then(r => r.ok, () => false);
  if (ok) forget();
  return ok;
}
