/** A player's animal, written as a short text like `vache-creme-taches-chapeau.foulard`, so it can be saved and sent as is. */
export const KINDS = ['mouton', 'vache', 'cochon', 'poule', 'cheval', 'canard'] as const;
export const COATS = ['creme', 'miel', 'roux', 'brun', 'ardoise', 'noir'] as const;
export const PATTERNS = ['uni', 'taches', 'ceinture'] as const;
export const EXTRAS = ['chapeau', 'lunettes', 'foulard', 'cloche', 'bottes'] as const;
export type Kind = (typeof KINDS)[number];
export type Coat = (typeof COATS)[number];
export type Pattern = (typeof PATTERNS)[number];
export type Extra = (typeof EXTRAS)[number];
export interface Look { kind: Kind; coat: Coat; pattern: Pattern; extras: Extra[] }

/** The scarf and the bell both go around the neck. */
const NECK: Extra[] = ['foulard', 'cloche'];
export const write = (l: Look) => [l.kind, l.coat, l.pattern, EXTRAS.filter(x => l.extras.includes(x)).join('.')].join('-');
/** Null for anything we didn't write ourselves. */
export function read(s: string): Look | null {
  const [kind, coat, pattern, extras = '', ...more] = s.split('-'), on = extras ? extras.split('.') : [];
  const l = { kind, coat, pattern, extras: on } as Look;
  return !more.length && KINDS.includes(l.kind) && COATS.includes(l.coat) && PATTERNS.includes(l.pattern) && on.every(x => EXTRAS.includes(x as Extra))
    && NECK.filter(x => l.extras.includes(x)).length < 2 && write(l) === s ? l : null;
}
export const MAX_LOOK = 60;
export const clean = (s: string) => (read(s) ? s : '');

/** Puts an accessory on, or takes it off. */
export function toggle(l: Look, x: Extra): Look {
  const kept = l.extras.filter(y => y !== x && !(NECK.includes(x) && NECK.includes(y)));
  return { ...l, extras: l.extras.includes(x) ? kept : [...kept, x] };
}
export function random(rnd: () => number = Math.random): Look {
  const one = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)], neck = one([null, null, ...NECK]);
  return { kind: one(KINDS), coat: one(COATS), pattern: one(PATTERNS), extras: EXTRAS.filter(x => (NECK.includes(x) ? x === neck : rnd() < .35)) };
}
/** For someone who sent none: a table of twelve still gets twelve different animals. */
export const spare = (i: number) => ['vache-creme-taches-foulard', 'poule-roux-uni-chapeau', 'cochon-creme-uni-lunettes', 'cheval-brun-ceinture-cloche', 'mouton-ardoise-uni-', 'canard-miel-uni-foulard',
  'vache-roux-ceinture-', 'mouton-creme-uni-chapeau', 'cheval-noir-uni-foulard', 'cochon-ardoise-taches-foulard', 'poule-creme-uni-lunettes', 'canard-creme-uni-bottes'][i % 12];
