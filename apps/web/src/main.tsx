import '@fontsource/caprasimo/latin-400.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/figtree/latin-700.css';
import './game.css';
import { render, type ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BANDS, JOKER_MAX, JOKER_MIN, lapsFor, MAX_LAPS, MAX_PLAYERS, MAX_TEXT, MAX_TIES, MIN_PUBLIC, REACT_EVERY, REACTIONS, toNumber, type Mode, type Reaction, type View } from '../../../packages/rules/game.ts';
import { clean, random, read, write, type Look } from '../../../packages/rules/look.ts';
import { THEMES } from '../../../packages/rules/themes.ts';
import * as account from './account.ts';
import { act, clearError, comeBack, enter, leave, onReaction, returning as isReturning, serverNow, subscribe, wake, type State } from './net.ts';
import { Bell, Cross, Google, Joker as JokerIcon, Nothing, REACTION_ICONS, Tick } from './icons.tsx';
import * as fx from './fx.ts';
import * as depth from './depth.ts';
import { Animal } from './animal.tsx';
import { Maker } from './maker.tsx';
import { muddy, num, place, Seats } from './room.tsx';

const $ = (id: string) => document.getElementById(id)!;
const BAND = { facile: 'Facile', moyen: 'Moyen', difficile: 'Difficile' } as const;
const WORTH = { facile: '1 à 3 points', moyen: '3 ou 4 points', difficile: '4 ou 5 points' } as const;
const pts = (n: number) => `${n} point${Math.abs(n) > 1 ? 's' : ''}`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`;
const plain = (n: number) => String(n).replace('-', '−');
/** French puts a space before ? ! : ; and it must never start a line. */
const tidy = (s: string) => s.replace(/ ([?!:;»])/g, '\u00a0$1');
/** Room for the players' names under the animals. Keep in step with game.css. */
const wide = matchMedia('(min-width: 900px) and (min-height: 600px)');
const remember = (k: string, v?: string) => { try { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k) ?? ''; } catch { return ''; } };

type Dialog = { kind: 'create' } | { kind: 'solo' } | { kind: 'public' } | { kind: 'join'; code: string } | { kind: 'me' } | { kind: 'rules' };

/* ------------------------------------------------ reactions */
const REACTION_NAMES: Record<Reaction, string> = { sante: 'Bravo\u00a0!', rire: 'Ha ha\u00a0!', hmm: 'Hmm…', vite: 'Alors\u00a0?' };
/** A reaction flies up from a point of the screen. */
function float(kind: Reaction, x: number, y: number, who = '') {
  const all = $('floats'), el = document.createElement('div'), Icon = REACTION_ICONS[kind];
  if (!Icon || all.childElementCount >= 30) return;
  el.style.cssText = `left:${x}px;top:${y}px;--lean:${Math.round(Math.random() * 60 - 30)}px`;
  render(<><Icon />{who && <b>{who}</b>}</>, el);
  all.append(el);
  setTimeout(() => { render(null, el); el.remove(); }, 2200);
}
/** From the sender's animal. A small screen with no room for the animals shows it over the panel instead, with their name. */
function received(v: View | null, id: string, kind: Reaction) {
  const p = v?.players.find(x => x.id === id);
  if (!p) return;
  const b = document.querySelector(`[data-player="${CSS.escape(id)}"] .animal`)?.getBoundingClientRect();
  if (b?.width) float(kind, b.left + b.width / 2, b.top + b.height * .35);
  else float(kind, innerWidth * (.2 + .6 * Math.random()), innerHeight * .5, p.name);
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

/** The space bar moves on, like the main button of the panel. */
function useSpace(on: boolean) {
  const shown = useRef(Date.now());
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      // A focused button already answers to the space bar.
      if (e.code !== 'Space' || (e.target as Element).closest('button,input,select,summary')) return;
      e.preventDefault();
      // Someone still typing when time ran out must not skip what comes next.
      if (!e.repeat && Date.now() - shown.current > 1000) act({ t: 'ready' });
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [on]);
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
type Me = { name: string; signed: boolean; look: string };
type Save = (name: string, look?: string) => void;
const Name = ({ value, set, label = 'Ton prénom ou pseudo' }: { value: string; set: (s: string) => void; label?: string }) =>
  <label>{label}<input class="name" value={value} onInput={e => set(e.currentTarget.value)} required maxLength={16} autoComplete="nickname" /></label>;
const toEntry = (d: Dialog, name: string, look: string, code = '') => enter(d.kind === 'public' ? { t: 'queue', token: account.session(), name, look }
  : d.kind === 'join' ? { t: 'join', code, name, look } : { t: 'create', name, look, solo: d.kind === 'solo' });

/** Asks for what is still missing before sitting down: a table code, or a nickname the first time. */
function Door({ d, me, save, busy, error, close }: { d: Dialog; me: Me; save: Save; busy: boolean; error: string; close: () => void }) {
  const [name, setName] = useState(me.name), [code, setCode] = useState(d.kind === 'join' ? d.code : ''), [look, setLook] = useState(me.look);
  const go = (e: SubmitEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    save(n, look);
    toEntry(d, n, look, code);
  };
  return <form class="door" onSubmit={go}>
    <h2>{{ create: 'Ouvrir une table', solo: "S'entraîner seul", public: 'Jouer en salon public', join: 'Rejoindre une table', me: '', rules: '' }[d.kind]}</h2>
    {d.kind === 'join' && <label>Code de la table<input class="code" value={code} onInput={e => setCode(e.currentTarget.value.toUpperCase())} required maxLength={8} autoComplete="off" autoCapitalize="characters" spellcheck={false} /></label>}
    <Name value={name} set={setName} label={d.kind === 'public' ? 'Ton pseudo, visible de tous' : undefined} />
    <div class="mascot"><Animal look={look} /><div><p>Ton animal pour la partie</p><button type="button" class="quiet" onClick={() => setLook(write(random()))}>Un autre</button></div></div>
    {error && <p class="error" role="alert">{error}</p>}
    <div class="row">
      <button class="go" disabled={busy}>{busy ? 'La ferme ouvre…' : { create: 'Ouvrir la table', solo: 'Commencer', public: 'Trouver une table', join: 'Entrer', me: '', rules: '' }[d.kind]}</button>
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

/** The player's animal and nickname, and their account if they have one. */
function Profile({ me, save, signedOut, error, setError, close }: { me: Me; save: Save; signedOut: () => void; error: string; setError: (s: string) => void; close: () => void }) {
  const [name, setName] = useState(me.name), [look, setLook] = useState<Look>(() => read(me.look) ?? random()), [sure, setSure] = useState(false);
  const remove = async () => {
    if (!sure) return setSure(true);
    if (await account.remove()) { signedOut(); close(); } else setError("La suppression n'a pas marché. Réessaie.");
  };
  return <form class="fill" onSubmit={e => { e.preventDefault(); if (name.trim()) { save(name.trim(), write(look)); close(); } }}>
    <Maker look={look} set={setLook} top={<Name value={name} set={setName} label="Ton pseudo" />}>
      {error && <p class="error" role="alert">{error}</p>}
      <div class="row ends"><button class="go">Enregistrer</button><button type="button" class="quiet" onClick={close}>Retour</button></div>
      <p class="hint">{me.signed ? 'Enregistré sur ton compte : tu le retrouves sur tous tes appareils.' : 'Gardé sur cet appareil. Connecte-toi pour le retrouver partout.'}</p>
      {!me.signed && account.ready && <button type="button" class="google" onClick={() => { save(name.trim(), write(look)); account.goToGoogle('menu').catch(() => setError(BLOCKED)); }}><Google />Se connecter avec Google</button>}
      {me.signed ? <div class="row legal"><button type="button" class="link" onClick={() => { account.signOut(); signedOut(); close(); }}>Se déconnecter</button>
        <button type="button" class="link" onClick={remove}>{sure ? 'Confirmer la suppression' : 'Supprimer mon compte'}</button></div> : account.ready && <Legal />}
    </Maker></form>;
}

/** Before the game starts, the others see the changes as they are made. */
function Dress({ v, me, save, close }: { v: View; me: Me; save: Save; close: () => void }) {
  const [look, setLook] = useState<Look>(() => read(v.players.find(p => p.id === v.you?.id)?.look ?? me.look) ?? random()), last = useRef('');
  // Also when the game starts and closes this.
  useEffect(() => () => { if (last.current) save(me.name, last.current); }, []);
  const set = (l: Look) => { setLook(l); last.current = write(l); act({ t: 'look', look: last.current }); };
  return <Maker look={look} set={set}><div class="row ends"><button class="go wide" onClick={close}>C'est bon</button></div></Maker>;
}

const Rules = ({ close }: { close: () => void }) => <><h2>Comment on joue</h2><ol class="rules">
  <li>Une question arrive, et chacun écrit sa réponse.</li>
  <li>Si tu as juste, ton animal saute de joie. Sinon, il finit dans la boue.</li>
  <li>Sûr de toi{'\u00a0'}? Joue un joker : plus les autres ratent, plus il rapporte.</li></ol>
  <button class="go" onClick={close}>Compris</button></>;

/** Everyone at the table, for screens with no room for the big animals. */
const People = ({ v }: { v: View }) => <ul class="people">{v.players.map(p => <li key={p.id} class={p.connected ? '' : 'off'}><Animal look={p.look} />{p.name}{!v.public && p.id === v.hostId && <small> hôte</small>}{p.id === v.you?.id && <small> toi</small>}</li>)}</ul>;

function Hall({ v, dress }: { v: View; dress: () => void }) {
  const n = v.players.filter(p => p.connected).length, miss = MIN_PUBLIC - n;
  return <><Head v={v} bar={v.deadline ? 30 : undefined}>Salon public</Head>
    <h2>{v.deadline ? 'La partie va commencer' : miss > 1 ? `Il manque ${miss} joueurs` : 'Il manque un joueur'}</h2>
    <People v={v} />
    <Waiting>{v.deadline ? `Il reste de la place : jusqu'à ${MAX_PLAYERS} joueurs.` : `On commence à ${MIN_PUBLIC}. Garde cette page ouverte.`}</Waiting>
    <button class="quiet" onClick={dress}>Mon animal</button></>;
}

