# Farm Quiz — Architecture (v0.2)

> Status: **first version online** since 2026-12-19: private rooms with guests, and solo practice. Google sign-in and the
> public queue are built, and go online once the game is registered with Google (`infra/google-client-id`). Rules come from
> [game-design.md](game-design.md).

## 1. What drives the design

| Need | Consequence |
|---|---|
| No charge when nobody plays | No always-on server: compute must scale to zero |
| Live rooms, timers, votes | One authority per room, pushing updates to players over WebSocket |
| Speed earns nothing | Latency of 100–200 ms is fine, so one region is enough |
| Free-typed answers | Answers are checked on the server, and the accepted answers never reach the browser before the reveal |
| Small team, hobby budget | Few moving parts and one language |

## 2. Overview

```mermaid
flowchart LR
  B["Browser<br>bistro UI"] -->|page and images| S["Static Web Apps<br>Free plan"]
  B <-->|"WebSocket: the game<br>HTTPS: sign-in, wake-up"| G["Game server<br>Container Apps, 0 or 1 copy"]
  G -->|managed identity| C[("Cosmos DB<br>free tier")]
  G <-->|sign-in| O["Google, Microsoft, Discord"]
  H["GitHub"] -->|"tested image, by digest"| G
  H -->|page| S
```

1. The page comes from static hosting, which is always up and free. The bistro appears straight away.
2. Opening the page also sends a wake-up request to the game server. While it starts, the menu is already on screen.
3. Starting or joining a game opens a WebSocket. The server runs the whole round and the browser only displays it.

## 3. Choices

| Part | Choice | Why, and what was rejected |
|---|---|---|
| Page hosting | **Static Web Apps, Free** | 100 GB/month and 250 MB per app, plenty for about 2 MB of images. No SLA. The Standard plan (€8.20/month) would only add a proxy we don't need. |
| Game server | **Container Apps Express, 0.25 vCPU / 0.5 GiB, min 0, max 1** | No compute charge at zero. *App Service B1* bills about €12/month even when idle. *Functions + SignalR/Web PubSub* adds a service and spreads each room's timers and state over many short calls. |
| Live state | **In the server's memory**, saved to Cosmos at each phase | One copy means no Redis and no coordination. A trivia room is tiny, so one copy should hold hundreds of players (to be load-tested). |
| Database | **Cosmos DB for NoSQL, free tier** | 1,000 RU/s and 25 GB free for the life of the account. *Serverless* can't use the free tier and would bill storage (€0.28/GB) and requests (€0.27 per million RU). |
| Language | **TypeScript everywhere**, Node 24 | Message types and rules are shared by browser and server. |
| Frontend | **Vite + Preact**, plain CSS | The bistro page is already plain HTML/CSS/JS. Preact handles the changing parts (card, scores, lobby) and weighs very little. |
| Server | **Node's own HTTP server + `ws`** | One health page and one WebSocket need no framework. A game framework such as Colyseus adds state syncing we don't need. |
| Container image | **GitHub Container Registry, public** | Free. Tagged with the commit, but Azure runs it **by digest**, so rewriting a tag changes nothing online. It holds no secrets, and none of the question base. Our own tie-break questions (`apps/server/estimates.json`) are in it, and in the public repository, answers included. |
| Releases | **GitHub Actions, on every push to `main`** | Tests, builds the image, then puts the server and the page online. See §9b. |
| Infrastructure | **Bicep + `tools/deploy.sh`** | Changes to the Azure resources themselves, from the owner's PC: they hand out rights, so GitHub can't make them. |
| Region | **France Central**; East US 2 for Static Web Apps | Close to French players. Static Web Apps isn't offered in France Central and West Europe refuses new customers. Its files are served worldwide and hold no player data. |

**The free tier must be switched on when the Cosmos account is created.** It can't be added later, and there is one per subscription.

## 4. The game server

**Rooms.** Each room is a small state machine: lobby → setup → question → validation → reveal → … → final scores.
The rules are a pure function, `(state, event) → state + effects`, with no network or clock inside, so every rule
can be tested without a server.

**Messages.** JSON, validated on arrival.

