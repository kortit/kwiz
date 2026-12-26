import { describe, expect, test } from 'vitest';
import { apply, canReact, jokerBonus, lapsFor, MAX_PLAYERS, newRoom, pointsFor, ranking, toNumber, view, type Event, type Question, type Room } from './game.ts';
import rows from '../../apps/server/estimates.json';
import * as looks from './look.ts';
import { match, normalize } from './match.ts';
import { THEMES, themesOf } from './themes.ts';

describe('matching', () => {
  test.each([
    ['npai', ['N.P.A.I.'], 'ok'], ['hydre de lerne', ["l'Hydre de Lerne"], 'ok'], ['Eric Zémour', ['Eric Zemmour'], 'typo'], ['Zemmour', ['Eric Zemmour'], 'partial'],
    ['spiderman', ['Spider-Man'], 'ok'], ['sept', ['7'], 'ok'], ['1 000', ['1000'], 'ok'], ['1914', ['1915'], 'wrong'], ['15', ['1,5'], 'wrong'], ['1,5', ['1.5'], 'ok'],
    ['7 minutes', ['7'], 'wrong'], ['oeuf', ['Œuf'], 'ok'], ['ufa', ['UFO'], 'wrong'], ['le', ['Le Havre'], 'wrong'], ['', ['x'], 'wrong'], ['?', ['?'], 'ok'], ['jaune', ['or', 'jaune'], 'ok'],
    ['Pairs', ['Paris'], 'typo'], ['rouge', ['vert'], 'wrong'], ['the beatles', ['Beatles'], 'ok'], ['Marseille', ['Olympique de Marseille'], 'partial'],
  ])('%s / %j → %s', (a, b, want) => { expect(match(a, b)).toBe(want); });
  test('a lone article stays', () => expect(normalize('La')).toBe('la'));
});

test('themes and points', () => {
  expect(themesOf(['cinéma', 'rock'])).toEqual(['cinema', 'musique']);
  expect(themesOf(['inconnu'])).toEqual(['divers']);
  expect([0, 24, 25, 99, 100].map(pointsFor)).toEqual([1, 1, 2, 4, 5]);
});

describe('animals', () => {
  test('a look survives being written and read', () => {
    let seed = 1;
    for (let i = 0; i < 300; i++) { const l = looks.random(() => (seed = (seed * 16807) % 2147483647) / 2147483647), s = looks.write(l); expect(looks.read(s)).toEqual(l); expect(s.length).toBeLessThanOrEqual(looks.MAX_LOOK); }
    expect(new Set(Array.from({ length: 12 }, (_, i) => looks.clean(looks.spare(i)))).size).toBe(12);
  });
  test.each(['', 'vache', 'dragon-creme-uni-', 'vache-creme-uni-chapeau.chapeau', 'vache-creme-uni-cloche.foulard', 'vache-creme-uni-bottes.chapeau', 'vache-creme-uni--x', '"><b>-creme-uni-'])('refuses %j', s => { expect(looks.clean(s)).toBe(''); });
  test('the scarf and the bell take turns', () => {
    const l = looks.toggle(looks.toggle(looks.read('vache-creme-uni-')!, 'foulard'), 'cloche');
    expect(l.extras).toEqual(['cloche']);
    expect(looks.toggle(l, 'cloche').extras).toEqual([]);
  });
  test('players keep their animal, and get a free one if they sent none', () => {
    const t = new Table([]), mine = 'cochon-roux-taches-bottes', look = (id: string) => t.room.players.find(p => p.id === id)!.look;
    t.do({ t: 'join', id: 'a', name: 'a', key: 'k', look: mine }).do({ t: 'join', id: 'b', name: 'b', key: 'k', look: 'junk' }).do({ t: 'join', id: 'c', name: 'c', key: 'k' });
    expect(look('a')).toBe(mine);
    expect([look('b'), look('c')]).toEqual([looks.spare(0), looks.spare(1)]);
    t.do({ t: 'look', id: 'b', look: mine }).do({ t: 'look', id: 'c', look: 'junk' });
    expect([look('b'), look('c')]).toEqual([mine, looks.spare(1)]);
    t.do({ t: 'start', id: 'a' }).do({ t: 'look', id: 'b', look: looks.spare(3) });
    expect(look('b')).toBe(mine);
    expect(view(t.room, 'c', t.now).players.map(p => p.look)).toEqual([mine, mine, looks.spare(1)]);
  });
});

