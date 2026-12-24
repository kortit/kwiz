# Lampo — Game Design (draft v0.1)

> Status: **proposal**, open for discussion. Decided on 2026-12-19: scoring, v1 twists, public matchmaking, guest play, visual direction (see §12).

## 1. Pitch

A social trivia game played in the browser, on desktop and mobile, in the same room.
Answers are **typed freely**. There are no multiple-choice options. Every question has a time limit, but
**speed earns nothing**: the game rewards knowing the answer, reading the other players and betting smartly,
not reflexes.

## 2. The question base (what we work with)

Source: `questions.json` (open data from the former studio). It contains **57,766 questions**, all in French.

| Field | Content | Notes |
|---|---|---|
| `question` | text | |
| `answers` | 1–10 accepted spellings | 53% have a single answer, 37% have two. The median answer is 11 characters long. |
| `difficulty` | 0–100 | Mean 64, median 72. It looks like a **failure rate** (OVNI = 3, FBI spelled out = 76). About 5.9k questions sit at 0–9, and some of those may be unrated. |
| `tags` | 0–10 tags, 364 distinct | Top tags: culture générale, musique, cinéma, sport, géographie, histoire, TV, littérature… |
| `choices` | wrong options (1,240 questions, about 2%) | Ignored: we don't use multiple choice. |

Consequences:
- **The game is in French at launch**, since all the content is French. The UI can be translated later.
- Answers are short, so **automatic fuzzy matching is realistic** (see §5).
- Tags are enough to build **themes** without manual curation. We only need to group the 364 tags into about 15 to 20
  "super-themes".
- Exclude the tag `motion twin` (1,095 in-joke questions about the former studio) by default.
- Difficulty bands, rebalanced for the skewed distribution:
  **Facile** < 55 · **Moyen** 55–84 · **Difficile** ≥ 85. They hold 31%, 34% and 34% of the base.

## 3. Core loop

A **game** (*partie*) is a sequence of **rounds** (*tournées*), typically 10. Each round has these phases:

```
 ┌─ 0. SETUP (optional) ── theme and difficulty pick ......... ~10 s
 ├─ 1. QUESTION ── everyone types, can edit until lock ........ 30 s (configurable 15–60)
 │     ends early when every player has locked in
 ├─ 2. VALIDATION ── auto-match, then peer votes on contested
 │     answers ................................................ ~10 s, only if needed
 ├─ 3. REVEAL ── answers of all players + correct answer,
 │     points and jokers resolved ............................. ~6 s
 └─ next round
```

That is about 45–60 s per round, so **a 10-round game lasts roughly 10 minutes**.
No speed bonus: locking in early only speeds the game up for everyone.

## 4. Scoring

- Correct answer: **points scale with difficulty**, so that hard questions matter:
  `points = 1 + floor(difficulty / 25)` → 1 to 5 points. *(decided)*
- Wrong answer or no answer: 0 points.
- **Rare-find bonus** (*Trouvaille*): +1 if you are the only player who got it right, with at least 3 players in the room.
  This rewards knowledge, not speed.
- Ties are broken by the number of correct answers, then the total difficulty of the questions answered correctly.

## 5. Answer validation

A three-step pipeline. The aim is that most answers need no human at all.

1. **Normalize** both the player answer and the accepted answers: lowercase, strip accents, trim punctuation and dots
   (`N.P.A.I.` → `npai`), drop leading articles (`le, la, les, l', un, une, des, the`), collapse spaces.
2. **Auto-decision**:
   - exact match with an accepted answer → ✅ correct
   - close match → 🟡 **contested**. A close match is Damerau-Levenshtein ≤ 1 for answers of 4–8 characters and ≤ 2 for longer ones,
     or one accepted answer contained in the other (`Zemmour` ⊂ `Eric Zemmour`). **Numbers and years must match exactly.**
   - otherwise → ❌ wrong, but the player can press **"Contester"** during reveal to submit it to a vote, once or twice per game.
