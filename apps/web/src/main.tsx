import '@fontsource/caveat-brush/latin-400.css';
import '@fontsource/cabin/latin-500.css';
import '@fontsource/cabin/latin-700.css';
import './room.css';
import './game.css';
import { render, type ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { MAX_PLAYERS, MAX_TEXT, MIN_PUBLIC, type Mode, type View } from '../../../packages/rules/game.ts';
import { THEMES } from '../../../packages/rules/themes.ts';
import * as account from './account.ts';
import { act, clearError, comeBack, enter, leave, serverNow, subscribe, wake, type State } from './net.ts';
import * as scene from './scene.js';

const $ = (id: string) => document.getElementById(id)!;
const BAND = { facile: 'Facile', moyen: 'Moyen', difficile: 'Difficile' } as const;
const pts = (n: number) => `${n} point${Math.abs(n) > 1 ? 's' : ''}`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const plain = (n: number) => String(n).replace('-', '−');
/** French puts a space before ? ! : ; and it must never start a line. */
const tidy = (s: string) => s.replace(/ ([?!:;»])/g, '\u00a0$1');
const rank = (i: number) => (i ? `${i + 1}e` : '1er');
const remember = (k: string, v?: string) => { try { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k) ?? ''; } catch { return ''; } };

type Player = View['players'][number];
type Dialog = { kind: 'create' } | { kind: 'solo' } | { kind: 'public' } | { kind: 'join'; code: string };

/* ------------------------------------------------ the customers at the bar */
const SEATS = [1, 0, 2];  // Tom first, then Léa, then Inès
function paint(v: View | null) {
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
    const a = p.answer;
    if (!p.connected) scene.write(seat, p.name, 'absent', 'wait');
    else if (p.watching) scene.write(seat, p.name, 'regarde', 'wait');
    else if (v.phase === 'theme' || v.phase === 'band') scene.write(seat, p.name, p.id === v.masterId ? 'choisit…' : '', 'wait');
    else if (v.phase === 'question') scene.write(seat, p.name, p.locked ? 'prêt !' : '…', 'wait');
    else if (v.phase === 'vote') scene.write(seat, p.name, '?', 'wait');
    else if (v.phase === 'reveal') scene.write(seat, p.name, a?.text || 'rien', a?.verdict === 'ok' ? 'yes' : a?.verdict === 'none' ? 'wait' : 'no');
    else if (v.phase === 'final') scene.write(seat, p.name, p.late ? pts(p.score) : rank(v.players.indexOf(p)), 'yes');
    else scene.write(seat, p.name, '');
    scene.feel(seat, v.phase === 'question' && !p.locked && p.connected && !p.watching ? 'write'
      : v.phase === 'reveal' && a ? (a.verdict === 'ok' ? 'happy' : 'sad') : v.phase === 'final' && v.players.indexOf(p) === 0 ? 'happy' : '');
  });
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
function Door({ d, busy, error, close }: { d: Dialog; busy: boolean; error: string; close: () => void }) {
  const [name, setName] = useState(remember('kwiz.name')), [code, setCode] = useState(d.kind === 'join' ? d.code : '');
  const go = (e: SubmitEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    remember('kwiz.name', n);
    enter(d.kind === 'join' ? { t: 'join', code, name: n } : { t: 'create', name: n, solo: d.kind === 'solo' });
  };
  return <form class="door" onSubmit={go}>
    <h2>{d.kind === 'create' ? 'Ouvrir une table' : d.kind === 'solo' ? "S'entraîner seul" : 'Rejoindre une table'}</h2>
    {d.kind === 'join' && <label>Code de la table<input class="code" value={code} onInput={e => setCode(e.currentTarget.value.toUpperCase())} required maxLength={8} autoComplete="off" autoCapitalize="characters" spellcheck={false} /></label>}
    <label>Ton prénom ou pseudo<input value={name} onInput={e => setName(e.currentTarget.value)} required maxLength={16} autoComplete="nickname" /></label>
    {error && <p class="error" role="alert">{error}</p>}
    <div class="row">
      <button class="go" disabled={busy}>{busy ? 'Le bistrot ouvre…' : d.kind === 'join' ? "S'asseoir" : d.kind === 'solo' ? 'Commencer' : 'Ouvrir la table'}</button>
      <button type="button" class="quiet" onClick={close}>Retour</button>
    </div>
  </form>;
}

const Google = () => <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>;