class Table {
  now = 1_000_000; seed = 1; n = 0; room: Room; effects: string[] = [];
  q: Question = { id: 'q', text: 'Capitale ?', answers: ['Paris'], difficulty: 60 };
  estimate: { id: string; text: string; answer: number; unit: string } | null = { id: 'e', text: 'Combien ?', answer: 100, unit: 'km' };
  constructor(names: string[], solo = false, open = false) { this.room = newRoom('ABCDEF', solo, open); for (const id of names) this.do({ t: 'join', id, name: id, key: 'k' }); }
  random = () => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647;
  do(e: Event): this {
    for (const f of apply(this.room, e, this)) {
      this.effects.push(f.t);
      if (f.t === 'estimate') this.do({ t: 'estimate', estimate: this.estimate });
      if (f.t === 'pick') this.do({ t: 'question', question: { ...this.q, id: 'q' + this.n++ } });
    }
    return this;
  }
  late() { this.now = this.room.deadline + 1000; return this.do({ t: 'tick' }); }
  /** Goes to the question. The players named here play a joker at once. */
  ask(...jokers: string[]) {
    const id = this.room.masterId;
    this.do({ t: 'choose', id, theme: this.room.offered[0], band: 'moyen' });
    expect(this.room.phase).toBe('question');
    for (const j of jokers) this.do({ t: 'joker', id: j });
    return this;
  }
  /** Plays whole rounds, each master choosing in turn, and says who they were. */
  rounds(n: number) {
    const masters: string[] = [];
    for (let i = 0; i < n; i++) { masters.push(this.room.masterId); this.ask(); for (const p of this.room.players) this.lock(p.id, 'x'); this.late(); }
    return masters;
  }
  lock(id: string, text: string) { return this.do({ t: 'lock', id, text }); }
  vote(id: string, ballot: number, yes: boolean) { return this.do({ t: 'vote', id, ballot, yes }); }
  gain(id: string) { return this.room.entries[id].gain; }
  verdicts() { return Object.values(this.room.entries).map(e => e.verdict); }
}
const start = (...n: string[]) => new Table(n).do({ t: 'start', id: n[0] });

test('needs two players, and only the host starts', () => {
  expect(new Table(['a']).do({ t: 'start', id: 'a' }).room.phase).toBe('lobby');
  expect(new Table(['a', 'b']).do({ t: 'start', id: 'b' }).room.phase).toBe('lobby');
  expect(start('a', 'b').room.phase).toBe('choice');
  expect(new Table(['a'], true).do({ t: 'start', id: 'a' }).room.phase).toBe('choice');
});

test('scoring: points, rare find, joker won and lost', () => {
  const t = start('a', 'b', 'c').ask('a', 'b').lock('a', 'paris').lock('b', 'Rome').lock('c', '');
  expect(t.room.phase).toBe('reveal');
  expect(['a', 'b', 'c'].map(x => t.gain(x))).toEqual([10, 0, 0]);
  expect(view(t.room, 'a', 0).players.map(p => p.score)).toEqual([10, 0, 0]);
  t.late();
  expect(t.room.players.map(p => p.score)).toEqual([10, 0, 0]);
  expect(t.room.round).toBe(2);
});

test('no rare find with two players, and at most two jokers', () => {
  const t = start('a', 'b');
  for (let i = 0; i < 4; i++) {
    t.ask('a').lock('a', 'Paris').lock('b', 'Rome');
    expect(t.gain('a')).toBe(i < 2 ? 5 : 3);
    t.late();
  }
});