const Away = () => <><h2>Tu es toujours là ?</h2><p>Tu as laissé passer deux questions, alors la partie continue sans toi.</p>
  <button class="go wide" onClick={() => act({ t: 'back' })}>Je suis là</button></>;

function Lobby({ v, dress }: { v: View; dress: () => void }) {
  const host = v.hostId === v.you?.id, o = v.options, [copied, setCopied] = useState(false), n = v.players.filter(p => p.connected).length;
  const link = `${location.origin}/#${v.code}`;
  const share = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'Farm Quiz', text: `Rejoins ma table, code ${v.code}`, url: link });
      await navigator.clipboard.writeText(link);
      setCopied(true); setTimeout(() => setCopied(false), 2500);
    } catch { /* closed by the player */ }
  };
  const auto = lapsFor(v.players.length), laps = o.laps || auto, name = (n: number) => `${n} tour${n > 1 ? 's' : ''}`;
  const pick = (k: 'laps' | 'seconds', values: number[], label: (n: number) => string) => <select disabled={!host} value={o[k]} onChange={e => act({ t: 'configure', options: { [k]: Number(e.currentTarget.value) } })}>
    {values.map(x => <option value={x}>{label(x)}</option>)}</select>;
  const toggle = (id: string) => act({ t: 'configure', options: { themes: o.themes.includes(id) ? o.themes.filter(t => t !== id) : [...o.themes, id] } });
  return <>
    <div class="invite"><div><small>Code de la table</small><strong>{v.code}</strong></div><button class="quiet" onClick={dress}>Mon animal</button><button class="quiet" onClick={share}>{copied ? 'Lien copié' : 'Inviter'}</button></div>
    <People v={v} />
    <details open={wide.matches}><summary>Réglages : {name(laps)}, soit {v.total} manches, {o.seconds}&nbsp;s{o.themes.length < Object.keys(THEMES).length ? `, ${o.themes.length} thèmes` : ''}</summary>
      {!host && <p class="hint">Seul l'hôte peut les changer.</p>}
      <div class="options">
        <label>Tours, un choix de thème chacun{pick('laps', Array.from({ length: MAX_LAPS + 1 }, (_, i) => i), n => (n ? name(n) : `Automatique (${name(auto)})`))}</label>
        <label>Temps par question{pick('seconds', [15, 20, 30, 45, 60], n => `${n} s`)}</label>
        <label>Réponses presque justes<select disabled={!host} value={o.mode} onChange={e => act({ t: 'configure', options: { mode: e.currentTarget.value as Mode } })}>
          <option value="vote">Les joueurs votent</option><option value="arbitre">L'hôte décide</option><option value="auto">Automatique</option></select></label>
        <label class="check"><input type="checkbox" disabled={!host} checked={o.jokers} onChange={e => act({ t: 'configure', options: { jokers: e.currentTarget.checked } })} />Jokers, deux chacun</label>
      </div>
      <fieldset disabled={!host}><legend>Thèmes, trois au minimum</legend>
        {Object.entries(THEMES).map(([id, t]) => <label class="chip"><input type="checkbox" checked={o.themes.includes(id)} onChange={e => { if (o.themes.length <= 3 && o.themes.includes(id)) e.currentTarget.checked = true; else toggle(id); }} /><span>{t.name}</span></label>)}</fieldset>
    </details>
    {host ? <button class="go wide" disabled={n < 2} onClick={() => act({ t: 'start' })}>{n < 2 ? 'Il faut au moins 2 joueurs' : 'Commencer la partie'}</button>
      : <Waiting>{v.players.find(p => p.id === v.hostId)?.name} lancera la partie.</Waiting>}
  </>;
}

