/**
 * The whole game on this PC: `npm run dev`, then open http://localhost:5173
 * A stand-in plays the part of Google, with made-up accounts. It only answers to this PC,
 * and the online server ignores it. Add --google to use the real Google.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 5180, HERE = `http://localhost:${PORT}`, real = process.argv.includes('--google');
const id = real ? readFileSync('infra/google-client-id', 'utf8').trim() : 'kwiz-dev';
if (!id) { console.log('infra/google-client-id is empty.'); process.exit(1); }

if (!real) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const keys = JSON.stringify({ keys: [{ ...await exportJWK(publicKey), kid: 'dev', alg: 'RS256' }] });
  createServer(async (q, r) => {
    const u = new URL(q.url, HERE), p = u.searchParams;
    if (u.pathname === '/certs') return r.setHeader('Content-Type', 'application/json').end(keys);
    if (u.pathname !== '/auth') return r.writeHead(404).end();
    const to = p.get('redirect_uri') ?? '';
    if (!/^http:\/\/localhost:\d+$/.test(to)) return r.writeHead(400).end('redirect_uri');
    const sub = p.get('sub');
    if (!sub) {
      r.setHeader('Content-Type', 'text/html; charset=utf-8');
      const link = (s, t) => `<p><a href="?${new URLSearchParams([...p, ['sub', s]]).toString().replaceAll('&', '&amp;')}">${t}</a></p>`;
      return r.end(`<!DOCTYPE html><title>Faux Google</title><h1>Faux Google, pour les essais</h1>${[1, 2, 3, 4].map(n => link('test-' + n, 'Compte de test ' + n)).join('')}${link('cancel', 'Annuler')}`);
    }
    const back = new URLSearchParams({ state: p.get('state') ?? '' });
    if (sub === 'cancel') back.set('error', 'access_denied');
    else back.set('id_token', await new SignJWT({ nonce: p.get('nonce') }).setProtectedHeader({ alg: 'RS256', kid: 'dev' })
      .setIssuer(HERE).setAudience(p.get('client_id')).setSubject(sub).setIssuedAt().setExpirationTime('1h').sign(privateKey));
    r.writeHead(302, { Location: `${to}#${back}` }).end();
  }).listen(PORT, 'localhost');
}

await build({ entryPoints: ['apps/server/main.ts'], bundle: true, platform: 'node', target: 'node20', format: 'esm', outfile: 'dist/server/main.js',
  banner: { js: "import{createRequire as r}from'node:module';const require=r(import.meta.url);" } });
const env = { ...process.env, GOOGLE_CLIENT_ID: id, VITE_GOOGLE_CLIENT_ID: id, ...(real ? {} : { GOOGLE_STANDIN: HERE, VITE_GOOGLE_STANDIN: `${HERE}/auth` }) };
const run = (...a) => spawn(process.execPath, a, { env, stdio: 'inherit' }).on('exit', c => { for (const k of kids) k.kill(); process.exit(c ?? 1); });
const kids = [];
kids.push(run('dist/server/main.js'), run('node_modules/vite/bin/vite.js', 'apps/web', '--port', '5173', '--strictPort'));