test('a joker pays by the share of opponents who fail, and only if you are right', () => {
  const play = (n: number, mine: string, failing: number) => {
    const ids = Array.from({ length: n }, (_, i) => 'p' + i), t = start(...ids).ask('p0');
    ids.forEach((id, i) => t.lock(id, i === 0 ? mine : i <= failing ? (i % 2 ? 'Rome' : '') : 'Paris'));
    return t.room.entries.p0;
  };
  expect([0, 1, 2, 3, 4].map(n => jokerBonus(n, 4))).toEqual([0, 0, 2, 4, 6]);
  expect([5, 6, 8, 9, 10, 11].map(n => jokerBonus(n, 11))).toEqual([0, 2, 2, 4, 4, 6]);
  expect([jokerBonus(0, 1), jokerBonus(1, 1), jokerBonus(1, 2), jokerBonus(2, 2), jokerBonus(0, 0)]).toEqual([0, 2, 2, 6, 0]);
  expect(play(4, 'Paris', 2)).toMatchObject({ gain: 5, bonus: 2 });
  expect(play(4, 'Paris', 1)).toMatchObject({ gain: 3, bonus: 0 });
  expect(play(4, 'Paris', 0)).toMatchObject({ gain: 3, bonus: 0 });
  expect(play(6, 'Paris', 5)).toMatchObject({ gain: 10, bonus: 6, rare: true });
  expect(play(4, 'Rome', 3)).toMatchObject({ gain: 0, bonus: 0 });
});

test('a joker is played during the question, even after locking in, hidden from the others until the reveal, and only once', () => {
  const t = start('a', 'b').do({ t: 'joker', id: 'a' });
  expect(t.room.players[0].jokers).toBe(0);
  t.ask().lock('a', 'Paris').do({ t: 'joker', id: 'a' }).do({ t: 'joker', id: 'a' });
  const seen = (id: string) => view(t.room, id, 0).players.map(p => p.joker);
  expect([seen('a'), seen('b')]).toEqual([[true, false], [false, false]]);
  expect(view(t.room, 'a', 0).you).toMatchObject({ joker: true, jokersLeft: 1 });
  expect(t.lock('b', 'x').do({ t: 'joker', id: 'b' }).room.entries.b.joker).toBe(false);
  expect(t.gain('a')).toBe(5);
  expect(seen('b')).toEqual([true, false]);
});

test('reactions are for those who wait, never alone', () => {
  const t = start('a', 'b').ask().do({ t: 'join', id: 'z', name: 'z', key: 'k' }), can = () => ['a', 'b', 'z', 'x'].map(id => canReact(t.room, id));
  expect(can()).toEqual([false, false, true, false]);
  t.lock('a', 'x');
  expect(can()).toEqual([true, false, true, false]);
  t.room.phase = 'guess';
  expect(can()).toEqual([true, false, true, false]);
  expect(canReact(new Table(['a'], true).do({ t: 'start', id: 'a' }).room, 'a')).toBe(false);
  expect(canReact(new Table(['a', 'b']).room, 'a')).toBe(false);
});

test('a joker stays hidden during the vote', () => {
  const t = start('a', 'b').ask('a').lock('a', 'Parys').lock('b', 'x');
  expect(t.room.phase).toBe('vote');
  expect(view(t.room, 'b', 0).players.map(p => p.joker)).toEqual([false, false]);
});

test('someone who left is no prize, and a contest won takes the bonus back', () => {
  const t = start('a', 'b', 'c').ask('a').do({ t: 'leave', id: 'c' }).lock('a', 'Paris').lock('b', 'Lutèce');
  expect(t.room.entries.a.bonus).toBe(2);
  t.do({ t: 'contest', id: 'b' }).late().vote('a', 0, true);
  expect(t.room.entries.a.bonus).toBe(0);
});

test('no jokers alone, nor when the host turns them off', () => {
  const solo = new Table(['a'], true).do({ t: 'start', id: 'a' }).ask('a');
  expect(solo.room.entries.a.joker).toBe(false);
  const off = new Table(['a', 'b']).do({ t: 'configure', id: 'a', options: { jokers: false } }).do({ t: 'start', id: 'a' }).ask('a');
  expect(view(off.room, 'a', 0).you).toMatchObject({ joker: false, jokersLeft: 0 });
});

