/** Sign-in: checks what Google says, then hands out our own session. Neither name nor email is asked from Google. */
import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Store } from './store.ts';

export interface Account { id: string; name: string; look?: string; since: number }
export interface Session { account: string; since: number }

const sha = (s: string, as: 'hex' | 'base64url') => createHash('sha256').update(s).digest(as);
const ISSUER = 'https://accounts.google.com';

export class Accounts {
  private keys: JWTVerifyGetKey;
  private issuers: string[];
  /** `issuer` is only for the stand-in used in development (tools/dev.mjs). */
  constructor(private store: Store, private clientId: string, issuer = '', keys?: JWTVerifyGetKey) {
    this.issuers = issuer ? [issuer] : [ISSUER, 'accounts.google.com'];
    this.keys = keys ?? createRemoteJWKSet(new URL(issuer ? `${issuer}/certs` : 'https://www.googleapis.com/oauth2/v3/certs'));
  }

  /**
   * The browser made a secret, and gave Google only its hash (as the nonce). Someone who gets hold of
   * the Google token alone can't use it here. Returns null if the proof is not valid.
   */
  async signIn(credential: string, secret: string) {
    if (!this.clientId || secret.length < 32) return null;
    let sub: string | undefined;
    try {
      const { payload } = await jwtVerify(credential, this.keys, {
        issuer: this.issuers, audience: this.clientId, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'nonce'], clockTolerance: 30,
      });
      if (payload.nonce !== sha(secret, 'base64url')) return null;
      sub = payload.sub;
    } catch (e) {
      // A bad token is the visitor's problem. Unreachable keys are ours.
      if (e instanceof errors.JOSEError && !(e instanceof errors.JWKSTimeout) && !(e instanceof errors.JWKSInvalid) && e.code !== 'ERR_JOSE_GENERIC') return null;
      throw e;
    }
    const id = sha(`google:${sub}`, 'hex');
    let account = await this.store.loadAccount(id);
    if (!account) await this.store.saveAccount(account = { id, name: '', since: Date.now() });
    const token = randomBytes(32).toString('base64url');
    await this.store.saveSession(sha(token, 'hex'), { account: id, since: account.since });
    return { token, name: account.name, look: account.look ?? '' };
  }

  async who(token: string): Promise<Account | null> {
    if (token.length < 32) return null;
    const s = await this.store.loadSession(sha(token, 'hex')), a = s && await this.store.loadAccount(s.account);
    return a && a.since === s.since ? a : null;  // sessions die with a deleted account, even if the person comes back
  }

  /** Saves a new nickname or animal. Empty means unchanged. */
  async update(a: Account, name: string, look = ''): Promise<Account> {
    const b = { ...a, name: name || a.name, ...(look && { look }) };
    if (b.name !== a.name || b.look !== a.look) await this.store.saveAccount(b);
    return b;
  }
  signOut(token: string) { return this.store.dropSession(sha(token, 'hex')); }
  async remove(token: string) {
    const a = await this.who(token);
    if (a) await this.store.dropAccount(a.id);
    await this.signOut(token);
  }
}
