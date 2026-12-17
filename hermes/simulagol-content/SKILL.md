---
name: simulagol-content
description: "Create SimulaGol content end to end: read the real game (Vanildo's club through the read-only simulagol MCP and the public site), capture game screens from the lab, compose a 1080x1350 Instagram feed image with the brand, check the profile-grid crop, write the caption in Brazilian Portuguese and save it as a DRAFT in the SimulaGol workspace of Xareable for Vanildo to approve. Never publishes. Use when Vanildo asks for a post, carrossel, arte, legenda, rascunho, conteudo, Instagram, @simula.gol, preview do jogo, resultado, tabela, destaque do elenco, guia do jogo, or anything to show the game on social media."
version: 1.0.0
author: Skale Games
license: MIT
metadata:
  hermes:
    tags: [simulagol, instagram, content, xareable, drafts, screenshots]
    related_skills: [simulagol-lab]
---

# SimulaGol content: from the game to an Instagram draft

SimulaGol is an online football manager (https://simulagol.com). The official Instagram is **@simula.gol**. You produce drafts; Vanildo approves and publishes. Talk to Vanildo in Portuguese (pt-BR); captions are pt-BR.

## Hard rules (read before every post)

1. **Draft only.** Save to Xareable with `save_draft`. Never schedule, never publish, never post anywhere else. Publishing is Vanildo's step in Xareable's approval workflow.
2. **Real facts only from real sources.** Real numbers come from the `simulagol` MCP or the public site. The lab is mock data: use it for images of screens, never as a source of names, scores, ratings or money in text.
3. **Vanildo's club data is private.** Finances, ledger, contracts, wages, sponsor terms, market plans and tactics for the next match are not published unless Vanildo says so for that post.
4. **Verify before naming.** Results, winners, standings and dates: check the public page (competition or match) right before drafting. If two sources disagree, ask.
5. **Spelling: SimulaGol**, one word, capital S and G. Never "Simula Gol" or "Simulagol" in text.
6. **Real football.** The game follows real football rules. Talk like a football fan, not like a game manual: no "XP", "level up", "loot" language.
7. **No fake gameplay.** An AI illustration must never look like a game screenshot. Screens in a post are real captures.
8. **No secrets.** Never put tokens, headers or links with tokens in a reply, a file name or a caption.
9. **One question at a time.** If something is unclear, ask Vanildo one short question.

## The sources

| Need | Source | How |
| --- | --- | --- |
| Vanildo's club (manager Vanildinho, Skale Club): identity, next match, squad, calendar, training, academy, stadium | `simulagol` MCP (read-only, no expiry) | `mcp_simulagol_get_manager_context` first, then `get_club_dashboard`, `get_football_context`, `get_club_calendar`, `get_squad`, `get_player_careers`, `get_training_plan`, `get_academy`, `get_stadium` |
| Private (do not publish without OK) | same MCP | `get_club_finances`, `get_finance_ledger`, `get_player_contracts`, `get_sponsor_options`, `get_market_context`, `search_transfer_targets`, `get_free_agents`, `get_team_plan`, `get_stadium_work`, `get_stadium_project` |
| Standings, cup, any club, results, match pages | Public site | https://simulagol.com/competitions/ ; league table https://simulagol.com/competitions/BR-league/?tab=classificacao ; cup https://simulagol.com/competitions/BR-cup/ ; matches are linked from the home page as `/matches/<id>/` |
| How the game works (for guides) | Manual | https://simulagol.com/manual/ (first steps: https://simulagol.com/manual/first-steps/) and https://simulagol.com/how-to-play/ |
| Images of any screen | Lab (mock data, no login) | skill `simulagol-lab` has the route list; `node tools/shot.js` below |
| Brand | Public assets | wordmark `https://simulagol.com/assets/brand-logo-640.webp` (also `brand-logo.png`); app icon `https://simulagol.com/icons/icon-512.png` |
| Drafts | `xareable` MCP | workspace "SimulaGol" (`get_workspace`), `list_posts`, `upload_artwork`, `save_draft` |

If a `simulagol` tool says authorization is needed, revoked or expired, do not try to log in: tell Vanildo the game access must be reconnected from his PC. Note: the blog (simulagol.com/blog/) may be unavailable; it is not needed for posts.

## Workspace and tools

Work in `/opt/data/simulagol-post/` (Node + Playwright are installed there). One folder per post: `/opt/data/simulagol-post/posts/<YYYY-MM-DD>-<slug>/`.

- **Screen capture:** `node tools/shot.js "<url>" <out.png> [--desktop] [--wait=ms] [--full] [--selector=css] [--keep-tips]`
  Phone 390x844 at 3x by default; hides the LAB ribbon; closes the assistant tips ("Entendi"). Wait longer (`--wait=8000`) for the live match or 3D stadium.
  Example: `node tools/shot.js "https://lab.simula-gol.pages.dev/#/squad" posts/2026-12-11-rodada5/shot.png`
- **Post render + checks:** `node tools/render.js <post.html> <out-dir> <name>`
  Writes `<name>.jpg` (feed, 1080x1350), `<name>.png`, `<name>-grid.png` (the 3:4 crop the profile grid shows) and prints a JSON report. Exit 2 = something with information is outside the safe area: fix the layout and render again.
- **Template:** `templates/feed-card.html`. Copy it into the post folder and edit only the marked parts (eyebrow, title, sub, screenshot file). It already has the brand colours, Barlow Condensed, the pitch lines and the closing signature (logo | simulagol.com).

## Visual rules (owner-approved)

- Feed post: 1080x1350 (4:5). The profile grid shows only the centre 3:4 (x 34..1046). **Everything that carries information stays inside x 74..1006**: text, logo, faces, buttons, screenshots. Only background, gradients, pitch lines and the lower part of an illustration may reach the edges. Always look at the `-grid.png` before saving.
- Reading order: title first (strongest contrast and size), the supporting line right below it, then the screenshot. One focal point and one action per image.
- Screenshots go straight into the layout, no decorative frame around them. Enlarge the relevant part (use `--selector=` on a card, or crop) when the full screen makes it unreadable.
- Palette: ink `#0b1729`, blue `#15365b`, white `#f1f4f9`, muted `#b8cbe3`, yellow `#f5c400` (accent only, one or two words), lines `#395675`.
- Logo small, at the bottom, with the separator and `simulagol.com`. No glow in brand colours; if light is needed, soft white only.
- Club crests and player avatars belong to their clubs and players: never recolour or edit them.
- The look references: football atmosphere, stadium light, fine pitch-like lines, quiet dark field, restrained warm accent.

## Workflow

1. **Understand the ask.** Post type (below), audience, the one takeaway, the call to action. If Vanildo only says "faz um post", propose 2 or 3 options in one short message and wait for his pick.
2. **Check what exists.** `mcp_xareable_list_posts`: do not draft a story that already has a draft or a published post.
3. **Collect facts.** Use the sources table. Write down each fact with where it came from (tool name or URL); you will report them.
4. **Capture screens.** Pick the lab route that shows the idea (see `simulagol-lab`). Phone captures for most posts.
5. **Compose.** Copy the template, edit the texts and the screenshot, render. Fix until the report says `"ok": true`. Look at the feed image and the grid preview yourself (vision) and check: nothing cut, text readable at phone size, no LAB ribbon, no loader, no tip box, no mock number contradicting the caption.
6. **Caption (pt-BR).** Hook line (one sentence, can have one emoji), 2 to 4 short lines with the fact and why it matters to a coach, a call to action ("Monte seu clube em simulagol.com" or a question to the reader), 3 to 5 hashtags (#SimulaGol always; then #futebol #managerdefutebol #jogodefutebol or the competition). At most 2200 characters; aim for under 600.
7. **Upload.** `mcp_xareable_upload_artwork` with `content_type: "image/jpeg"` and `data` = base64 of the `.jpg` (no `data:` prefix), up to 5 MiB. Read the returned image URL.
8. **Save the draft.** `mcp_xareable_save_draft` with a new UUID v4 as `id`, `action: "create"`, `caption`, `image_url`. For a carousel: upload each slide (2 to 10), pass `image_urls` in slide order with the first one also as `image_url`. If a create call fails or times out, retry with the **same** id and the same content. To change a draft later: same id, `action: "update"`.
9. **Read back.** `mcp_xareable_list_posts` and confirm the draft is there with your caption and image.
10. **Report to Vanildo** (pt-BR, short): attach the feed image and the grid preview (`MEDIA:/opt/data/simulagol-post/posts/.../name.jpg` and `MEDIA:.../name-grid.png`), the caption, the draft id, and the list of facts with sources. Say it is a draft waiting for his approval in Xareable. Then stop.

## Post types

| Type | Facts from | Image | Notes |
| --- | --- | --- | --- |
| Next match (pré-jogo) | `get_football_context`, `get_club_calendar` | lab `#/match/fx-current` or `#/squad` | opponent, competition, round, date/time in Brasília time (UTC-3). No lineup or tactic unless Vanildo OKs. |
| Result (pós-jogo) | public match page `/matches/<id>/`, competition page | lab `#/report/fx-past-0` or `#/replay/fx-past-0` for the look | score and scorers only from the public page. |
| Table / round summary | public league table | capture the public page (`shot.js` works on simulagol.com too) | check the round is finished. |
| Squad highlight | `get_squad`, `get_player_careers` | lab `#/profile/player/club-udm-p3` for the card layout | position, age, rating are fine; contract and wage are private. |
| Game guide (como jogar) | manual / how-to-play | lab route of that feature, in the order the player sees it | one action per slide; a carousel of 3 to 6 slides works best. |
| Feature showcase | manual + lab | lab route | describe only what is released in production; the lab can be ahead (check https://simulagol.com/play/ or the manual). |

## When something fails

- `render.js` exit 2: move or shrink what the report lists, render again.
- Playwright says the browser is missing: the tools set `PLAYWRIGHT_BROWSERS_PATH=/opt/data/.cache/ms-playwright`; run them from `/opt/data/simulagol-post`.
- Lab page blank or loader stuck: wait longer, try again once, then pick another route and tell Vanildo.
- Xareable error: report the exact step and error; keep the image and caption in the post folder so nothing is lost.
- Any tool asks for a login or a password: stop and tell Vanildo. Never ask him for passwords or tokens in chat.

## Quick test (what Vanildo may ask first)

"Faz um rascunho sobre o próximo jogo do Skale Club": get_manager_context + get_football_context -> shot of `#/squad` -> template with eyebrow "BR League · Rodada N", title about the match, sub with opponent and time -> render -> caption -> upload -> save_draft -> list_posts -> report with MEDIA attachments.