/** Le dernier tour: the bell rings, then everyone votes for the theme. */
function LastRound({ v }: { v: View }) {
  const card = useRef<HTMLDivElement>(null), [ringing, setRinging] = useState(true), you = v.you!;
  useEffect(() => { fx.play('joker', card.current); const t = setTimeout(() => setRinging(false), 1500); return () => clearTimeout(t); }, []);
  return <><Head v={v} bar={15}>Le dernier tour</Head>
    <h2>{you.watching ? 'La table vote pour le thème' : 'Vote pour le thème'}</h2>
    <div class="picks poll">{v.offered.map((t, i) => <button disabled={you.watching} aria-pressed={you.pick === t} onClick={() => act({ t: 'theme', theme: t })}>{THEMES[t].name}<small>{v.tally[i]} voix</small></button>)}</div>
    {(you.pick || you.watching) && <React v={v} />}
    <p class="ribbon"><Bell /><b>Points doublés</b><span>Question moyenne. Le bonus du joker ne double pas.</span></p>
    {ringing && createPortal(<div class="slam" aria-hidden="true"><div class="jcard bell" ref={card}><i /><Bell /><b>Dernier tour{'\u00a0'}!</b></div></div>, document.body)}</>;
}

/** Theme and difficulty in one go: three themes, three difficulties each. */
function Choice({ v }: { v: View }) {
  const mine = v.masterId === v.you?.id, who = v.players.find(p => p.id === v.masterId)?.name ?? '';
  return <><Head v={v}>Manche {v.round} sur {v.total}</Head>
    {mine ? <><h2>Choisis le thème et la difficulté</h2>
      <div class="picks">{v.offered.map(t => <div role="group" aria-labelledby={`pick-${t}`}><h3 id={`pick-${t}`}>{THEMES[t].name}</h3>
        {BANDS.map(b => <button onClick={() => act({ t: 'choose', theme: t, band: b })}>{BAND[b]}<small>{WORTH[b]}</small></button>)}</div>)}</div></>
      : <><Waiting>{who} choisit le thème et la difficulté.</Waiting><p class="offers">{v.offered.map(t => <span>{THEMES[t].name}</span>)}</p><React v={v} /></>}</>;
}