3. **Peer vote** on contested answers: the other players see the question, the official answer and the contested answer,
   and vote 👍/👎 within 10 s. A majority wins, and a tie means accepted. A player cannot vote on their own answer.
   - **Private room**: the host can be set as the sole judge instead (*mode arbitre*).
   - **Public lounge**: voters who keep voting against the majority lose *fair-play* reputation, and their
     votes count less.

Validation modes the host can choose in a room: **Auto + vote** (default) · **Auto only** · **Arbitre (host decides)**.

Bonus: answers accepted by vote are logged as **alias candidates** and can be added to the base after moderation.
The base improves the more people play.

## 6. Matchmaking

### Private rooms (*Salons privés*)
- A host creates a room and gets a short code and a link (`<site>/#BX7K`). Friends join from any device.
- The host configures: number of rounds, timer, themes (whitelist), difficulty, validation mode, which twists are on.
- The game starts when the host presses start (minimum 2 players).

### Public play (*Partie publique*): a single queue *(decided)*
- A **single matchmaking queue** with mixed themes, so that games fill fast even with few players online.
  Theme variety comes from the *theme draft* twist (§7), which is always on in public games.
- Players in the queue are placed into the oldest open lobby. A countdown starts once **the minimum number of players
  (3)** are present. It takes 30 s, or less once the lobby is full (max 12).
- At the end of a game, players can **"Rejouer ensemble"** (*play again together*), which keeps the group in a new
  lobby that others can still fill, or go back to the queue.
- Later, when there are enough players: optional themed queues.
- A player who joins mid-game watches until the next round, then plays with a score of 0. They are marked as joining late and
  are not ranked for that game.
- A player who disconnects keeps their seat for 60 s. After 2 missed rounds they are marked AFK and skipped.

## 7. Player interactions ("twists")

These are modular and can each be turned on or off per room. The proposal is to ship a small set in v1 and add the rest later.

### v1 *(decided)*
| Twist | How it works | Why |
|---|---|---|
| **Le choix du thème** (*theme draft*) | Each round, a rotating *maître de manche* picks one of 3 themes drawn at random. It's always on in public games. If the round master is AFK, a theme is picked at random after 8 s. | Gives agency and creates tactical play (pick a theme your rivals are weak in). |
| **Le choix de la difficulté** (*difficulty pick*) | The same round master then picks **Facile / Moyen / Difficile**. The question is drawn from that band, and points follow the question's own difficulty (§4). **[OPEN]** Free choice, or must each band be used? | Lets players trade safety for points. The round master can push a hard question on a theme they master. |
| **Le joker** | Played **while the question is open**, even after locking in an answer. If you are right, you earn **+2 for each opponent who fails**, up to +6. If you are wrong you only lose the joker. Three per player per game, and everyone sees who played one. | Rewards knowing what the others don't, and spotting it. |

The setup phase (§3, step 0) is therefore: round master sees 3 theme cards → picks one → picks a difficulty → everyone
sees "*Cinéma, difficile, 4 points*" with the question.

### Later
- **Le pari** (*crowd bet*): before the question appears (only its theme and difficulty are shown), bet on **how many
  players will get it right**: *Personne / Minorité / Majorité / Tous*. A correct guess gives +1.