function Public({ busy, error, setError, close }: { busy: boolean; error: string; setError: (s: string) => void; close: () => void }) {
  const [name, setName] = useState(remember('kwiz.name')), [signed, setSigned] = useState(!!account.session()), [sure, setSure] = useState(false);
  if (!signed) return <><h2>Jouer en salon public</h2>
    <p>Tu joues avec des inconnus, à partir de {MIN_PUBLIC} joueurs. Il faut un compte pour entrer.</p>
    {error && <p class="error" role="alert">{error}</p>}
    <div class="row"><button class="google" onClick={() => { account.goToGoogle().catch(() => setError("Ton navigateur bloque la connexion. Essaie hors navigation privée.")); }}><Google />Continuer avec Google</button>
      <button class="quiet" onClick={close}>Retour</button></div>
    <p class="hint legal">Google ne nous donne ni ton nom ni ton adresse e-mail. On garde ton pseudo et un code qui reconnaît ton compte. Tu pourras les supprimer ici.</p></>;
  const go = (e: SubmitEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    remember('kwiz.name', n);
    enter({ t: 'queue', token: account.session(), name: n });
  };
  const remove = async () => {
    if (!sure) return setSure(true);
    if (await account.remove()) setSigned(false); else setError("La suppression n'a pas marché. Réessaie.");
  };
  return <form class="door" onSubmit={go}><h2>Jouer en salon public</h2>
    <label>Ton pseudo, visible de tous<input value={name} onInput={e => setName(e.currentTarget.value)} required maxLength={16} autoComplete="nickname" /></label>
    {error && <p class="error" role="alert">{error}</p>}
    <div class="row"><button class="go" disabled={busy}>{busy ? 'Le bistrot ouvre…' : 'Trouver une table'}</button><button type="button" class="quiet" onClick={close}>Retour</button></div>
    <div class="row legal"><button type="button" class="link" onClick={() => { account.signOut(); setSigned(false); }}>Se déconnecter</button>
      <button type="button" class="link" onClick={remove}>{sure ? 'Confirmer la suppression' : 'Supprimer mon compte'}</button></div>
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
        <label class="check"><input type="checkbox" disabled={!host} checked={o.wagers} onChange={e => act({ t: 'configure', options: { wagers: e.currentTarget.checked } })} />Mises ×2</label>
      </div>
      <fieldset disabled={!host}><legend>Thèmes, trois au minimum</legend>
        {Object.entries(THEMES).map(([id, t]) => <label class="chip"><input type="checkbox" checked={o.themes.includes(id)} onChange={e => { if (o.themes.length <= 3 && o.themes.includes(id)) e.currentTarget.checked = true; else toggle(id); }} /><span>{t.name}</span></label>)}</fieldset>
    </details>
    {host ? <button class="go wide" disabled={n < 2} onClick={() => act({ t: 'start' })}>{n < 2 ? 'Il faut au moins 2 joueurs' : 'Commencer la partie'}</button>
      : <Waiting>{v.players.find(p => p.id === v.hostId)?.name} lancera la partie.</Waiting>}
  </>;
}

function Choice({ v }: { v: View }) {
  const mine = v.masterId === v.you?.id, who = v.players.find(p => p.id === v.masterId)?.name ?? '';
  const theme = THEMES[v.theme]?.name;
  if (!mine) return <><Head v={v}>Manche {v.round} sur {v.options.rounds}</Head>
    {v.phase === 'theme' ? <><Waiting>{who} choisit le thème.</Waiting><p class="offers">{v.offered.map(t => <span>{THEMES[t].name}</span>)}</p></>
      : <Waiting>{who} a choisi <b>{theme}</b>, et décide de la difficulté.</Waiting>}</>;
  return <><Head v={v}>Manche {v.round} sur {v.options.rounds}</Head>
    {v.phase === 'theme' ? <><h2>Choisis le thème</h2><div class="picks">{v.offered.map(t => <button onClick={() => act({ t: 'theme', theme: t })}>{THEMES[t].name}</button>)}</div></>
      : <><h2>{theme}, quelle difficulté ?</h2><div class="picks">
        <button onClick={() => act({ t: 'band', band: 'facile' })}>Facile<small>1 à 3 points</small></button>
        <button onClick={() => act({ t: 'band', band: 'moyen' })}>Moyen<small>3 ou 4 points</small></button>
        <button onClick={() => act({ t: 'band', band: 'difficile' })}>Difficile<small>4 ou 5 points</small></button></div></>}</>;
}

const About = ({ v }: { v: View }) => <>{THEMES[v.theme]?.name}, {BAND[v.band].toLowerCase()}, {pts(v.question!.points)}</>;