const About = ({ v }: { v: View }) => <><span class="long">{v.finale ? 'Le dernier tour' : `Manche ${v.round} sur ${v.total}`}, </span>{THEMES[v.theme]?.name}, {BAND[v.band].toLowerCase()}, {pts(v.question!.points)}{v.finale && ' (doublés)'}</>;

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
  const deal = v.players.filter(p => p.id !== you.id && p.connected && !p.watching).length === 1 ? `+${JOKER_MIN} si tu as juste et que l'autre rate`
    : `Si tu as juste : +${JOKER_MIN} si la moitié des autres rate, jusqu'à +${JOKER_MAX} si tous ratent`;
  return <>{you.joker ? <p class="ribbon"><JokerIcon /><b>Joker joué</b><span>{deal}</span></p>
    : you.jokersLeft > 0 && !you.watching && <button type="button" class="jbtn" onClick={() => act({ t: 'joker' })}><JokerIcon />
      <span><b>Jouer un joker (encore {you.jokersLeft})</b><small>{deal}</small></span></button>}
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
  useEffect(() => { if (a && how !== 'none') { const b = document.querySelector('.seat.me .animal'); fx.play(how, b?.getBoundingClientRect().width ? b : banner.current, a.bonus > 0 || a.rare); } }, []);
  useSpace(!v.you?.watching && !ready);
  const title = how === 'good' ? (a!.bonus ? 'Joker gagnant\u00a0!' : a!.rare ? 'Trouvaille\u00a0!' : 'Bien vu\u00a0!') : a?.verdict === 'none' ? 'Pas de réponse' : 'Raté\u00a0!';
  const more = how !== 'good' ? (a?.joker ? 'Le joker est perdu.' : '')
    : [v.finale && 'Points doublés.', a!.rare && 'Personne d\'autre ne l\'avait.', a!.bonus > 0 && `Bonus du joker : +${a!.bonus}.`, a!.joker && !a!.bonus && 'Trop peu de joueurs ont raté : pas de bonus.'].filter(Boolean).join(' ');
  const scores = v.players.filter(p => !p.late).map(p => p.score), top = Math.max(...scores), tied = !v.solo && v.finale && scores.filter(s => s === top).length > 1;
  const others = v.players.filter(p => p.answer && p.id !== me?.id);
  return <><Head v={v}><About v={v} /></Head>
    <p class="question">{tidy(v.question!.text)}</p>
    <p class="truth big" style={{ '--n': Math.max(6, v.question!.answer!.length) }}>{v.question!.answer}</p>
    {a && <div class={`verdict ${how}`} role="status" ref={banner}>{how === 'good' ? <Tick /> : how === 'bad' ? <Cross /> : <Nothing />}
      <div><b>{title}</b>{more && <small>{more}</small>}</div>{(a.gain !== 0 || how !== 'none') && <em>{a.joker && <JokerIcon />}{signed(a.gain)}</em>}</div>}
    {a?.verdict === 'wrong' && <p class="yours">Tu avais écrit « <s>{a.text}</s> ».</p>}
    {others.length > 0 && <ul class="answers">{others.map(p => { const o = p.answer!, right = o.verdict === 'ok'; return <li class={right ? 'right' : ''}>{right ? <Tick /> : o.verdict === 'none' ? <Nothing /> : <Cross />}<Animal look={p.look} muddy={muddy(p)} /><b>{p.name}</b>
      <span class={right ? '' : o.text ? 'miss' : 'hint'}>{o.text || 'rien'}</span><em class={o.gain > 0 ? 'up' : o.gain < 0 ? 'down' : ''}>{o.joker && <JokerIcon />}{signed(o.gain)}</em></li>; })}</ul>}
    {ready && <React v={v} />}
    <div class="row">
      {!v.you?.watching && <button class="go" disabled={ready} aria-keyshortcuts="Space" onClick={() => act({ t: 'ready' })}>{ready ? 'On attend les autres' : v.round === v.total ? (tied ? 'Départager les premiers' : 'Voir le classement') : !v.solo && v.round === v.total - 1 ? 'Le dernier tour' : 'Manche suivante'}</button>}
      {v.you?.canContest && <button class="quiet" onClick={() => act({ t: 'contest' })}>Contester</button>}
      {v.you?.contested && <span class="hint">On vote juste après.</span>}
      <button class="link" disabled={reported} onClick={() => { act({ t: 'report' }); setReported(true); }}>{reported ? 'Merci, c\'est noté' : 'Signaler la question'}</button>
    </div></>;
}