test('only the round master picks, and it rotates', () => {
  const t = start('a', 'b');
  expect(t.room.masterId).toBe('a');
  t.do({ t: 'choose', id: 'b', theme: t.room.offered[0], band: 'facile' });
  expect(t.room.phase).toBe('choice');
  t.ask().lock('a', 'x').lock('b', 'y').late();
  expect(t.room.masterId).toBe('b');
});

test('theme and difficulty are one choice, on one timer', () => {
  const t = start('a', 'b'), [, theme] = t.room.offered;
  expect(t.room.offered.length).toBe(3);
  expect(t.room.deadline).toBe(t.now + 15_000);
  t.do({ t: 'choose', id: 'a', theme: 'inconnu', band: 'facile' }).do({ t: 'choose', id: 'a', theme, band: 'x' as never });
  expect(t.room.phase).toBe('choice');
  t.do({ t: 'choose', id: 'a', theme, band: 'difficile' });
  expect(t.room).toMatchObject({ phase: 'question', theme, band: 'difficile' });
  const slow = start('a', 'b'), offered = slow.room.offered;
  expect(slow.late().room.phase).toBe('question');
  expect(offered).toContain(slow.room.theme);
});

test('nothing secret is sent before the reveal', () => {
  const t = start('a', 'b').ask().lock('a', 'Lyon');
  const seen = JSON.stringify(view(t.room, 'b', 0));
  for (const secret of ['Paris', 'Lyon', '"key"', '"answers"']) expect(seen).not.toContain(secret);
  expect(view(t.room, 'a', 0).you!.text).toBe('Lyon');
});

test('close answers go to a vote: the majority decides, a tie accepts, nobody judges themselves', () => {
  const open = () => start('a', 'b', 'c').ask().lock('a', 'Parys').lock('b', 'x').lock('c', 'y');
  const t = open();
  expect(t.room.phase).toBe('vote');
  t.vote('a', 0, true);
  expect(t.room.ballots[0].votes).toEqual({});
  t.vote('b', 0, true).vote('c', 0, false);
  expect(t.room.phase).toBe('reveal');
  expect(t.room.entries.a.verdict).toBe('ok');
  expect(t.effects).toContain('alias');
  expect(open().vote('b', 0, false).vote('c', 0, false).room.entries.a.verdict).toBe('wrong');
  expect(open().late().room.entries.a.verdict).toBe('ok');
});

test('a wrong answer can be contested once, and points are corrected', () => {
  const t = start('a', 'b').ask().lock('a', 'Lutèce').lock('b', 'Paris');
  expect(t.gain('a')).toBe(0);
  expect(view(t.room, 'a', 0).you!.canContest).toBe(true);
  t.do({ t: 'contest', id: 'a' }).late();
  expect(t.room.phase).toBe('vote');
  t.vote('b', 0, true);
  expect(t.room.phase).toBe('reveal');
  expect(t.gain('a')).toBe(3);
  t.do({ t: 'contest', id: 'a' });
  expect(t.room.ballots.length).toBe(1);
  expect(t.late().room.players[0].score).toBe(3);
});

test('auto mode accepts typos and refuses partial answers', () => {
  const t = new Table(['a', 'b']).do({ t: 'configure', id: 'a', options: { mode: 'auto' } });
  t.q.answers = ['Eric Zemmour'];
  t.do({ t: 'start', id: 'a' }).ask().lock('a', 'eric zemour').lock('b', 'Zemmour');
  expect(t.verdicts()).toEqual(['ok', 'wrong']);
});

test('arbitre: the host alone judges, except their own answer', () => {
  const t = new Table(['a', 'b', 'c']).do({ t: 'configure', id: 'a', options: { mode: 'arbitre' } }).do({ t: 'start', id: 'a' }).ask();
  t.lock('a', 'Pariss').lock('b', 'Parys').lock('c', 'z').vote('c', 1, true);
  expect(t.room.ballots[1].votes).toEqual({});
  t.vote('a', 1, false).vote('b', 0, true).vote('c', 0, true);
  expect(t.verdicts()).toEqual(['ok', 'wrong', 'wrong']);
});

