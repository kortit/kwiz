import '@fontsource/caveat-brush/latin-400.css';
import '@fontsource/cabin/latin-500.css';
import '@fontsource/cabin/latin-700.css';
import './room.css';
import './game.css';
import { render, type ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BANDS, JOKER_EACH, MAX_PLAYERS, MAX_TEXT, MIN_PUBLIC, REACT_EVERY, REACTIONS, type Mode, type Reaction, type View } from '../../../packages/rules/game.ts';
import { THEMES } from '../../../packages/rules/themes.ts';
import * as account from './account.ts';
import { act, clearError, comeBack, enter, leave, onReaction, returning as isReturning, serverNow, subscribe, wake, type State } from './net.ts';
import { Cross, Google, Joker as JokerIcon, Moon, Nothing, Pen, REACTION_ICONS, Sun, Tick } from './icons.tsx';
import * as fx from './fx.ts';
import * as scene from './scene.js';

const $ = (id: string) => document.getElementById(id)!;
const BAND = { facile: 'Facile', moyen: 'Moyen', difficile: 'Difficile' } as const;
const WORTH = { facile: '1 à 3 points', moyen: '3 ou 4 points', difficile: '4 ou 5 points' } as const;
const pts = (n: number) => `${n} point${Math.abs(n) > 1 ? 's' : ''}`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const plain = (n: number) => String(n).replace('-', '−');
/** French puts a space before ? ! : ; and it must never start a line. */
const tidy = (s: string) => s.replace(/ ([?!:;»])/g, '\u00a0$1');
const rank = (i: number) => (i ? `${i + 1}e` : '1er');
const remember = (k: string, v?: string) => { try { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k) ?? ''; } catch { return ''; } };

type Player = View['players'][number];
type Dialog = { kind: 'create' } | { kind: 'solo' } | { kind: 'public' } | { kind: 'join'; code: string } | { kind: 'me' };

/* ------------------------------------------------ the customers at the bar */
const SEATS = [1, 0, 2];  // Tom first, then Léa, then Inès
/** Who sits where, by player, to know whose head a reaction comes from. */
const seated = new Map<string, number>();
function paint(v: View | null) {
  seated.clear();
  if (!v) { for (const i of SEATS) { scene.write(i, '', ''); scene.feel(i, ''); } return; }
  const others = v.players.filter(p => p.id !== v.you?.id && !p.left), me = v.players.find(p => p.id === v.you?.id);
  // With more than three opponents, each round puts the next three in front.
  const shift = others.length > 3 ? ((Math.max(1, v.round) - 1) * 3) % others.length : 0;
  SEATS.forEach((seat, k) => {
    const p: Player | undefined = k < others.length ? others[(k + shift) % others.length] : undefined;
    if (!p) {
      // Empty seats are regulars: they hold a blank slate, and react to you when you practise alone.
      scene.write(seat, '', '');
      scene.feel(seat, v.solo && v.phase === 'reveal' && me?.answer ? (me.answer.verdict === 'ok' ? 'happy' : 'sad') : '');
      return;
    }
    seated.set(p.id, seat);
    const a = p.answer, joker = p.joker ? ' joked' : '';
    if (!p.connected) scene.write(seat, p.name, 'absent', 'wait');
    else if (p.watching) scene.write(seat, p.name, 'regarde', 'wait');
    else if (v.phase === 'choice') scene.write(seat, p.name, p.id === v.masterId ? 'choisit…' : '', 'wait');
    else if (v.phase === 'question') scene.write(seat, p.name, p.locked ? 'prêt !' : '…', 'wait' + joker);
    else if (v.phase === 'vote') scene.write(seat, p.name, '?', 'wait' + joker);
    else if (v.phase === 'reveal') scene.write(seat, p.name, a?.text || 'rien', (a?.verdict === 'ok' ? 'yes' : a?.verdict === 'none' ? 'wait' : 'no') + joker);
    else if (v.phase === 'final') scene.write(seat, p.name, p.late ? pts(p.score) : rank(v.players.indexOf(p)), 'yes place');
    else scene.write(seat, p.name, '');
    scene.feel(seat, v.phase === 'question' && !p.locked && p.connected && !p.watching ? 'write'
      : v.phase === 'reveal' && a ? (a.verdict === 'ok' ? 'happy' : 'sad') : v.phase === 'final' && v.players.indexOf(p) === 0 ? 'happy' : '');
  });
}