/** Who is tied, seen from this player's chair. */
const Tied = ({ v }: { v: View }) => {
  const mine = v.tie!.pids.includes(v.you?.id ?? ''), names = v.players.filter(p => v.tie!.pids.includes(p.id) && p.id !== v.you?.id).map(p => p.name);
  return <p class="ribbon"><b>{v.tie!.n > 1 ? 'Toujours à égalité !' : 'Égalité en tête !'}</b>
    <span>{mine ? `Entre ${list(['toi', ...names])}. Le nombre le plus proche gagne la partie.` : `Entre ${list(names)}. Tu peux deviner aussi, pour le plaisir.`}</span></p>;
};

/** The tie-break: a number nobody knows exactly. */
function Guess({ v }: { v: View }) {
  const you = v.you!, q = v.estimate!, [text, setText] = useState(you.text), box = useRef<HTMLInputElement>(null), timer = useRef(0), n = toNumber(text);
  useEffect(() => { if (matchMedia('(hover: hover)').matches) box.current?.focus({ preventScroll: true }); return () => clearTimeout(timer.current); }, []);
  const type = (s: string) => {
    setText(s);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => act({ t: 'draft', text: s }), 250);
  };
  const lock = (e: SubmitEvent) => { e.preventDefault(); if (n === null) return; clearTimeout(timer.current); box.current?.blur(); act({ t: 'lock', text }); };
  const wait = v.players.filter(p => p.connected && !p.watching && !p.locked).map(p => p.name), mine = toNumber(you.text);
  return <><Head v={v} bar={30}>Le plus proche gagne</Head>
    <h2>{tidy(q.text)}</h2>
    {you.watching ? <Waiting>Tu regardes cette question.</Waiting> : you.locked
      ? <><p class="mine">{mine === null ? 'Pas de réponse' : `${num(mine)} ${q.unit}`}</p>{wait.length > 0 && <Waiting>On attend {wait.length > 3 ? `${wait.length} joueurs` : list(wait)}.</Waiting>}{wait.length > 0 && <React v={v} />}</>
      : <form onSubmit={lock}><div class="reply"><label class="sr" for="rep">Ta réponse, un nombre{q.unit && `, en ${q.unit}`}</label>
        <input id="rep" ref={box} value={text} onInput={e => type(e.currentTarget.value)} placeholder="Un nombre" inputMode="decimal" maxLength={18} autoComplete="off" enterkeyhint="send" />
        <button class="go" disabled={n === null}>Valider</button></div>
        <p class="hint read" role="status">{n !== null ? `Ta réponse : ${num(n)} ${q.unit}` : text.trim() ? 'Écris seulement un nombre, en chiffres.' : q.unit ? `Réponse en ${q.unit}` : 'Écris un nombre, en chiffres.'}</p></form>}
    <Tied v={v} /></>;
}

