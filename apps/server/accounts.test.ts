import { createHash } from 'node:crypto';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, test } from 'vitest';
import { Accounts } from './accounts.ts';
import { Hub, type Seat } from './hub.ts';
import { LocalStore } from './store.ts';

const good = await generateKeyPair('RS256'), bad = await generateKeyPair('RS256');
const jwk = { ...await exportJWK(good.publicKey), kid: 'k', alg: 'RS256' };
const secret = 's'.repeat(43), nonce = createHash('sha256').update(secret).digest('base64url');
const proof = (o: { sub?: string; aud?: string; iss?: string; nonce?: string; exp?: string; key?: CryptoKey } = {}) =>
  new SignJWT({ nonce: o.nonce ?? nonce }).setProtectedHeader({ alg: 'RS256', kid: 'k' }).setSubject(o.sub ?? '1').setIssuedAt()
    .setAudience(o.aud ?? 'kwiz').setIssuer(o.iss ?? 'https://accounts.google.com').setExpirationTime(o.exp ?? '1h').sign(o.key ?? good.privateKey);
const make = () => new Accounts(new LocalStore([]), 'kwiz', '', createLocalJWKSet({ keys: [jwk] }));

describe('sign-in', () => {
  test('a valid proof opens a session, for the same account each time', async () => {
    const a = make(), one = await a.signIn(await proof(), secret), two = await a.signIn(await proof(), secret);
    expect(one!.token).not.toBe(two!.token);
    expect((await a.who(one!.token))!.id).toBe((await a.who(two!.token))!.id);
  });
  test.each([
    ['another app', { aud: 'other' }], ['another issuer', { iss: 'https://evil.example' }], ['another browser', { nonce: 'x' }],
    ['expired', { exp: '-1h' }], ['forged', { key: bad.privateKey }],
  ])('refuses a proof: %s', async (_, o) => { expect(await make().signIn(await proof(o), secret)).toBeNull(); });
  test('refuses a wrong secret, junk, and everything without a client id', async () => {
    expect(await make().signIn(await proof(), 't'.repeat(43))).toBeNull();
    expect(await make().signIn('junk', secret)).toBeNull();
    expect(await new Accounts(new LocalStore([]), '').signIn(await proof(), secret)).toBeNull();
  });
  test('sessions end when signing out or deleting the account', async () => {
    const a = make(), one = (await a.signIn(await proof(), secret))!, two = (await a.signIn(await proof(), secret))!;
    await a.signOut(one.token);
    expect(await a.who(one.token)).toBeNull();
    await a.remove(two.token);
    expect(await a.who(two.token)).toBeNull();
    expect(await a.who('')).toBeNull();
  });
});

test('an account keeps its nickname and its animal', async () => {
  const a = make(), { token, look } = (await a.signIn(await proof(), secret))!, mine = 'poule-roux-uni-chapeau';
  expect(look).toBe('');
  await a.update((await a.who(token))!, 'Léa', mine);
  await a.update((await a.who(token))!, '', '');
  expect(await a.who(token)).toMatchObject({ name: 'Léa', look: mine });
  expect(await a.signIn(await proof(), secret)).toMatchObject({ name: 'Léa', look: mine });
});

describe('public queue', () => {
  const socket = () => { const s = { OPEN: 1, readyState: 1, closed: 0, send(_: string) {}, close(c: number) { s.closed = c; } }; return s; };
  const sit = (h: Hub, who: string, s = socket()) => h.queue(s as never, who, who) as Seat;
  test('gathers players at one table, closed to private codes', async () => {
    const h = new Hub(new LocalStore([])), a = sit(h, 'a'), b = sit(h, 'b');
    expect(b.live).toBe(a.live);
    expect(await h.join(socket() as never, a.live.room.code, 'guest')).toBe('unknown');
    await h.close();
  });
  test('someone reloading the page still holds their table', async () => {
    const h = new Hub(new LocalStore([])), s = socket(), a = sit(h, 'a', s);
    h.offline(s as never, a);
    expect(sit(h, 'b').live).toBe(a.live);
    await h.close();
  });
  test('gives an account one seat: the newest window wins', async () => {
    const h = new Hub(new LocalStore([])), old = socket(), a = sit(h, 'a', old), again = sit(h, 'a');
    expect(again.id).toBe(a.id);
    expect(a.live.room.players).toHaveLength(1);
    expect(old.closed).toBe(4001);
    await h.close();
  });
  test('brings a group back together after a game', async () => {
    const h = new Hub(new LocalStore([])), seats = ['a', 'b', 'c'].map(n => ({ s: socket(), n })).map(x => ({ ...x, seat: sit(h, x.n, x.s) }));
    expect(h.again(seats[0].s as never, seats[0].seat)).toBeNull();
    seats[0].seat.live.room.phase = 'final';
    const next = seats.map(x => h.again(x.s as never, x.seat) as Seat);
    expect(new Set(next.map(x => x.live)).size).toBe(1);
    expect(next[0].live).not.toBe(seats[0].seat.live);
    expect(next[0].live.room.players.map(p => p.name)).toEqual(['a', 'b', 'c']);
    await h.close();
  });
  test('a reaction reaches the others only, not too often, and only known ones', async () => {
    const h = new Hub(new LocalStore([])), log: string[] = [];
    const ws = (n: string) => ({ ...socket(), send: (m: string) => { if (JSON.parse(m).t === 'react') log.push(`${n} ${JSON.parse(m).kind}`); } });
    const [a] = ['a', 'b', 'c'].map(n => sit(h, n, ws(n)));
    h.react(a, 'rire');
    expect(log).toEqual([]);  // the game has not started
    a.live.room.phase = 'choice';
    for (const k of ['<b>', 'rire', 'rire']) h.react(a, k);
    expect(log).toEqual(['b rire', 'c rire']);
    await h.close();
  });
});
