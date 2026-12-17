---
name: simulagol-lab
description: "See SimulaGol from the inside without an account: the lab preview at https://lab.simula-gol.pages.dev runs the whole game on mock data (training, finances, academy, scouting, squad, tactics, live match, replays, stadium, market, inbox, share art). Use it to look at screens, take screenshots for posts, blog covers and stories, or to understand a feature. Use when Vanildo asks for a print/captura/tela do jogo, a screen behind the login (treino, financas, base, olheiros, elenco, tatica, estadio, mercado), or wants to show a feature that is not on the public site."
version: 1.1.0
author: Skale Games
license: MIT
metadata:
  hermes:
    tags: [simulagol, screenshots, content, lab, preview]
---

# SimulaGol lab: the game from the inside, no login

The lab is the studio's review copy of the SimulaGol game. Vanildo checks every change there
before it goes to production. For you it is the safe way to see any screen.

- Address: https://lab.simula-gol.pages.dev
- No account and no Google sign-in: every visit is already signed in to a mock manager and club.
- Mock data only. It never touches the real game, its database or any real player.
- No analytics: your visits do not count as traffic.
- Read only in practice: anything you click changes only your browser tab.

## Two rules for anything you publish

1. **Mock numbers are not real.** Clubs, players, results, money and tables in the lab are
   test data. Use lab screenshots to show how a screen or feature looks, never as real
   standings, real results or real club news. For real data use the public site
   (https://simulagol.com, for example `/competitions/`, `/teams/`, `/news/`).
2. **The lab can be ahead of production.** It may show a feature that players do not have yet.
   Before a post says a feature is live, open the same place on https://simulagol.com/play/.
   If it is not there, ask Vanildo before announcing it.

Also crop out the yellow **LAB** badge in the header before using a screenshot. Tapping it
opens the lab jump menu (see below), which is useful but should never appear in a post.

## How to reach a screen

Routes are hash links. Open `https://lab.simula-gol.pages.dev/#/<route>`:

| What | Route |
|---|---|
| Club home | `#/club` |
| Squad / elenco | `#/squad` |
| Player page | `#/profile/player/club-udm-p3` |
| Tactics / tatica | `#/tactics` |
| Training / treino | `#/training` |
| Medical | `#/medical` |
| Academy / base | `#/academy` |
| Scouting / olheiros | `#/scouting` |
| Finances | `#/finance` |
| Sponsors | `#/sponsors` |
| Contracts | `#/contracts` |
| Stadium (3D) | `#/stadium` |
| Transfer market | `#/market`, `#/transfers`, `#/free-agents`, `#/house-market` |
| Calendar | `#/calendar` |
| Standings | `#/table` |
| Next / live match | `#/match/fx-current` |
| Match replay | `#/replay/fx-past-0` |
| Match report | `#/report/fx-past-0` |
| Pre-match preparation | `#/preparation` |
| Friendlies | `#/friendlies` |
| Inbox | `#/inbox` |
| Ranking | `#/ranking` |
| Career | `#/career` |
| Store | `#/store` |
| Competitions (path route) | `/competitions/` |
| Share art (result posters) | `?mock=1#/dev/share-art` |

Situations are query switches placed before the hash:

| Situation | URL |
|---|---|
| Live match at minute 60 | `https://lab.simula-gol.pages.dev/?live=60#/match/fx-current` |
| Kick-off countdown (4 min to go) | `https://lab.simula-gol.pages.dev/?kick=240#/match/fx-current` |
| Half-time | `https://lab.simula-gol.pages.dev/?live=45#/match/fx-current` |
| Substitution board | `https://lab.simula-gol.pages.dev/?live=50#/match/fx-current`, then tap Substituir |
| Live match against a human coach | `https://lab.simula-gol.pages.dev/?live=60&coach=human#/match/fx-current` |
| Visitor (public landing) | `https://lab.simula-gol.pages.dev/?visitor=1` |
| Signed out | `https://lab.simula-gol.pages.dev/?fresh=1` |
| New account onboarding | `https://lab.simula-gol.pages.dev/?newgoogle=1&phone=off` |

If a route shows an empty or unexpected page, open the LAB badge menu or start from `#/club`
and use the game's own navigation. Do not guess more routes.

## Screenshots

- Phone (most players): viewport 390 x 844, portrait. Desktop: 1440 x 900.
- Wait until loaders finish. Every waiting area shows the game's loader; never capture it.
- The live match and the 3D stadium animate: wait a few seconds after load before capturing.
- Instagram feed post (4:5, 1080 x 1350): keep anything important inside the centre 3:4 area,
  because the profile grid crops the edges. Keep the logo small.
- Name files by what they show, for example `simulagol-training-phone.png`, and give
  Vanildo the alt text and caption with the image.

## Real data: the `simulagol` MCP (read-only)

The lab is mock data. For the real game, use the `simulagol` MCP tools (`mcp_simulagol_*`). They read Vanildo's own account (manager Vanildinho, club Skale Club) with 21 read-only permissions: no tool can change anything in the game.

- Start with `get_manager_context` (who, which club, what is next), then `get_club_dashboard`.
- Squad and tactics: `get_squad`, `get_team_plan`, `list_formations`. Calendar: `get_club_calendar`. Money: `get_club_finances`, `get_finance_ledger`, `get_sponsor_options`. Stadium: `get_stadium`, `get_stadium_work`, `get_stadium_project`. Market: `get_market_context`, `search_transfer_targets`, `get_free_agents`, `get_player_contracts`. Training and youth: `get_training_plan`, `get_academy`. Careers: `get_player_careers`. Football rules: `get_football_context`.
- This is Vanildo's private club data. Use it to understand and to draft; never publish his finances, contracts or plans without his explicit OK for that post.
- The access has no expiry (Vanildo's choice). If a tool still answers that authorization is needed, revoked or expired, do not try to log in yourself: tell Vanildo the game access must be reconnected from his PC.
- To show a screen, still use the lab (screenshots) or the public site; the MCP returns data, not images.

## What the lab does not cover

- Real data of real players and clubs: use the `simulagol` MCP above or the public site.
- Server rules and economy changes that are not built yet: the lab shows the screens only.
- Publishing anything: the lab cannot post to the blog, Instagram or the forum.