/** Everyone's number on one line, then the real one lands in the middle. */
function Closest({ v }: { v: View }) {
  const q = v.estimate!, t = v.tie!, truth = q.answer!, ready = v.ready.includes(v.you?.id ?? ''), line = useRef<HTMLDivElement>(null), me = v.you?.id ?? '';
  const all = v.players.filter(p => !p.watching).map(p => ({ p, off: p.guess === null ? Infinity : Math.abs(p.guess - truth), in: t.pids.includes(p.id), best: t.closest.includes(p.id) && p.guess !== null })).sort((a, b) => a.off - b.off);
  const given = all.filter(x => x.off < Infinity), far = Math.max(...given.map(x => x.off), 0), won = t.closest.length === 1 ? v.players.find(p => p.id === t.closest[0]) : undefined;
  useEffect(() => { const w = setTimeout(() => { if (won?.id === me) fx.play('good', line.current, true); }, 1300); return () => clearTimeout(w); }, []);
  useSpace(!v.you?.watching && !ready);
  // The square root spreads out the close ones, which one wild guess would otherwise crush together.
  const lanes: number[] = [], spots = [...given].map(x => ({ ...x, at: 50 + (far ? 44 * Math.sign(x.p.guess! - truth) * Math.sqrt(x.off / far) : 0) })).sort((a, b) => a.at - b.at)
    .map(x => { let k = lanes.findIndex(end => x.at - end > (wide.matches ? 5 : 11)); if (k < 0) k = lanes.length; lanes[k] = x.at; return { ...x, lane: k }; });
  const title = won ? (won.id === me ? 'Tu gagnes la partie !' : `${won.name} gagne la partie !`)
    : !t.closest.length ? 'Fin de la partie' : v.tie!.n >= MAX_TIES ? 'Victoire partagée !' : given.some(x => x.in) ? 'Aussi proches l\'un que l\'autre !' : 'Aucune réponse à départager';
  return <><Head v={v}>Le plus proche gagne</Head>
    <p class="question">{tidy(q.text)}</p>
    <div class="ruler" ref={line} style={{ '--lanes': Math.max(1, lanes.length) }} aria-hidden="true">
      {spots.map(x => <span class={`dot ${x.in ? 'in' : ''} ${x.best ? 'best' : ''}`} style={{ left: `${x.at}%`, '--lane': x.lane }}>{x.p.name.slice(0, 2)}</span>)}<i /></div>
    <p class="truth landed">{num(truth)} {q.unit}</p>
    <div role="status"><h2 class="outcome">{title}</h2></div>
    <ul class="answers">{all.map(({ p, off, best, in: tied }) => <li class={best ? 'right' : tied ? '' : 'hint'}>{best ? <Tick /> : <Nothing />}<Animal look={p.look} /><b>{p.id === me ? 'Toi' : p.name}</b>
      <span class={p.guess === null ? 'hint' : ''}>{p.guess === null ? 'rien' : num(p.guess)}{!tied && <small> pour le plaisir</small>}</span><em>{off === Infinity ? '' : off ? `à ${num(off)}` : 'pile !'}</em></li>)}</ul>
    {ready && <React v={v} />}
    {!v.you?.watching && <button class="go wide" disabled={ready} aria-keyshortcuts="Space" onClick={() => act({ t: 'ready' })}>{ready ? 'On attend les autres' : t.closest.length > 1 && t.n < MAX_TIES ? 'Question suivante' : 'Voir le classement'}</button>}</>;
}

function Final({ v }: { v: View }) {
  const host = v.hostId === v.you?.id, me = v.players.findIndex(p => p.id === v.you?.id), max = v.total;
  return <><h2>{v.solo ? `Terminé : ${pts(v.players[0]?.score ?? 0)}` : v.winners.length > 1 ? `Victoire partagée entre ${list(v.players.filter(p => v.winners.includes(p.id)).map(p => (p.id === v.you?.id ? 'toi' : p.name)))}\u00a0!` : me === 0 ? 'Tu gagnes la partie\u00a0!' : `${v.players[0]?.name} gagne la partie\u00a0!`}</h2>
    <ol class="ranks">{v.players.map((p, i) => <li class={p.id === v.you?.id ? 'me' : ''}><b>{p.late ? '–' : place(v, p, i)}</b><Animal look={p.look} /><span>{p.name}{p.late && <small> arrivé en cours</small>}{v.winners.length === 1 && v.winners[0] === p.id && <small> au plus proche</small>}</span><small>{p.correct} sur {max}</small><em>{plain(p.score)}</em></li>)}</ol>
    <div class="row">{host || v.public ? <button class="go" onClick={() => act({ t: 'again' })}>{v.solo ? 'Rejouer' : 'Rejouer ensemble'}</button> : <Waiting>{v.players.find(p => p.id === v.hostId)?.name} peut relancer une partie.</Waiting>}
      <button class="quiet" onClick={leave}>Quitter</button></div></>;
}