test('time runs out: what was typed counts', () => {
  const t = start('a', 'b').ask().do({ t: 'draft', id: 'a', text: 'Paris' });
  t.now = t.room.deadline + 100;
  expect(t.do({ t: 'tick' }).room.phase).toBe('question');
  t.late();
  expect([t.gain('a'), t.gain('b')]).toEqual([3, 0]);
});

test('someone offline does not block the others, and can come back', () => {
  const t = start('a', 'b', 'c').ask().lock('a', 'x').lock('b', 'y').do({ t: 'offline', id: 'c' });
  expect(t.room.phase).toBe('question');  // maybe just a reload
  t.now += 9000;
  expect(t.do({ t: 'tick' }).room.phase).toBe('reveal');
  t.do({ t: 'online', id: 'c' }).late();
  expect(t.room.entries.c).toBeDefined();
});

test('a latecomer watches, then plays unranked', () => {
  const t = start('a', 'b').ask().do({ t: 'join', id: 'z', name: 'a', key: 'k' });
  expect(t.room.players[2].name).toBe('a 2');
  t.lock('z', 'Paris').lock('a', 'x').lock('b', 'y');
  expect(t.room.phase).toBe('reveal');
  t.late();
  expect(t.room.entries.z).toBeDefined();
  t.room.players[2].score = 99;
  expect(ranking(t.room).at(-1)!.id).toBe('z');
});

test('the host role moves on', () => {
  const t = start('a', 'b').do({ t: 'offline', id: 'a' });
  t.now += 31_000;
  expect(t.do({ t: 'tick' }).room.hostId).toBe('b');
  expect(new Table(['a', 'b']).do({ t: 'leave', id: 'a' }).room.hostId).toBe('b');
});

test('everyone may leave at any point without breaking the room', () => {
  const t = start('a', 'b').ask().do({ t: 'leave', id: 'a' }).do({ t: 'leave', id: 'b' });
  for (let i = 0; i < 5; i++) t.late();
  expect(t.room.players.every(p => p.left)).toBe(true);
});

test('a full game with nobody acting still ends, then restarts', () => {
  const t = start('a', 'b');
  for (let i = 0; t.room.phase !== 'final' && i < 200; i++) t.late();
  expect(t.room.round).toBe(11);
  expect(new Set(t.room.used).size).toBe(12);  // eleven, and the tie-break
  expect(t.do({ t: 'again', id: 'a' }).room.phase).toBe('lobby');
});

describe('laps: everyone chooses equally often', () => {
  const laps = (n: number, ...names: string[]) => new Table(names).do({ t: 'configure', id: 'a', options: { laps: n } }).do({ t: 'start', id: 'a' });
  test('the size of the table sets the length', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 12].map(lapsFor)).toEqual([5, 5, 3, 2, 2, 2, 1, 1]);
    expect(view(new Table(['a', 'b', 'c', 'd']).room, 'a', 0).total).toBe(9);
  });
  test('two laps of three, then the finale, then the end', () => {
    const t = laps(2, 'a', 'b', 'c');
    expect(view(t.room, 'a', 0)).toMatchObject({ round: 1, total: 7 });
    expect(t.rounds(6)).toEqual(['a', 'b', 'c', 'a', 'b', 'c']);
    expect(view(t.room, 'a', 0)).toMatchObject({ round: 7, total: 7, finale: true, phase: 'choice' });
  });
  test('someone away chooses later in the lap, or not at all', () => {
    const t = laps(1, 'a', 'b', 'c').ask().do({ t: 'offline', id: 'b' });
    t.now += 9000;
    t.lock('a', 'x').lock('c', 'x').late();
    expect(t.room.masterId).toBe('c');
    const back = structuredClone(t.room);
    t.ask().lock('a', 'x').lock('c', 'x').late();
    expect(t.room.finale).toBe(true);
    t.room = back;
    t.do({ t: 'online', id: 'b' });
    expect(t.rounds(1)).toEqual(['c']);
    expect(t.room.masterId).toBe('b');
  });
  test('someone who leaves takes their turns away', () => {
    const t = laps(2, 'a', 'b', 'c').do({ t: 'leave', id: 'c' });
    expect(view(t.room, 'a', 0).total).toBe(5);
    expect(t.rounds(4)).toEqual(['a', 'b', 'a', 'b']);
    expect(t.room.finale).toBe(true);
  });
  test('a latecomer chooses from the next lap on', () => {
    const t = laps(2, 'a', 'b').do({ t: 'join', id: 'z', name: 'z', key: 'k' });
    expect(t.rounds(5)).toEqual(['a', 'b', 'a', 'b', 'z']);
    expect(t.room.finale).toBe(true);
  });
  test('a round without a question is given back, finale included', () => {
    const t = laps(1, 'a', 'b'), none = () => {
      t.room.phase = 'loading';
      t.do({ t: 'question', question: null });
    };
    none();
    expect(t.room).toMatchObject({ masterId: 'a', round: 1, phase: 'choice' });
    expect(t.rounds(2)).toEqual(['a', 'b']);
    none();
    expect(t.room).toMatchObject({ finale: true, round: 3, phase: 'choice' });
  });
  test('alone: ten questions and no finale', () => {
    const t = new Table(['a'], true).do({ t: 'start', id: 'a' });
    expect(view(t.room, 'a', 0).total).toBe(10);
    t.rounds(10);
    expect(t.room).toMatchObject({ phase: 'final', round: 10 });
  });
});