| Browser → server | Server → browser |
|---|---|
| `create`, `join`, `resume`, `configure`, `start`, `choose`, `draft`, `lock`, `joker`, `vote`, `contest`, `ready`, `react`, `report`, `again`, `leave` | `seat` (the player's token), `view` (everything this player may see, sent again at each change), `react` (passed on, never stored), `error` |

- Each player receives only what they may see: no accepted answers, and no other player's text before the reveal.
- Phases carry an end time set by the server. The browser only draws the countdown.

**Dropped connections.** Phones lock and networks switch, so reconnecting is a normal event: the browser reconnects by
itself, sends its room and token, and gets a fresh `view`. The seat is held for the rest of the game, and a drop shorter than
8 seconds doesn't count as being away.

**Restarts.** On shutdown the platform gives 30 seconds' notice. The room is saved at each phase change, so a restarted
server reloads it and replays the current phase. Deploys still interrupt a round briefly.

**Staying awake, then sleeping.** An open WebSocket does **not** keep an Express server awake: in the trial it was stopped
about 5½ minutes into a live connection. So while in a room, each browser also sends a tiny HTTP request every minute,
and a heartbeat every 20 seconds because silent connections are cut after 4–5 minutes. Outside a room it sends none and holds no socket. The server sleeps about 5 minutes after the last activity.

**Growing beyond one copy.** Room codes would gain a prefix naming the server that owns them, and the public queue would
move to Cosmos. Not needed for v1.

## 5. Data

One Cosmos database with 1,000 RU/s shared by all containers.

| Container | Key | Content | Expires |
|---|---|---|---|
| `questions` | `/id` | text, answers, difficulty, band, tags, super-themes, random number, hidden flag | never |
| `players` | `/id` | display name. Later: avatar, XP, mastery per theme, last 20 games, last 500 question ids seen | on deletion |
| `sessions` | `/id` | hashed session token, player | 30 days |
| `rooms` | `/id` | saved state of live rooms | 2 h |
| `feedback` | `/questionId` | reports and alias candidates accepted by vote | after moderation |

- **Picking a question:** filter by theme, band and not hidden, start from a random number and take the next few, then drop
  the ones players have seen. The cost must be measured, with a target under 50 RU.
- **Importing** the 57,766 questions is a script run by hand. At 1,000 RU/s it should take roughly 10 minutes. It also
  groups the 364 tags into super-themes, drops `motion twin`, and reports any theme and difficulty with too few questions.
- **Questions stay out of the repo and the image** until their licence is confirmed, because both are public.

## 6. Sign-in

- **Google only, for now.** The page sends the player to Google, which returns a signed ID token to the page. The server checks
  its signature, issuer, audience and expiry. This flow (OIDC `id_token`) needs **no client secret**, so there is none to store.
- The browser makes a random secret and gives Google only its hash, as the nonce. The server wants both, so a stolen
  token alone is useless.
- We ask for the `openid` scope only: Google tells us neither the name nor the email.
- Microsoft can follow the same way. Discord has no ID token in the browser, so it needs its own adapter and a secret.
- In development, `npm run dev` starts a stand-in for Google. The server ignores it when it uses Cosmos.
- It then gives the browser its own random session token. We never use the provider's token as a session.
- The token is sent in the request body or in the first WebSocket message, never in a URL. It isn't a cookie, because the page and
  server sit on different domains, where browsers block cookies. The cost is that injected script could read it, so the
  page gets a strict content policy and always shows player text as plain text.
- **Guests** only get a seat token, tied to one private room. The public queue wants a session.
- We store a hash of the provider's id and a chosen display name, **not the email**. Players can delete their account.

## 7. Security and abuse

- The server reaches Cosmos through a user-assigned managed identity (the only kind Express supports), with no database key anywhere. Sign-in needs no secret either.
- Checked origins, limits on message size and rate, and limits on rooms and join attempts per address.
- Room codes: 6 characters without vowels or look-alikes, hundreds of millions of combinations.
- `max 1` copy also caps the bill if someone floods the server.

## 8. Cost

Live prices for France Central, checked on 2026-12-19, before tax.

| Situation | Cost per month |
|---|---|
| Nobody plays | **€0** |
| Server awake up to about 200 hours (6–7 h a day) | **€0**, within the monthly free grant |
| Each hour awake beyond that | about **€0.025** |
| Worst case: awake all month | about **€13**, so under €0.45 a day |

These assume the subscription's free grants aren't used by another project, and that logs stay within their free allowance
(capped at 0.1 GB a day). A budget alert emails the subscription owner at €7.50 and €15 a month. It warns, but doesn't stop anything.

## 9. Hosting trial (2026-12-19)

Three test servers on each version, 12 wake-ups each, from a PC in France.

| | Standard | Express |
|---|---|---|
| Wake-up from zero: median (range) | 18.9 s (9.9–25.2) | **6.3 s** (5.9–8.7) |
| Answer once awake | 52 ms | 67 ms |
| Goes to sleep after | about 6 min | about 5½ min |
| Accepts WebSockets | yes | yes |
| Cuts a silent connection after | 4 min | 5 min |
| Stays up during a live WebSocket alone | yes, over 17 min | **no**, stopped after 5½ min |
| Stays up with one HTTP request a minute | yes | yes |
| Works with a personal Microsoft account | yes | yes, through the API |

**Decision: Express.** The menu is on screen while the server wakes. Express has no custom domains yet, so the game
server keeps its Azure address. Players never see it.

**The page's own address is `farmquiz.app`.** It is linked once, by hand, in the `kwiz` static site's *Custom domains*
page: a TXT record at the registrar proves we own the name, then an ALIAS record points it to the `azurestaticapps.net`
address, which keeps working. The game server (`ALLOWED_ORIGINS`) and Google's sign-in settings must both list it.

## 9b. Releases and who can make them

```mermaid
flowchart LR
  P["Push or merge<br>to main"] --> T["test<br>types, tests, build"] --> I["image<br>ghcr.io, by digest"] --> D["deploy<br>environment: production"]
  D -->|"signs in as kwiz-deploy<br>(no password)"| A["Azure: server image, page"]
```

- **Pull requests and other branches** are tested only. They never get the image or the deploy step.
- **The `production` environment on GitHub** only accepts the `main` branch. It holds three plain values: the
  identity's client id, the tenant and the subscription. None of them is a secret.
- **Azure trusts GitHub's signed word** that a job runs in this repository's `production` environment
  (a *federated credential*). There is no password or key to steal or rotate.
- **`kwiz-deploy` can do two things**: change the server app (*Container Apps Contributor* on the app and its
  environment) and fetch the page's publishing key (a custom role with two permissions). It can't read the database,
  touch other resources, spend money elsewhere or give anyone rights.
- **So anyone who can push to `main` can release**, without any Azure role. Who that is is a GitHub setting:
  collaborators, and the rules on `main`.
- **Changing the Azure resources** (`infra/main.bicep`) is still done by the owner with `bash tools/deploy.sh`.
- The released code runs as the game server, with its access to the game data (accounts, sessions, rooms). Releasing
  is trusted work: give write access accordingly.

## 9c. Staging, to try ideas

A second Kwiz (`infra/staging.bicep`), released by every push to the `staging` branch in the same way as `main`.

| Its own | Shared with the real Kwiz |
|---|---|
| Page and address (`kwiz-staging`), game server (`kwiz-server-staging`) | Resource group, Container Apps environment, logs |
| Identities: `kwiz-server-staging`, `kwiz-deploy-staging`, GitHub's `staging` environment | Google client id, which must list the staging address too |
| Containers `staging-rooms`, `staging-players`, `staging-sessions`, `staging-feedback` | Cosmos account and database, with its 1,000 RU/s, and the `questions` container |

- **The staging server can't touch real data.** Its identity can write to the `staging-*` containers and read `questions`,
  nothing else. `COSMOS_PREFIX` tells the server which containers to use.
- **What it can disturb:** both share 1,000 RU/s and the free grants, so don't load test staging while people play.
- **Trying another question base** needs a container of its own: staging can't write to `questions`.
- **Changing its Azure resources:** on the `staging` branch, `bash tools/deploy.sh staging`.
- The page and server are public, like the real ones.
- **Its address is `staging.farmquiz.app`**: a CNAME record at the registrar, linked by hand to the `kwiz-staging` static site.

## 10. What exists, and what comes next

| Done | Next |
|---|---|
| Rules, with tests | Register the game with Google |
| Private rooms, solo practice, reconnection | Profiles, history, questions already seen |
| Questions in Cosmos, releases from GitHub | Screen to moderate reports and alias candidates |
| Robot players for testing | Load test |
| Google sign-in, public queue | Fair-play reputation, reporting players, Microsoft and Discord |

```
apps/web         bistro UI
apps/server      rooms, WebSocket, Cosmos
packages/rules   game rules, answer matching, themes
infra            Bicep
tools            release, deploy, question import, robot players
art              Blender scene
```

Run it locally: `npm install`, then `npm run dev`. It reads `questions.json`, keeps rooms in memory, and stands in for Google.
Robots: `node tools/bots.mjs <code> 3`.

## 11. Still to decide

1. The question base's licence, before sharing the game beyond friends.

## Sources

- Container Apps: [billing](https://learn.microsoft.com/en-us/azure/container-apps/billing), [scaling](https://learn.microsoft.com/en-us/azure/container-apps/scale-app), [ingress](https://learn.microsoft.com/en-us/azure/container-apps/ingress-overview), [shutdown](https://learn.microsoft.com/en-us/azure/container-apps/application-lifecycle-management), [sleep during WebSockets, user report](https://github.com/microsoft/azure-container-apps/issues/252)
- Express: [overview](https://learn.microsoft.com/en-us/azure/container-apps/express-overview), [FAQ](https://learn.microsoft.com/en-us/azure/container-apps/express-faq), [general availability](https://techcommunity.microsoft.com/blog/appsonazureblog/azure-container-apps-express-is-now-generally-available/4559101), [wake-up timings](https://techcommunity.microsoft.com/blog/appsonazureblog/azure-container-apps-express-for-shipping-container-apps-fast/4531371)
- Cosmos DB: [free tier](https://learn.microsoft.com/en-us/azure/cosmos-db/free-tier), [serverless](https://learn.microsoft.com/en-us/azure/cosmos-db/serverless)
- Static Web Apps: [plans](https://learn.microsoft.com/en-us/azure/static-web-apps/plans), [quotas](https://learn.microsoft.com/en-us/azure/static-web-apps/quotas), [linking Container Apps](https://learn.microsoft.com/en-us/azure/static-web-apps/apis-container-apps)
- Registry: [GitHub Packages billing](https://docs.github.com/en/billing/concepts/product-billing/github-packages)
- Prices: [Azure Retail Prices API](https://prices.azure.com/api/retail/prices)