function Card({ v, dress }: { v: View; dress: () => void }) {
  if (v.you?.idle && v.phase !== 'final') return <Away />;
  switch (v.phase) {
    case 'lobby': return v.public ? <Hall v={v} dress={dress} /> : <Lobby v={v} dress={dress} />;
    case 'choice': return v.finale ? <LastRound v={v} /> : <Choice v={v} />;
    case 'loading': return <Waiting>{v.tie ? 'Égalité en tête\u00a0! On départage.' : 'La question arrive.'}</Waiting>;
    case 'guess': return <Guess key={v.tie!.n} v={v} />;
    case 'closest': return <Closest key={v.tie!.n} v={v} />;
    case 'question': return <Ask key={v.question!.id} v={v} />;
    case 'vote': return <Vote v={v} />;
    case 'reveal': return <Reveal key={v.question!.id} v={v} />;
    case 'final': return <Final v={v} />;
  }
}

/* ------------------------------------------------ top bar and menu */
function Top({ v, link, me, open }: { v: View | null; link: State['link']; me: Me | null; open: () => void }) {
  const [sure, setSure] = useState(false);
  useEffect(() => { if (sure) { const t = setTimeout(() => setSure(false), 3000); return () => clearTimeout(t); } }, [sure]);
  const playing = v && v.phase !== 'lobby' && v.phase !== 'final';
  return <div id="top"><div class="bar">
    {v && <button class="plain" onClick={() => (sure || !playing ? leave() : setSure(true))}>{sure ? 'Vraiment ?' : 'Quitter'}</button>}
    {playing && <ul class="scores" aria-label="Scores">{[...v.players].sort((a, b) => b.score - a.score).map(p => <li key={p.id} class={`${p.id === v.you?.id ? 'me' : ''} ${p.connected ? '' : 'off'}`}>{p.name} <b>{plain(p.score)}</b></li>)}</ul>}
    {me && <button class="plain mine-top" onClick={open}><Animal look={me.look} /><span><b>{me.name || 'Choisis ton pseudo'}</b><small>Mon animal</small></span></button>}
    <span class="end" />
    {me && !me.signed && account.ready && <button class="google" onClick={() => { account.goToGoogle('menu').catch(open); }}><Google /><span>Se connecter<span class="long"> avec Google</span></span></button>}</div>
    {link === 'lost' && <p class="lost" role="alert">Connexion perdue, on te ramène à ta table…</p>}</div>;
}

function Menu({ open }: { open: (d: Dialog) => void }) {
  const [code, setCode] = useState(''), pub = account.ready;
  return <main id="menu">
    <h1>Farm Quiz</h1>
    <nav class="ways">
      {pub && <button class="first" onClick={() => open({ kind: 'public' })}><b>Salon public</b><span>Avec des inconnus, dès {MIN_PUBLIC} joueurs</span></button>}
      <button class={pub ? '' : 'first'} onClick={() => open({ kind: 'create' })}><b>Entre amis</b><span>Une table privée, de 2 à {MAX_PLAYERS}</span></button>
      <button onClick={() => open({ kind: 'solo' })}><b>En solo</b><span>Dix questions, sans adversaire</span></button></nav>
    <div class="low"><form id="join" onSubmit={e => { e.preventDefault(); open({ kind: 'join', code: code.trim() }); }}>
      <label class="sr" for="code">Le code de la table que ton ami t'a donné</label><input id="code" value={code} onInput={e => setCode(e.currentTarget.value.toUpperCase())} placeholder="Code de la table" autoComplete="off" autoCapitalize="characters" spellcheck={false} maxLength={8} /><button class="go">Entrer</button></form>
      <button class="plain" onClick={() => open({ kind: 'rules' })}>Comment on joue</button></div>
  </main>;
}