/* ------------------------------------------------ reactions */
const REACTION_NAMES: Record<Reaction, string> = { sante: 'Santé !', rire: 'Ha ha !', hmm: 'Hmm…', vite: 'Alors ?' };
/** A reaction flies up from a point of the screen, with the sender's name unless it's yours. */
function float(kind: Reaction, x: number, y: number, who = '') {
  const all = $('floats'), el = document.createElement('div'), Icon = REACTION_ICONS[kind];
  if (!Icon || all.childElementCount >= 30) return;
  el.style.cssText = `left:${x}px;top:${y}px;--lean:${Math.round(Math.random() * 60 - 30)}px`;
  render(<><Icon />{who && <b>{who}</b>}</>, el);
  all.append(el);
  setTimeout(() => { render(null, el); el.remove(); }, 2200);
}
function received(v: View | null, id: string, kind: Reaction) {
  const p = v?.players.find(x => x.id === id);
  if (!p) return;
  const card = $('card').getBoundingClientRect(), left = scene.wide.matches ? card.right : 0, seat = seated.get(id);
  const b = seat === undefined ? null : scene.spot(seat);
  // More than three opponents don't all have a seat: the others react from the middle of the room.
  const x = b ? b.left + b.width / 2 : left + (innerWidth - left) * (.3 + .4 * Math.random()), y = b ? b.top : (scene.wide.matches ? innerHeight : card.top) * .55;
  float(kind, Math.min(innerWidth - 50, Math.max(left + 50, x)), Math.max(innerWidth > 600 ? 130 : 190, y), p.name);
}
let sent = 0;
/** Something to do while the others finish. */
function React({ v }: { v: View }) {
  if (v.solo || !v.you) return null;
  const send = (kind: Reaction, from: Element) => {
    if (Date.now() - sent < REACT_EVERY) return;
    sent = Date.now();
    const b = from.getBoundingClientRect();
    float(kind, b.left + b.width / 2, b.top);
    act({ t: 'react', kind });
  };
  return <div class="reacts" role="group" aria-label="Réagir en attendant">{REACTIONS.map(k => { const Icon = REACTION_ICONS[k];
    return <button type="button" onClick={e => send(k, e.currentTarget)}><Icon />{REACTION_NAMES[k]}</button>; })}</div>;
}

/* ------------------------------------------------ small parts */
function Clock({ v, bar }: { v: View; bar?: number }) {
  const [, again] = useState(0);
  useEffect(() => { const t = setInterval(() => again(n => n + 1), 200); return () => clearInterval(t); }, []);
  if (!v.deadline) return null;
  const left = Math.max(0, (v.deadline - serverNow()) / 1000);
  if (!bar) return <span class="clock">{Math.ceil(left)} s</span>;
  return <div class={`time ${left < 6 ? 'soon' : ''}`}><i style={{ transform: `scaleX(${Math.min(1, left / bar)})` }} /></div>;
}
function Head({ v, children, bar }: { v: View; children: ComponentChildren; bar?: number }) {
  return <><header><span>{children}</span><Clock v={v} /></header>{bar ? <Clock v={v} bar={bar} /> : null}</>;
}
const Waiting = ({ children }: { children: ComponentChildren }) => <p class="waiting" role="status">{children}</p>;

/* ------------------------------------------------ cards, one per phase */
type Me = { name: string; signed: boolean };
const Name = ({ value, set, label = 'Ton prénom ou pseudo' }: { value: string; set: (s: string) => void; label?: string }) =>
  <label>{label}<input class="name" value={value} onInput={e => set(e.currentTarget.value)} required maxLength={16} autoComplete="nickname" /></label>;
const toEntry = (d: Dialog, name: string, code = '') => enter(d.kind === 'public' ? { t: 'queue', token: account.session(), name }
  : d.kind === 'join' ? { t: 'join', code, name } : { t: 'create', name, solo: d.kind === 'solo' });