- **More jokers**, once per game: *Indice* (shows the first letter and the answer length, points halved), *Défi* (forces a harder
  question on one target player), *Bouclier* (the next joker isn't used up if you are wrong).
- **Duel**: the two players with the closest scores get a head-to-head question in the final round.
- **Daily challenge** (*Tournée du jour*): 10 identical questions for everyone, played solo and async, with a daily leaderboard.
  It's cheap to run and good for retention.
- **Reactions/emotes** during reveal, which matter for the social feel.

## 8. Question selection

- Never repeat a question **within a game**, and avoid questions each player has **seen in the last N games**
  (stored per player, best effort in mixed rooms).
- Spread questions across sub-tags so that a *Cinéma* game is not 10 questions about the same movie.
- Players can **report** a question as wrong, outdated or offensive. Reported questions go to a moderation queue, and after
  enough reports they are auto-hidden.
- Many questions are time-sensitive ("current president of…"). Reports will catch these over time.

## 9. Accounts & progression

- Sign-in with Google, Microsoft, Discord, etc. (OIDC).
- **Guests are allowed in private rooms only** *(decided)*: a nickname is enough to join a friend's room. Public play
  requires signing in. A guest can later sign in and keep the current game's stats.
- Profile: avatar, level/XP, **per-theme mastery** (accuracy by super-theme), and history.
- Public lounges: a seasonal rating could come later. It's not needed for v1.

## 10. Mixed devices

- One responsive game screen. On mobile the answer field stays pinned above the keyboard, and the scoreboard collapses
  into a strip.
- No action needs precision or a hover, so mobile and desktop players are on equal terms. This is another reason
  to have no speed scoring, since typing on a phone is slower.

## 11. Visual direction: a bar at night *(decided)*

Lampo takes place at one bar counter, at night: dark green, brass, marble and dark wood, with ivory text. Brass is
the only accent. There are no mascots and no day version.

- **A lamp is a player.** Each player has a hanging lamp and a glass on the counter. A right answer keeps the lamp
  on and the glass full. A wrong or missing answer switches it off and empties the glass. Words always say the same
  thing next to it, and counts are worded "bonnes réponses", never "lampes".
- **Rounds are "tournées"** in the interface.
- **Pieces, not scenes.** `art/tournee/pieces.py` renders the wall, the counter, the lamps and the glasses as separate
  pictures, and `art/tournee/build.sh` writes them for the site. The page places them for 1 to 12 players, so every
  screen size shares them.
- **Phones** show lamps and glasses for up to four players. Beyond that, a list gives names, answers and points.
- **Home** keeps a panel on each side of the name. They hold the rules and the table code for now, and will make
  room for progress and rankings.
- Reduced-motion settings turn off every animation.

The first look, a daytime bistro with customers, stays in `art/bistrot` and `prototypes/bistrot` for reference only.

## 12. Decisions log

| Date | Topic | Decision |
|---|---|---|
| 2026-12-19 | Scoring | Difficulty-weighted, 1–5 points, plus the *Trouvaille* bonus |
| 2026-12-19 | v1 twists | Theme draft, difficulty pick, confidence wager ×2 |
| 2026-12-19 | Public play | A single matchmaking queue |
| 2026-12-19 | Guests | Allowed in private rooms only |
| 2026-12-19 | Visual direction | Bistro, pre-rendered 3D in layers |
| 2026-12-20 | Jokers | Replaced the ×2 wager: played during the question, with bonus points when opponents fail |
| 2026-12-20 | Home page | Sign-in button and nickname always visible |
| 2026-12-24 | Visual direction | A sober bar at night, replaces the first bistro. Each player is a lamp and a glass, each theme a bottle that fills with mastery. Scenes in `art/tournee/`, not in the game yet |
| 2026-12-24 | Name | **Lampo**, a flash in Italian, with a lamp in it: a player's lamp stays lit when they are right. "Kwiz" was a draft name; it only remains in Azure resources, browser storage keys and the repository, which players never see |

Chosen by Claude to get the first version online, easy to change:

| Topic | Choice |
|---|---|
| Defaults | 10 rounds, 30 s, auto-matching then votes. The host can change them |
| Difficulty pick | Free choice every time |
| Joker | You must be right yourself to get the bonus. +2 per opponent, +6 at most. No answer counts as failing, but not for someone who left or lost their connection. A won contest takes the bonus back. No jokers in solo practice |
| Nickname | Asked once, then kept on the device, and on the account for signed-in players |
| More than 4 players | Three opponents at the bar, changing each round. Everyone is in the score strip and the answer list |
| Solo practice | Added: ten questions alone, to try the game without friends |
| Public queue | Built. Everyone gets the same settings: 10 rounds, 30 s, vote, jokers. A silent player is skipped after 2 missed questions, and the game ends if only one player is left |

Still open:
1. The licence of the original question base, before sharing the game widely.
2. Whether any of the choices above should change after real games.