function App() {
  const [s, setS] = useState<State>({ link: 'idle', view: null, error: '' }), [dialog, setDialog] = useState<Dialog | null>(null), [note, setNote] = useState(''), [signing, setSigning] = useState(false);
  const [me, setMe] = useState<Me>(() => ({ name: remember('kwiz.name'), signed: !!account.session(), look: remember('kwiz.look', clean(remember('kwiz.look')) || write(random())) || write(random()) })), edits = useRef(0);
  const animal = useRef(me.look);
  const named = (name: string, look = '') => { animal.current = clean(look) || animal.current; remember('kwiz.name', name); remember('kwiz.look', animal.current); setMe({ name, signed: !!account.session(), look: animal.current }); };
  /** The nickname and the animal stay on this device, and on the account for someone signed in. */
  const save: Save = (name, look = '') => { const old = animal.current; edits.current++; named(name, look); if (account.session() && (name !== me.name || animal.current !== old)) void account.me(name, animal.current); };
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
        // A new account takes the nickname and the animal already used here.
        if ((!r.name && here) || !r.look) void account.me(r.name ? '' : here, r.look ? '' : animal.current);
        named(r.name || here, r.look);
        if (r.then === 'public') setDialog({ kind: 'public' }); else if (!r.name && !here) setDialog({ kind: 'me' });
      });
      return;
    }
    const n = edits.current;
    // The nickname may have changed on another device.
    if (account.session()) void account.me().then(r => { if (r === 'expired') setMe(m => ({ ...m, signed: false })); else if (r?.name && n === edits.current) named(r.name, r.look); });
    const code = location.hash.slice(1).replace(/[^a-z0-9]/gi, '').toUpperCase();
    if (code) history.replaceState(null, '', location.pathname);
    if (!comeBack()) { void wake(); if (code) setDialog({ kind: 'join', code }); }
  }, []);
  const v = s.view, back = s.link === 'opening' && !dialog, returning = isReturning(), show = !!(v || dialog || back || signing || s.error);
  useEffect(() => { if (s.signin) { setNote('Ta connexion a expiré. Reconnecte-toi.'); setDialog({ kind: 'public' }); } }, [s.signin]);
  useEffect(() => { if (v) setDialog(null); }, [!!v, v?.phase === 'lobby']);
  useEffect(() => { onReaction((id, kind) => received(v, id, kind)); }, [v]);
  const card = useRef<HTMLElement>(null);
  useEffect(() => { if (card.current) card.current.scrollTop = 0; }, [v?.phase, v?.round, v?.tie?.n]);
  const close = () => { setDialog(null); setNote(''); if (s.link !== 'idle') leave(); clearError(); };
  const open = (d: Dialog) => {
    clearError(); setNote('');
    // Someone we know goes straight to their table.
    const known = me.name && (d.kind === 'create' || d.kind === 'solo' || (d.kind === 'public' && me.signed) || (d.kind === 'join' && d.code));
    if (!known) return setDialog(d);
    setDialog(null);
    toEntry(d, me.name, me.look, d.kind === 'join' ? d.code : '');
  };
  const dressing = dialog?.kind === 'me' && (!v || v.phase === 'lobby');
  const inside = v ? <Card v={v} dress={() => setDialog({ kind: 'me' })} /> : signing ? <Waiting>Connexion en cours…</Waiting>
    : dialog?.kind === 'rules' ? <Rules close={close} />
    : dialog?.kind === 'public' && !me.signed ? <SignIn error={note || s.error} setError={setNote} close={close} />
    : dialog ? <Door key={dialog.kind} d={dialog} me={me} save={save} busy={s.link === 'opening'} error={note || s.error} close={close} />
    : s.error ? <><h2>{s.error}</h2><div class="row"><button class="go" onClick={close}>Retour au menu</button></div></> : back ? <><Waiting>{returning ? 'On retrouve ta table…' : 'La ferme ouvre…'}</Waiting>{!returning && <button class="quiet" onClick={close}>Retour</button>}</> : null;
  return <div id="room" class={`${show ? 'game' : 'home'} ${dressing ? 'dressing' : ''} ${v ? `at-${v.phase}` : ''} ${v && v.players.length > 4 ? 'many' : ''} ${v?.finale && v.phase !== 'final' ? 'last' : ''}`}>
    <div class="sky" aria-hidden="true" data-depth="6" />
    <div class="field" aria-hidden="true" data-depth="20"><div class="herd" /><div class="grass" /></div>
    <div class="dusk" aria-hidden="true" />
    <canvas id="air" aria-hidden="true" />
    <Top v={v} link={s.link} me={show ? null : me} open={() => { setNote(''); setDialog({ kind: 'me' }); }} />
    {dressing ? (v ? <Dress v={v} me={me} save={save} close={() => setDialog(null)} /> : <Profile me={me} save={save} signedOut={signedOut} error={note} setError={setNote} close={close} />)
      : show ? <section id="card" class="panel" ref={card} aria-label="Table de jeu">{inside}</section> : <Menu open={open} />}
    {v && !dressing && <div id="players"><Seats v={v} /></div>}
  </div>;
}

// Phone keyboards cover the page without resizing it: lift the card above them.
const vv = window.visualViewport;
const lift = () => { const kb = Math.max(0, Math.round(innerHeight - vv!.height - vv!.offsetTop)); document.documentElement.style.setProperty('--kb', `${kb}px`); document.documentElement.classList.toggle('typing', kb > 120); };
vv?.addEventListener('resize', lift);
vv?.addEventListener('scroll', lift);

render(<App />, $('app'));
depth.start();