describe('la dernière tournée', () => {
  const finale = () => { const t = new Table(['a', 'b', 'c']).do({ t: 'configure', id: 'a', options: { laps: 1 } }).do({ t: 'start', id: 'a' }); t.rounds(3); return t; };
  test('the table votes, the most votes win, and the question is moyen', () => {
    const t = finale(), [x, y] = t.room.offered;
    t.do({ t: 'theme', id: 'a', theme: x }).do({ t: 'theme', id: 'a', theme: y }).do({ t: 'theme', id: 'b', theme: x }).do({ t: 'theme', id: 'c', theme: 'nope' });
    expect(view(t.room, 'c', 0).tally).toEqual([1, 1, 0]);
    expect(t.room.phase).toBe('choice');
    t.do({ t: 'theme', id: 'c', theme: y });
    expect(t.room).toMatchObject({ phase: 'question', theme: y, band: 'moyen' });
  });
  test('a tie is drawn among the leaders, and silence still gives a theme', () => {
    const t = finale(), [x, y] = t.room.offered;
    t.do({ t: 'theme', id: 'a', theme: x }).do({ t: 'theme', id: 'b', theme: y }).late();
    expect([x, y]).toContain(t.room.theme);
    const quiet = finale(), offered = [...quiet.room.offered];
    expect(offered).toContain(quiet.late().room.theme);
    expect(quiet.room.band).toBe('moyen');
  });
  test('points and the rare find double, the joker bonus does not', () => {
    const t = finale().late().do({ t: 'joker', id: 'a' });
    expect(view(t.room, 'a', 0).question!.points).toBe(6);
    t.lock('a', 'Paris').lock('b', 'x').lock('c', 'x');
    expect(t.room.entries.a).toMatchObject({ gain: 14, bonus: 6, rare: true });
    expect(t.late().room).toMatchObject({ phase: 'final', round: 4 });
    expect(t.room.players[0].score).toBe(14);
  });
});