function Ask({ v }: { v: View }) {
  const you = v.you!, [text, setText] = useState(you.text), [wager, setWager] = useState(false), box = useRef<HTMLInputElement>(null), timer = useRef(0);
  useEffect(() => { if (matchMedia('(hover: hover)').matches) box.current?.focus({ preventScroll: true }); return () => clearTimeout(timer.current); }, []);
  const type = (s: string) => {
    setText(s);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => act({ t: 'draft', text: s }), 250);
  };
  const lock = (e: SubmitEvent) => { e.preventDefault(); clearTimeout(timer.current); box.current?.blur(); act({ t: 'lock', text, wager }); };
  const wait = v.players.filter(p => p.connected && !p.watching && !p.locked).map(p => p.name), p = v.question!.points;
  return <><Head v={v} bar={v.options.seconds}><About v={v} /></Head>
    <h2>{tidy(v.question!.text)}</h2>
    {you.watching ? <Waiting>Tu joues à partir de la prochaine manche.</Waiting> : you.locked
      ? <><p class="mine">{you.text || 'Pas de réponse'}{you.wager && <small>mise ×2</small>}</p>{wait.length > 0 && <Waiting>On attend {wait.length > 3 ? `${wait.length} joueurs` : wait.join(', ')}.</Waiting>}</>
      : <form onSubmit={lock}>
        <div class="reply"><label class="sr" for="rep">Ta réponse</label>
          <input id="rep" ref={box} value={text} onInput={e => type(e.currentTarget.value)} placeholder="Écris ta réponse" maxLength={MAX_TEXT} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellcheck={false} enterkeyhint="send" />
          <button class="go">{text.trim() ? 'Valider' : 'Passer'}</button></div>
        {you.wagersLeft > 0 && <label class="wager"><input type="checkbox" checked={wager} onChange={e => setWager(e.currentTarget.checked)} />
          <span>Miser ×2<small>Juste : {signed(p * 2)}. Faux : {signed(-p)}. Encore {you.wagersLeft} mise{you.wagersLeft > 1 ? 's' : ''}.</small></span></label>}
      </form>}</>;
}

function Vote({ v }: { v: View }) {
  return <><Head v={v} bar={15}>Presque juste ?</Head>
    <h2>{tidy(v.question!.text)}</h2><p class="truth">La réponse attendue : <b>{v.question!.answer}</b></p>
    {v.ballots.map(b => <div class="ballot"><q>{b.text}</q>
      {b.canVote ? <div class="row"><button class={b.vote === true ? 'go' : 'quiet'} aria-pressed={b.vote === true} onClick={() => act({ t: 'vote', ballot: b.i, yes: true })}>On accepte</button>
        <button class={b.vote === false ? 'go' : 'quiet'} aria-pressed={b.vote === false} onClick={() => act({ t: 'vote', ballot: b.i, yes: false })}>On refuse</button></div>
        : <span class="hint">{b.mine ? 'Ta réponse : les autres décident.' : "L'hôte décide."}</span>}</div>)}</>;
}

function Reveal({ v }: { v: View }) {
  const me = v.players.find(p => p.id === v.you?.id), a = me?.answer, ready = v.ready.includes(v.you?.id ?? ''), [reported, setReported] = useState(false);
  const title = !a ? 'La réponse' : a.verdict === 'ok' ? (a.rare ? 'Trouvaille ! Personne d\'autre ne l\'avait.' : 'Bien vu !') : a.verdict === 'none' ? 'Pas de réponse cette fois.' : a.wager ? 'Raté, et la mise est perdue.' : 'Raté.';
  const others = v.players.filter(p => p.answer && p.id !== me?.id);
  return <><Head v={v}><About v={v} /></Head>
    <p class="question">{tidy(v.question!.text)}</p>
    <p class="truth big">{v.question!.answer}</p>
    <p class="result" role="status"><b>{title}</b> {a && a.gain !== 0 && <em class={a.gain > 0 ? 'up' : 'down'}>{signed(a.gain)}</em>}{a && a.verdict === 'wrong' && <span class="yours">Tu avais écrit « {a.text} ».</span>}</p>
    {others.length > 0 && <ul class="answers">{others.map(p => <li><b>{p.name}</b><span class={p.answer!.verdict === 'ok' ? '' : 'miss'}>{p.answer!.text || 'rien'}</span><em class={p.answer!.gain > 0 ? 'up' : p.answer!.gain < 0 ? 'down' : ''}>{signed(p.answer!.gain)}</em></li>)}</ul>}
    <div class="row">
      {!v.you?.watching && <button class="go" disabled={ready} onClick={() => act({ t: 'ready' })}>{ready ? 'On attend les autres' : v.round === v.options.rounds ? 'Voir le classement' : 'Manche suivante'}</button>}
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
    case 'theme': case 'band': return <Choice v={v} />;
    case 'loading': return <Waiting>La question arrive.</Waiting>;
    case 'question': return <Ask key={v.question!.id} v={v} />;
    case 'vote': return <Vote v={v} />;
    case 'reveal': return <Reveal key={v.question!.id} v={v} />;
    case 'final': return <Final v={v} />;
  }
}

