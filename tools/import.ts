/** Sends the cleaned question base to Cosmos. Safe to run again: same ids, same content. */
import { CosmosClient } from '@azure/cosmos';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { prepare } from '../apps/server/store.ts';
import { BANDS } from '../packages/rules/game.ts';
import { THEMES } from '../packages/rules/themes.ts';

const rows = prepare(JSON.parse(readFileSync('questions.json', 'utf8')));
const count = new Map<string, number>();
for (const r of rows) for (const s of r.slots) count.set(s, (count.get(s) ?? 0) + 1);
console.log(`${rows.length} questions`);
for (const [id, t] of Object.entries(THEMES)) console.log(`  ${t.name.padEnd(24)} ${BANDS.map(b => String(count.get(`${id}|${b}`) ?? 0).padStart(6)).join('')}`);

const endpoint = process.argv[2];
if (!endpoint) { console.log('Dry run. Pass the Cosmos endpoint to import.'); process.exit(0); }
const scope = endpoint.replace(/(:443)?\/?$/, '');
const getToken = async () => {
  const t = JSON.parse(execSync(`az account get-access-token --resource ${scope} -o json`).toString());
  return { token: t.accessToken as string, expiresOnTimestamp: t.expires_on * 1000 };
};
// The free 1,000 RU/s is the bottleneck: the client waits and retries when told to slow down.
const client = new CosmosClient({ endpoint, aadCredentials: { getToken }, connectionPolicy: { retryOptions: { maxRetryAttemptCount: 100, fixedRetryIntervalInMilliseconds: 0, maxWaitTimeInSeconds: 600 } } });
const box = client.database('kwiz').container('questions');
let next = 0, done = 0, ru = 0;
const t0 = Date.now();
const random = (i: number) => { let x = Math.imul(i + 1, 2654435761) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; return (x >>> 0) / 2 ** 32; };
await Promise.all(Array.from({ length: 24 }, async () => {
  while (next < rows.length) {
    const r = rows[next++];
    const { q, a, d, id, themes, slots } = r;
    const res = await box.items.upsert({ id, q, a, d, themes, slots, rnd: random(Number(id)), hidden: false });
    ru += res.requestCharge;
    if (++done % 5000 === 0) console.log(`${done} in ${Math.round((Date.now() - t0) / 1000)} s, ${(ru / done).toFixed(1)} RU each`);
  }
}));
const { resources } = await box.items.query<number>('SELECT VALUE COUNT(1) FROM c').fetchAll();
console.log(`Done: ${done} sent, ${resources[0]} in the database, ${Math.round((Date.now() - t0) / 1000)} s`);