/** Asks for what is still missing before sitting down: a table code, or a nickname the first time. */
function Door({ d, me, rename, busy, error, close }: { d: Dialog; me: Me; rename: (n: string) => void; busy: boolean; error: string; close: () => void }) {
  const [name, setName] = useState(me.name), [code, setCode] = useState(d.kind === 'join' ? d.code : '');
  const go = (e: SubmitEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    rename(n);
    toEntry(d, n, code);
  };
  return <form class="door" onSubmit={go}>
    <h2>{{ create: 'Ouvrir une table', solo: "S'entraîner seul", public: 'Jouer en salon public', join: 'Rejoindre une table', me: '' }[d.kind]}</h2>
    {d.kind === 'join' && <label>Code de la table<input class="code" value={code} onInput={e => setCode(e.currentTarget.value.toUpperCase())} required maxLength={8} autoComplete="off" autoCapitalize="characters" spellcheck={false} /></label>}
    <Name value={name} set={setName} label={d.kind === 'public' ? 'Ton pseudo, visible de tous' : undefined} />
    {error && <p class="error" role="alert">{error}</p>}
    <div class="row">
      <button class="go" disabled={busy}>{busy ? 'Le bistrot ouvre…' : { create: 'Ouvrir la table', solo: 'Commencer', public: 'Trouver une table', join: "S'asseoir", me: '' }[d.kind]}</button>
      <button type="button" class="quiet" onClick={close}>Retour</button>
    </div>
  </form>;
}

const BLOCKED = 'Ton navigateur bloque la connexion. Essaie hors navigation privée.';
const Legal = () => <p class="hint legal">Google ne nous donne ni ton nom ni ton adresse e-mail. On garde ton pseudo et un code qui reconnaît ton compte. Tu pourras les supprimer dans ton profil.</p>;

function SignIn({ error, setError, close }: { error: string; setError: (s: string) => void; close: () => void }) {
  return <><h2>Jouer en salon public</h2>
    <p>Tu joues avec des inconnus, à partir de {MIN_PUBLIC} joueurs. Il faut un compte pour entrer.</p>
    {error && <p class="error" role="alert">{error}</p>}
    <div class="row"><button class="google" onClick={() => { account.goToGoogle('public').catch(() => setError(BLOCKED)); }}><Google />Continuer avec Google</button>
      <button class="quiet" onClick={close}>Retour</button></div><Legal /></>;
}

/** The player's nickname, and their account if they have one. */
function Profile({ me, rename, signedOut, error, setError, close }: { me: Me; rename: (n: string) => void; signedOut: () => void; error: string; setError: (s: string) => void; close: () => void }) {
  const [name, setName] = useState(me.name), [sure, setSure] = useState(false);
  const remove = async () => {
    if (!sure) return setSure(true);
    if (await account.remove()) { signedOut(); close(); } else setError("La suppression n'a pas marché. Réessaie.");
  };
  return <form class="door" onSubmit={e => { e.preventDefault(); if (name.trim()) { rename(name.trim()); close(); } }}>
    <h2>{me.name ? 'Ton profil' : 'Comment on t\'appelle ?'}</h2>
    <Name value={name} set={setName} label="Ton pseudo" />
    <p class="hint">{me.signed ? 'Enregistré sur ton compte : tu le retrouves sur tous tes appareils.' : 'Gardé sur cet appareil. Connecte-toi pour le retrouver partout.'}</p>
    {error && <p class="error" role="alert">{error}</p>}
    <div class="row"><button class="go">Enregistrer</button>
      {!me.signed && account.ready && <button type="button" class="google" onClick={() => { account.goToGoogle('menu').catch(() => setError(BLOCKED)); }}><Google />Se connecter avec Google</button>}
      <button type="button" class="quiet" onClick={close}>Retour</button></div>
    {me.signed ? <div class="row legal"><button type="button" class="link" onClick={() => { account.signOut(); signedOut(); close(); }}>Se déconnecter</button>
      <button type="button" class="link" onClick={remove}>{sure ? 'Confirmer la suppression' : 'Supprimer mon compte'}</button></div> : account.ready && <Legal />}
  </form>;
}

function Hall({ v }: { v: View }) {
  const n = v.players.filter(p => p.connected).length, miss = MIN_PUBLIC - n;
  return <><Head v={v} bar={v.deadline ? 30 : undefined}>Salon public</Head>
    <h2>{v.deadline ? 'La partie va commencer' : miss > 1 ? `Il manque ${miss} joueurs` : 'Il manque un joueur'}</h2>
    <ul class="people">{v.players.map(p => <li class={p.connected ? '' : 'off'}>{p.name}{p.id === v.you?.id && <small> toi</small>}</li>)}</ul>
    <Waiting>{v.deadline ? `Il reste de la place : jusqu'à ${MAX_PLAYERS} joueurs.` : `On commence à ${MIN_PUBLIC}. Garde cette page ouverte.`}</Waiting></>;
}