describe('a tie for first place', () => {
  /** Everyone answers nothing for the whole game, then the players named here are right in the finale. */
  const end = (names: string[], ...right: string[]) => {
    const t = new Table(names).do({ t: 'configure', id: names[0], options: { laps: 1 } }).do({ t: 'start', id: names[0] });
    t.rounds(names.length);
    t.late();
    for (const n of names) t.lock(n, right.includes(n) ? 'Paris' : 'x');
    expect(t.room.phase).toBe('reveal');
    return t.late();
  };
  test('no tie, no extra question', () => {
    expect(end(['a', 'b', 'c'], 'a').room).toMatchObject({ phase: 'final', winners: [] });
    expect(end(['a', 'b', 'c'], 'a').effects).not.toContain('estimate');
  });
  test('the closest number wins, and points do not move', () => {
    const t = end(['a', 'b', 'c'], 'a', 'b');
    expect(t.room).toMatchObject({ phase: 'guess', tie: { n: 1, pids: ['a', 'b'] } });
    t.lock('a', '80').lock('b', '1 10').lock('c', '100');
    expect(t.room).toMatchObject({ phase: 'closest', tie: { closest: ['b'] } });  // c was only guessing for fun
    const v = view(t.room, 'c', 0);
    expect(v.players.map(p => p.guess)).toEqual([80, 110, 100]);
    expect(v.estimate!.answer).toBe(100);
    for (const id of ['a', 'b', 'c']) t.do({ t: 'ready', id });
    expect(t.room).toMatchObject({ phase: 'final', winners: ['b'] });
    expect(ranking(t.room).map(p => [p.id, p.score])).toEqual([['b', 6], ['a', 6], ['c', 0]]);
  });
  test('guesses and the answer stay hidden until everyone is done', () => {
    const t = end(['a', 'b', 'c'], 'a', 'b').lock('a', '987654');
    expect(JSON.stringify(view(t.room, 'b', 0))).not.toContain('987654');
    expect(view(t.room, 'b', 0).estimate!.answer).toBeNull();
    expect(t.do({ t: 'joker', id: 'b' }).room.entries.b.joker).toBe(false);
  });
  test('equally close: another question, only for those still tied, and a shared win after three', () => {
    const t = end(['a', 'b', 'c'], 'a', 'b', 'c').lock('a', '90').lock('b', '110').lock('c', '1').late();
    expect(t.room).toMatchObject({ phase: 'guess', tie: { n: 2, pids: ['a', 'b'] } });
    for (let i = 0; i < 2; i++) t.lock('a', '90').lock('b', '110').lock('c', '1').late();
    expect(t.room).toMatchObject({ phase: 'final', winners: ['a', 'b'] });
  });
  test('not answering loses, and silence from all asks again', () => {
    const t = end(['a', 'b'], 'a', 'b').lock('a', 'beaucoup').lock('b', '999999');
    expect(t.room.tie!.closest).toEqual(['b']);
    const quiet = end(['a', 'b'], 'a', 'b').late().late();
    expect(quiet.room).toMatchObject({ phase: 'guess', tie: { n: 2, pids: ['a', 'b'] } });
  });
  test('what was typed counts when time runs out', () => {
    expect(end(['a', 'b'], 'a', 'b').do({ t: 'draft', id: 'a', text: '5' }).late().room.tie!.closest).toEqual(['a']);
  });
  test('the only tied player still at the table wins', () => {
    const during = end(['a', 'b', 'c'], 'a', 'b').do({ t: 'leave', id: 'a' }).lock('b', '').lock('c', '').late();
    expect(during.room).toMatchObject({ phase: 'final', winners: ['b'] });
    const before = new Table(['a', 'b', 'c']).do({ t: 'configure', id: 'a', options: { laps: 1 } }).do({ t: 'start', id: 'a' });
    before.rounds(3); before.late();
    before.lock('a', 'Paris').lock('b', 'Paris').lock('c', 'x').do({ t: 'leave', id: 'a' }).late();
    expect(before.room).toMatchObject({ phase: 'final', winners: ['b'] });
  });
  test('without a question they share the win', () => {
    const t = new Table(['a', 'b']);
    t.estimate = null;
    t.do({ t: 'start', id: 'a' });
    for (let i = 0; t.room.phase !== 'final' && i < 200; i++) t.late();
    expect(t.room.winners).toEqual(['a', 'b']);
  });
  test('numbers as people type them', () => {
    expect(['1 000', '1.000', '1000', '37,9', '37.9', ' 5 ', '', 'dix', '-3', '1e5'].map(toNumber)).toEqual([1000, 1000, 1000, 37.9, 37.9, 5, null, null, null, null]);
  });
  test('every question has a clear answer and a source', () => {
    expect(rows.length).toBeGreaterThanOrEqual(100);
    expect(new Set(rows.map(x => x.id)).size).toBe(rows.length);
    expect(new Set(rows.map(x => x.q)).size).toBe(rows.length);
    for (const x of rows) {
      expect(x.a, x.q).toBeGreaterThan(0);
      expect(toNumber(String(x.a)), x.q).toBe(x.a);
      expect(x.src, x.q).toMatch(/^(https:\/\/|Calcul : )/);
    }
  });
});