/* ------------------------------------------------ top bar and menu */
function Top({ v, link }: { v: View | null; link: State['link'] }) {
  const [day, setDay] = useState(() => remember('kwiz.day') === '1'), [sure, setSure] = useState(false);
  useEffect(() => { scene.light(day); remember('kwiz.day', day ? '1' : '0'); }, [day]);
  useEffect(() => { if (sure) { const t = setTimeout(() => setSure(false), 3000); return () => clearTimeout(t); } }, [sure]);
  const playing = v && v.phase !== 'lobby' && v.phase !== 'final';
  return <><div class="bar">
    {v && <button class="pill" onClick={() => (sure || !playing ? leave() : setSure(true))}>{sure ? 'Vraiment ?' : 'Quitter'}</button>}
    {playing && <ul class="scores" aria-label="Scores">{[...v.players].sort((a, b) => b.score - a.score).map(p => <li key={p.id} class={`${p.id === v.you?.id ? 'me' : ''} ${p.connected ? '' : 'off'}`}>{p.name} <b>{plain(p.score)}</b></li>)}</ul>}
    <button class={`pill end ${playing ? 'spare' : ''}`} aria-label={day ? 'Passer au soir' : "Passer à l'après-midi"} onClick={() => setDay(!day)}>{day ? 'Soir' : 'Après-midi'}</button></div>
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
  useEffect(() => {
    subscribe(x => { if (x.signin) account.forget(); setS(x); });
    const google = account.backFromGoogle();
    if (google) {
      setSigning(true);
      void google.then(r => {
        if ('error' in r) setNote(r.error); else if (r.name) remember('kwiz.name', r.name);
        setSigning(false); setDialog({ kind: 'public' });
      });
      return;
    }
    const code = location.hash.slice(1).replace(/[^a-z0-9]/gi, '').toUpperCase();
    if (code) history.replaceState(null, '', location.pathname);
    if (!comeBack()) { void wake(); if (code) setDialog({ kind: 'join', code }); }
  }, []);
  const v = s.view, back = s.link === 'opening' && !dialog, show = !!(v || dialog || back || signing || s.error);
  useEffect(() => { if (s.signin) { setNote('Ta connexion a expiré. Reconnecte-toi.'); setDialog({ kind: 'public' }); } }, [s.signin]);
  useEffect(() => { if (v) setDialog(null); }, [!!v]);
  useEffect(() => { scene.play(show); }, [show]);
  useEffect(() => { paint(v); }, [v]);
  useEffect(() => { $('card').scrollTop = 0; }, [v?.phase, v?.round]);
  const close = () => { setDialog(null); setNote(''); if (s.link !== 'idle') leave(); clearError(); };
  return <><Menu open={d => { clearError(); setNote(''); setDialog(d); }} />
    {createPortal(<Top v={v} link={s.link} />, $('top'))}
    {createPortal(v ? <Card v={v} /> : signing ? <Waiting>Connexion en cours…</Waiting>
      : dialog?.kind === 'public' ? <Public key={`public${s.signin}`} busy={s.link === 'opening'} error={note || s.error} setError={setNote} close={close} /> : dialog ? <Door key={dialog.kind} d={dialog} busy={s.link === 'opening'} error={s.error} close={close} />
      : s.error ? <><h2>{s.error}</h2><div class="row"><button class="go" onClick={close}>Retour au menu</button></div></> : back ? <Waiting>On retrouve ta table…</Waiting> : null, $('card'))}</>;
}

// Phone keyboards cover the page without resizing it: lift the card above them.
const vv = window.visualViewport;
const lift = () => { document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(innerHeight - vv!.height - vv!.offsetTop))}px`); };
vv?.addEventListener('resize', lift);
vv?.addEventListener('scroll', lift);

render(<App />, document.createElement('div'));
scene.layout();