const Away = () => <><h2>Tu es toujours là ?</h2><p>Tu as laissé passer deux questions, alors la partie continue sans toi.</p>
  <button class="go wide" onClick={() => act({ t: 'back' })}>Je suis là</button></>;

function Lobby({ v }: { v: View }) {
  const host = v.hostId === v.you?.id, o = v.options, [copied, setCopied] = useState(false), n = v.players.filter(p => p.connected).length;
  const link = `${location.origin}/#${v.code}`;
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'Kwiz', text: `Rejoins ma table, code ${v.code}`, url: link });
      await navigator.clipboard.writeText(link);
      setCopied(true); setTimeout(() => setCopied(false), 2500);
    } catch { /* closed by the player */ }
  };
  const pick = (k: 'rounds' | 'seconds', values: number[], unit: string) => <select disabled={!host} value={o[k]} onChange={e => act({ t: 'configure', options: { [k]: Number(e.currentTarget.value) } })}>
    {values.map(x => <option value={x}>{x} {unit}</option>)}</select>;
  const toggle = (id: string) => act({ t: 'configure', options: { themes: o.themes.includes(id) ? o.themes.filter(t => t !== id) : [...o.themes, id] } });
  return <>
    <div class="invite"><div><small>Code de la table</small><strong>{v.code}</strong></div><button class="quiet" onClick={share}>{copied ? 'Lien copié' : 'Inviter'}</button></div>
    <ul class="people">{v.players.map(p => <li class={p.connected ? '' : 'off'}>{p.name}{p.id === v.hostId && <small> hôte</small>}{p.id === v.you?.id && <small> toi</small>}</li>)}</ul>
    <details open={scene.wide.matches}><summary>Réglages : {o.rounds} manches, {o.seconds} s{o.themes.length < Object.keys(THEMES).length ? `, ${o.themes.length} thèmes` : ''}</summary>
      {!host && <p class="hint">Seul l'hôte peut les changer.</p>}
      <div class="options">
        <label>Manches{pick('rounds', [3, 5, 10, 15, 20], '')}</label>
        <label>Temps par question{pick('seconds', [15, 20, 30, 45, 60], 's')}</label>
        <label>Réponses presque justes<select disabled={!host} value={o.mode} onChange={e => act({ t: 'configure', options: { mode: e.currentTarget.value as Mode } })}>
          <option value="vote">Les joueurs votent</option><option value="arbitre">L'hôte décide</option><option value="auto">Automatique</option></select></label>
        <label class="check"><input type="checkbox" disabled={!host} checked={o.jokers} onChange={e => act({ t: 'configure', options: { jokers: e.currentTarget.checked } })} />Jokers, trois chacun</label>
      </div>
      <fieldset disabled={!host}><legend>Thèmes, trois au minimum</legend>
        {Object.entries(THEMES).map(([id, t]) => <label class="chip"><input type="checkbox" checked={o.themes.includes(id)} onChange={e => { if (o.themes.length <= 3 && o.themes.includes(id)) e.currentTarget.checked = true; else toggle(id); }} /><span>{t.name}</span></label>)}</fieldset>
    </details>
    {host ? <button class="go wide" disabled={n < 2} onClick={() => act({ t: 'start' })}>{n < 2 ? 'Il faut au moins 2 joueurs' : 'Commencer la partie'}</button>
      : <Waiting>{v.players.find(p => p.id === v.hostId)?.name} lancera la partie.</Waiting>}
  </>;
}

/** Theme and difficulty in one go: three themes, three difficulties each. */
function Choice({ v }: { v: View }) {
  const mine = v.masterId === v.you?.id, who = v.players.find(p => p.id === v.masterId)?.name ?? '';
  return <><Head v={v}>Manche {v.round} sur {v.options.rounds}</Head>
    {mine ? <><h2>Choisis le thème et la difficulté</h2>
      <div class="picks">{v.offered.map(t => <div role="group" aria-labelledby={`pick-${t}`}><h3 id={`pick-${t}`}>{THEMES[t].name}</h3>
        {BANDS.map(b => <button onClick={() => act({ t: 'choose', theme: t, band: b })}>{BAND[b]}<small>{WORTH[b]}</small></button>)}</div>)}</div></>
      : <><Waiting>{who} choisit le thème et la difficulté.</Waiting><p class="offers">{v.offered.map(t => <span>{THEMES[t].name}</span>)}</p><React v={v} /></>}</>;
}