test('bad settings are refused', () => {
  const t = new Table(['a', 'b']).do({ t: 'configure', id: 'a', options: { laps: 999, seconds: NaN, themes: ['sport', '__proto__'], mode: 'x' as never } });
  expect(t.room.options).toMatchObject({ laps: 5, seconds: 30, mode: 'vote' });
  expect(t.room.options.themes.length).toBe(Object.keys(THEMES).length);
});

describe('public tables', () => {
  const open = (...names: string[]) => new Table(names, false, true);
  test('start by themselves, 30 s after the third player', () => {
    const t = open('a', 'b');
    expect(t.room.deadline).toBe(0);
    t.do({ t: 'start', id: 'a' });
    expect(t.room.phase).toBe('lobby');
    t.do({ t: 'join', id: 'c', name: 'c', key: 'k' });
    expect(t.room.deadline).toBe(t.now + 30_000);
    t.now += 10_000;
    t.do({ t: 'join', id: 'd', name: 'd', key: 'k' });
    expect(t.room.deadline).toBe(t.now + 20_000);
    expect(t.late().room.phase).toBe('choice');
  });
  test('start sooner when full, and wait again if players leave', () => {
    const t = open(...Array.from({ length: MAX_PLAYERS }, (_, i) => 'p' + i));
    expect(t.room.deadline).toBe(t.now + 5000);
    for (let i = 2; i < MAX_PLAYERS; i++) t.do({ t: 'leave', id: 'p' + i });
    expect(t.room.deadline).toBe(0);
  });
  test('nobody changes the settings', () => {
    const t = open('a', 'b', 'c').do({ t: 'configure', id: 'a', options: { laps: 3 } });
    expect(t.room.options.laps).toBe(0);
  });
  test('a lost player leaves the waiting table after a minute', () => {
    const t = open('a', 'b').do({ t: 'offline', id: 'b' });
    t.now += 61_000;
    expect(t.do({ t: 'tick' }).room.players.map(p => p.id)).toEqual(['a']);
  });
  test('someone silent for two questions is skipped until they come back', () => {
    const t = open('a', 'b', 'c').late();
    const round = () => { t.ask(); for (const id of ['a', 'b']) t.do({ t: 'lock', id, text: 'Paris' }); t.late().late(); };
    // c may be round master: choosing counts as a sign of life, so let the clock choose.
    const quiet = () => { if (t.room.masterId === 'c') { t.late(); for (const id of ['a', 'b']) t.do({ t: 'lock', id, text: 'Paris' }); t.late().late(); } else round(); };
    quiet(); quiet();
    expect(view(t.room, 'c', t.now).you).toMatchObject({ idle: true, watching: true });
    t.ask().do({ t: 'lock', id: 'a', text: 'Paris' }).do({ t: 'lock', id: 'b', text: 'Paris' });
    expect(t.room.phase).toBe('reveal');
    t.do({ t: 'back', id: 'c' }).late();
    expect(view(t.room, 'c', t.now).you).toMatchObject({ idle: false, watching: false });
  });
  test('end when only one player is left', () => {
    const t = open('a', 'b', 'c').late().ask().do({ t: 'leave', id: 'b' }).do({ t: 'leave', id: 'c' });
    t.do({ t: 'lock', id: 'a', text: 'Paris' }).do({ t: 'ready', id: 'a' });
    expect(t.room.phase).toBe('final');
  });
  test('accounts stay out of what players receive', () => {
    const t = open('a', 'b').do({ t: 'join', id: 'c', name: 'c', key: 'k', account: 'secret-account' });
    expect(JSON.stringify(view(t.room, 'a', t.now))).not.toContain('secret-account');
  });
});
