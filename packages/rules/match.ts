/** Decides whether a typed answer matches one of the accepted ones (game-design.md §5). */
export type Match = 'ok' | 'typo' | 'partial' | 'wrong';

const ARTICLES = /^(?:(?:le|la|les|l|un|une|des|du|de la|de l|the|an?) )+(?=\S)/;
const NUMBERS: Record<string, string> = {
  zero: '0', deux: '2', trois: '3', quatre: '4', cinq: '5', six: '6', sept: '7', huit: '8', neuf: '9', dix: '10', onze: '11', douze: '12',
  treize: '13', quatorze: '14', quinze: '15', seize: '16', vingt: '20', trente: '30', quarante: '40', cinquante: '50', soixante: '60', cent: '100', mille: '1000',
};

export function normalize(s: string): string {
  const t = s.toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d)[ \u00a0\u202f.](?=\d{3}(?!\d))/g, '$1')  // 1 000 and 1.000 are 1000
    .replace(/(\d)[.,](?=\d)/g, '$1v')  // keep decimals apart from whole numbers
    .replace(/&/g, ' et ').replace(/\./g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return t.replace(ARTICLES, '').split(' ').map(w => NUMBERS[w] ?? w).join(' ');
}

/** Edit distance where swapping two neighbours counts once. */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const same = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + same);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

const digits = (s: string) => (s.match(/\d+/g) ?? []).join(' ');
const contains = (long: string, short: string) => short.length >= 3 && ` ${long} `.includes(` ${short} `);

function one(given: string, accepted: string): Match {
  const a = normalize(given), b = normalize(accepted);
  if (!a || !b) return given.trim() !== '' && given.trim() === accepted.trim() ? 'ok' : 'wrong';
  const ca = a.replaceAll(' ', ''), cb = b.replaceAll(' ', '');
  if (ca === cb) return 'ok';
  if (digits(a) !== digits(b)) return 'wrong';
  const allowed = cb.length < 4 ? 0 : cb.length <= 8 ? 1 : 2;
  if (allowed && Math.abs(ca.length - cb.length) <= allowed && distance(ca, cb) <= allowed) {
    // "1 an" and "2 ans" never get here: their digits differ. Pure numbers must match exactly.
    if (!/^\d+$/.test(cb)) return 'typo';
  }
  return contains(a, b) || contains(b, a) ? 'partial' : 'wrong';
}

export function match(given: string, accepted: string[]): Match {
  const order: Match[] = ['ok', 'typo', 'partial', 'wrong'];
  let best = 3;
  for (const x of accepted) best = Math.min(best, order.indexOf(one(given, x)));
  return order[best];
}