const About = ({ v }: { v: View }) => <>{THEMES[v.theme]?.name}, {BAND[v.band].toLowerCase()}, {pts(v.question!.points)}</>;

/** Played while the question is open. The big card lands on the screen, then the ribbon stays. */
function Joker({ v }: { v: View }) {
  const you = v.you!, before = useRef(you.joker), card = useRef<HTMLDivElement>(null), [landing, setLanding] = useState(false);
  useEffect(() => {
    if (!you.joker || before.current) return;
    before.current = true;
    setLanding(true);
    const t = setTimeout(() => setLanding(false), 1500);
    return () => clearTimeout(t);
  }, [you.joker]);
  useEffect(() => { if (landing) fx.play('joker', card.current); }, [landing]);
  return <>{you.joker ? <p class="ribbon"><JokerIcon /><b>Joker joué</b><span>+{JOKER_EACH} par joueur qui rate, si tu as juste</span></p>
    : you.jokersLeft > 0 && !you.watching && <button type="button" class="jbtn" onClick={() => act({ t: 'joker' })}><JokerIcon />
      <span><b>Jouer un joker (encore {you.jokersLeft})</b><small>+{JOKER_EACH} par joueur qui rate, si tu as juste</small></span></button>}
    {landing && createPortal(<div class="slam" aria-hidden="true"><div class="jcard" ref={card}><i /><JokerIcon /><b>Joker</b></div></div>, document.body)}</>;
}

function Ask({ v }: { v: View }) {
  const you = v.you!, [text, setText] = useState(you.text), box = useRef<HTMLInputElement>(null), timer = useRef(0);
  useEffect(() => { if (matchMedia('(hover: hover)').matches) box.current?.focus({ preventScroll: true }); return () => clearTimeout(timer.current); }, []);
  const type = (s: string) => {
    setText(s);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => act({ t: 'draft', text: s }), 250);
  };
  const lock = (e: SubmitEvent) => { e.preventDefault(); clearTimeout(timer.current); box.current?.blur(); act({ t: 'lock', text }); };
  const wait = v.players.filter(p => p.connected && !p.watching && !p.locked).map(p => p.name);
  return <><Head v={v} bar={v.options.seconds}><About v={v} /></Head>
    <h2>{tidy(v.question!.text)}</h2>
    {you.watching ? <Waiting>Tu joues à partir de la prochaine manche.</Waiting> : you.locked
      ? <><p class="mine">{you.text || 'Pas de réponse'}</p>{wait.length > 0 && <Waiting>On attend {wait.length > 3 ? `${wait.length} joueurs` : wait.join(', ')}.</Waiting>}{wait.length > 0 && <React v={v} />}</>
      : <form onSubmit={lock}>
        <div class="reply"><label class="sr" for="rep">Ta réponse</label>
          <input id="rep" ref={box} value={text} onInput={e => type(e.currentTarget.value)} placeholder="Écris ta réponse" maxLength={MAX_TEXT} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellcheck={false} enterkeyhint="send" />
          <button class="go">{text.trim() ? 'Valider' : 'Passer'}</button></div>
      </form>}
    <Joker v={v} /></>;
}

function Vote({ v }: { v: View }) {
  return <><Head v={v} bar={15}>Presque juste ?</Head>
    <h2>{tidy(v.question!.text)}</h2><p class="truth">La réponse attendue : <b>{v.question!.answer}</b></p>
    {v.ballots.map(b => <div class="ballot"><q>{b.text}</q>
      {b.canVote ? <div class="row"><button class={b.vote === true ? 'go' : 'quiet'} aria-pressed={b.vote === true} onClick={() => act({ t: 'vote', ballot: b.i, yes: true })}>On accepte</button>
        <button class={b.vote === false ? 'go' : 'quiet'} aria-pressed={b.vote === false} onClick={() => act({ t: 'vote', ballot: b.i, yes: false })}>On refuse</button></div>
        : <span class="hint">{b.mine ? 'Ta réponse : les autres décident.' : "L'hôte décide."}</span>}</div>)}
    {!v.ballots.some(b => b.canVote && b.vote === null) && <React v={v} />}</>;
}

