/** Tie-break questions. They are our own, so they live here and not in the database. Each one names its source. */
import type { Estimate } from '../../packages/rules/game.ts';
import rows from './estimates.json';

export function pickEstimate(exclude: string[], random = Math.random): Estimate {
  const fresh = rows.filter(x => !exclude.includes(x.id)), from = fresh.length ? fresh : rows;
  const { id, q, a, unit } = from[Math.floor(random() * from.length)];
  return { id, text: q, answer: a, unit };
}