function Reveal({ v }: { v: View }) {
  const me = v.players.find(p => p.id === v.you?.id), a = me?.answer, ready = v.ready.includes(v.you?.id ?? ''), [reported, setReported] = useState(false), banner = useRef<HTMLDivElement>(null);
  const how = a?.verdict === 'ok' ? 'good' : a?.verdict === 'wrong' ? 'bad' : 'none';
  useEffect(() => { if (a && how !== 'none') fx.play(how, banner.current, a.bonus > 0 || a.rare); }, []);
  const shown = useRef(Date.now()), next = !v.you?.watching && !ready;
  useEffect(() => {
    if (!next) return;
    const key = (e: KeyboardEvent) => {
      // A focused button already answers to the space bar.
      if (e.code !== 'Space' || (e.target as Element).closest('button,input,select,summary')) return;
      e.preventDefault();
      // Someone still typing when time ran out must not skip the reveal.
      if (!e.repeat && Date.now() - shown.current > 1000) act({ t: 'ready' });
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [next]);
  const title = how === 'good' ? (a!.bonus ? 'Joker gagnant !' : a!.rare ? 'Trouvaille !' : 'Bien vu !') : a?.verdict === 'none' ? 'Pas de réponse' : 'Raté !';
  const more = how !== 'good' ? (a?.joker ? 'Le joker est perdu.' : '')
    : [a!.rare && 'Personne d\'autre ne l\'avait.', a!.bonus > 0 && `Bonus du joker : +${a!.bonus}.`, a!.joker && !a!.bonus && 'Personne n\'a raté : pas de bonus.'].filter(Boolean).join(' ');
  const others = v.players.filter(p => p.answer && p.id !== me?.id);
  return <><Head v={v}><About v={v} /></Head>
    {a && <div class={`verdict ${how}`} role="status" ref={banner}>{how === 'good' ? <Tick /> : how === 'bad' ? <Cross /> : <Nothing />}
      <div><b>{title}</b>{more && <small>{more}</small>}</div>{(a.gain !== 0 || how !== 'none') && <em>{a.joker && <JokerIcon />}{signed(a.gain)}</em>}</div>}
    <p class="question">{tidy(v.question!.text)}</p>
    <p class="truth big">{v.question!.answer}</p>
    {a?.verdict === 'wrong' && <p class="yours">Tu avais écrit « <s>{a.text}</s> ».</p>}
    {others.length > 0 && <ul class="answers">{others.map(p => { const o = p.answer!, right = o.verdict === 'ok'; return <li class={right ? 'right' : ''}>{right ? <Tick /> : o.verdict === 'none' ? <Nothing /> : <Cross />}<b>{p.name}</b>
      <span class={right ? '' : o.text ? 'miss' : 'hint'}>{o.text || 'rien'}</span><em class={o.gain > 0 ? 'up' : o.gain < 0 ? 'down' : ''}>{o.joker && <JokerIcon />}{signed(o.gain)}</em></li>; })}</ul>}
    {ready && <React v={v} />}
    <div class="row">
      {!v.you?.watching && <button class="go" disabled={ready} aria-keyshortcuts="Space" onClick={() => act({ t: 'ready' })}>{ready ? 'On attend les autres' : v.round === v.options.rounds ? 'Voir le classement' : 'Manche suivante'}</button>}
      {v.you?.canContest && <button class="quiet" onClick={() => act({ t: 'contest' })}>Contester</button>}
      {v.you?.contested && <span class="hint">On vote juste après.</span>}
      <button class="link" disabled={reported} onClick={() => { act({ t: 'report' }); setReported(true); }}>{reported ? 'Merci, c\'est noté' : 'Signaler la question'}</button>
    </div></>;
}

function Final({ v }: { v: View }) {
  const host = v.hostId === v.you?.id, me = v.players.findIndex(p => p.id === v.you?.id), max = v.options.rounds;
  return <><h2>{v.solo ? `Terminé : ${pts(v.players[0]?.score ?? 0)}` : me === 0 ? 'Tu gagnes la partie !' : `${v.players[0]?.name} gagne la partie !`}</h2>
    <ol class="ranks">{v.players.map((p, i) => <li class={p.id === v.you?.id ? 'me' : ''}><b>{p.late ? '–' : rank(i)}</b><span>{p.name}{p.late && <small> arrivé en cours</small>}</span><small>{p.correct} sur {max}</small><em>{plain(p.score)}</em></li>)}</ol>
    <div class="row">{host || v.public ? <button class="go" onClick={() => act({ t: 'again' })}>{v.solo ? 'Rejouer' : 'Rejouer ensemble'}</button> : <Waiting>{v.players.find(p => p.id === v.hostId)?.name} peut relancer une partie.</Waiting>}
      <button class="quiet" onClick={leave}>Quitter</button></div></>;
}

function Card({ v }: { v: View }) {
  if (v.you?.idle && v.phase !== 'final') return <Away />;
  switch (v.phase) {
    case 'lobby': return v.public ? <Hall v={v} /> : <Lobby v={v} />;
    case 'choice': return <Choice v={v} />;
    case 'loading': return <Waiting>La question arrive.</Waiting>;
    case 'question': return <Ask key={v.question!.id} v={v} />;
    case 'vote': return <Vote v={v} />;
    case 'reveal': return <Reveal key={v.question!.id} v={v} />;
    case 'final': return <Final v={v} />;
  }
}

/* ------------------------------------------------ top bar and menu */
function Top({ v, link, me, open }: { v: View | null; link: State['link']; me: Me | null; open: () => void }) {
  const [day, setDay] = useState(() => remember('kwiz.day') === '1'), [sure, setSure] = useState(false);
  useEffect(() => { scene.light(day); remember('kwiz.day', day ? '1' : '0'); }, [day]);
  useEffect(() => { if (sure) { const t = setTimeout(() => setSure(false), 3000); return () => clearTimeout(t); } }, [sure]);
  const playing = v && v.phase !== 'lobby' && v.phase !== 'final';
  return <><div class="bar">
    {v && <button class="pill" onClick={() => (sure || !playing ? leave() : setSure(true))}>{sure ? 'Vraiment ?' : 'Quitter'}</button>}
    {playing && <ul class="scores" aria-label="Scores">{[...v.players].sort((a, b) => b.score - a.score).map(p => <li key={p.id} class={`${p.id === v.you?.id ? 'me' : ''} ${p.connected ? '' : 'off'}`}>{p.name} <b>{plain(p.score)}</b></li>)}</ul>}
    {me && (me.name || me.signed) && <button class="pill who" aria-label={`Ton profil, ${me.name}`} onClick={open}><span>{me.name || 'Choisis ton pseudo'}</span><Pen /></button>}
    <span class="end" />
    {me && !me.signed && account.ready && <button class="pill google" onClick={() => { account.goToGoogle('menu').catch(open); }}><Google /><span>Se connecter<span class="long"> avec Google</span></span></button>}
    <button class={`pill round ${playing ? 'spare' : ''}`} title={day ? 'Passer au soir' : "Passer à l'après-midi"} aria-label={day ? 'Passer au soir' : "Passer à l'après-midi"} onClick={() => setDay(!day)}>{day ? <Moon /> : <Sun />}</button></div>
    {link === 'lost' && <p class="lost" role="alert">Connexion perdue, on te ramène à ta table…</p>}</>;
}

function Menu({ open }: { open: (d: Dialog) => void }) {
  const [small, setSmall] = useState(innerWidth / innerHeight < .85), [code, setCode] = useState('');
  useEffect(() => { const f = () => setSmall(innerWidth / innerHeight < .85); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  const join = <form id="join" onSubmit={e => { e.preventDefault(); open({ kind: 'join', code: code.trim() }); }}>
    <label class="sr" for="code">Code de la table</label><input id="code" value={code} onInput={e => setCode(e.currentTarget.value.toUpperCase())} placeholder="Code de la table" autoComplete="off" autoCapitalize="characters" spellcheck={false} maxLength={8} /><button>S'asseoir</button></form>;
  return <>{createPortal(<><h1>Kwiz, au menu</h1>
    {account.ready && <button onClick={() => open({ kind: 'public' })}>Salon public<small>Avec des inconnus, dès {MIN_PUBLIC} joueurs</small></button>}
    <button onClick={() => open({ kind: 'create' })}>Ouvrir une table<small>Une partie privée entre amis, de 2 à {MAX_PLAYERS}</small></button>
    <button onClick={() => open({ kind: 'solo' })}>S'entraîner seul<small>Dix questions au comptoir, sans adversaire</small></button>
    {!small && join}</>, $('board'))}{small && createPortal(join, $('dock'))}</>;
}

function App() {
  const [s, setS] = useState<State>({ link: 'idle', view: null, error: '' }), [dialog, setDialog] = useState<Dialog | null>(null), [note, setNote] = useState(''), [signing, setSigning] = useState(false);
  const [me, setMe] = useState<Me>(() => ({ name: remember('kwiz.name'), signed: !!account.session() })), edits = useRef(0);
  const named = (name: string) => { remember('kwiz.name', name); setMe({ name, signed: !!account.session() }); };
  /** The nickname stays on this device, and on the account for someone signed in. */
  const rename = (name: string) => { edits.current++; named(name); if (account.session() && name !== me.name) void account.me(name); };
  const signedOut = () => named('');
  useEffect(() => {
    subscribe(x => { if (x.signin) { account.forget(); setMe(m => ({ ...m, signed: false })); } setS(x); });
    const google = account.backFromGoogle();
    if (google) {
      setSigning(true);
      void google.then(r => {
        setSigning(false);
        if ('error' in r) { setNote(r.error); setDialog({ kind: r.then === 'public' ? 'public' : 'me' }); return; }
        const here = remember('kwiz.name');
        if (!r.name && here) void account.me(here);  // a new account takes the nickname already used here
        named(r.name || here);
        if (r.then === 'public') setDialog({ kind: 'public' }); else if (!r.name && !here) setDialog({ kind: 'me' });
      });
      return;
    }
    const n = edits.current;
    // The nickname may have changed on another device.
    if (account.session()) void account.me().then(r => { if (r === 'expired') setMe(m => ({ ...m, signed: false })); else if (r?.name && n === edits.current) named(r.name); });
    const code = location.hash.slice(1).replace(/[^a-z0-9]/gi, '').toUpperCase();
    if (code) history.replaceState(null, '', location.pathname);
    if (!comeBack()) { void wake(); if (code) setDialog({ kind: 'join', code }); }
  }, []);
  const v = s.view, back = s.link === 'opening' && !dialog, returning = isReturning(), show = !!(v || dialog || back || signing || s.error);
  useEffect(() => { if (s.signin) { setNote('Ta connexion a expiré. Reconnecte-toi.'); setDialog({ kind: 'public' }); } }, [s.signin]);
  useEffect(() => { if (v) setDialog(null); }, [!!v]);
  useEffect(() => { scene.play(show); }, [show]);
  useEffect(() => { paint(v); onReaction((id, kind) => received(v, id, kind)); }, [v]);
  useEffect(() => { $('card').scrollTop = 0; }, [v?.phase, v?.round]);
  const close = () => { setDialog(null); setNote(''); if (s.link !== 'idle') leave(); clearError(); };
  const open = (d: Dialog) => {
    clearError(); setNote('');
    // Someone we know goes straight to their table.
    const known = me.name && (d.kind === 'create' || d.kind === 'solo' || (d.kind === 'public' && me.signed) || (d.kind === 'join' && d.code));
    if (!known) return setDialog(d);
    setDialog(null);
    toEntry(d, me.name, d.kind === 'join' ? d.code : '');
  };
  return <><Menu open={open} />
    {createPortal(<Top v={v} link={s.link} me={show ? null : me} open={() => { setNote(''); setDialog({ kind: 'me' }); }} />, $('top'))}
    {createPortal(v ? <Card v={v} /> : signing ? <Waiting>Connexion en cours…</Waiting>
      : dialog?.kind === 'me' ? <Profile me={me} rename={rename} signedOut={signedOut} error={note} setError={setNote} close={close} />
      : dialog?.kind === 'public' && !me.signed ? <SignIn error={note || s.error} setError={setNote} close={close} />
      : dialog ? <Door key={dialog.kind} d={dialog} me={me} rename={rename} busy={s.link === 'opening'} error={note || s.error} close={close} />
      : s.error ? <><h2>{s.error}</h2><div class="row"><button class="go" onClick={close}>Retour au menu</button></div></> : back ? <><Waiting>{returning ? 'On retrouve ta table…' : 'Le bistrot ouvre…'}</Waiting>{!returning && <button class="quiet" onClick={close}>Retour</button>}</> : null, $('card'))}</>;
}

// Phone keyboards cover the page without resizing it: lift the card above them.
const vv = window.visualViewport;
const lift = () => { document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(innerHeight - vv!.height - vv!.offsetTop))}px`); };
vv?.addEventListener('resize', lift);
vv?.addEventListener('scroll', lift);

render(<App />, document.createElement('div'));
scene.layout();
