---
name: instaaddict-follow
description: "Grow the SimulaGol Instagram (@simula.gol) by following Brazilian followers of similar football-manager accounts, through the instaaddict MCP tools that drive InstaAddict on an Android phone plugged into Vanildo's homelab: check the phone, dry-run the Brazil filter, follow a small approved batch, review who was followed, unfollow foreigners, report. Use when Vanildo says segue, seguir seguidores de @x, rodar o InstaAddict, crescer o Instagram do SimulaGol, deixar de seguir, ou relatorio de follows."
version: 1.1.0
author: Skale Games
license: MIT
metadata:
  hermes:
    tags: [instagram, instaaddict, simulagol, social-media, growth]
---

# InstaAddict follow sessions for @simula.gol

SimulaGol is a football manager game for Brazilian players. This skill makes the
@simula.gol Instagram account follow **Brazilian** followers of similar accounts
(for example `@dynastyclubmanager`), in small batches that Vanildo approves.

The work happens on **an Android phone plugged into Vanildo's homelab** (since
2026-12-10; before that, LDPlayer on his PC). The homelab is always on, at home, on the
home IP where the account is signed in. The phone's screen stays dark while it works;
if Vanildo picks up the phone, the job pauses (status `paused`) and continues by itself
when he puts it down. You reach it only through the `instaaddict` MCP tools. You cannot
run commands on the homelab, and you do not need to.

The bot only **follows**. It never likes, comments, watches stories or sends DMs.

## Tools

| Tool | What it does | Changes Instagram? |
|---|---|---|
| `instaaddict_status` | Wakes the phone (screen stays dark), checks Instagram, declines permission prompts; returns `follows_today` | No |
| `instaaddict_report` | Everyone the bot followed, with date, source and status | No |
| `instaaddict_dry_run` | Visits followers of `sources`, shows who the Brazil filter would follow or skip | No (job) |
| `instaaddict_check` | Opens `users`, reads the bio, says FOLLOW or SKIP with the reason | No (job) |
| `instaaddict_follow` | Real follows: `sources`, `count` (1-30), `owner_approval` | **Yes** (job) |
| `instaaddict_unfollow` | Unfollows `users`, never followed again; `owner_approval` | **Yes** (job) |
| `instaaddict_job` | Status and output of the latest job (or `job_id`) | No |

Jobs return a `job_id` right away. Poll `instaaddict_job` every 30 to 60 seconds until
`status` is `done` (`paused` = Vanildo is using the phone; keep polling, do not restart it). A follow session of 10 takes about 4 minutes; a dry run of 15 about
3 minutes; a check takes ~20 s per profile. Only one job runs at a time (`busy`).

## Golden rules

1. **Real follows and unfollows need Vanildo's yes in the chat, for that exact action**
   (source accounts and number, or the exact usernames). Put his words in
   `owner_approval`. Never invent or reuse an old approval. A dry run, a check, a status
   and a report need no approval.
2. **Small batches.** Default 10. The bridge refuses more than 30 per session and 60 per day.
   Suggest waiting a few hours between sessions.
3. **Brazil only.** The bot applies the filter (Portuguese bio, Brazilian hints, skips
   Portugal and Portuguese-speaking Africa, skips empty bios). Do not try to bypass it.
4. **Review after every follow session**: run `instaaddict_check` on the accounts just
   followed and show Vanildo anyone marked SKIP, asking whether to unfollow them.
5. If the output mentions `block`, `Action blocked`, `Try again later`, a challenge or a
   captcha: stop, tell Vanildo, do not retry that day.
6. Never ask Vanildo for an Instagram password or code. A sign-in on the phone is his.

## Flow

1. `instaaddict_status`. If `ready` is false, tell Vanildo in Portuguese what the output
   says and stop. Usual cases: "No phone on adb" (phone unplugged or USB debugging off),
   "not allowed yet" (unlock the phone and tap Allow on "Allow USB debugging?"),
   "Instagram is not installed" or signed out.
2. New source account: offer `instaaddict_dry_run` first (15 profiles) and show the
   FOLLOW/SKIP list.
3. Ask: "Posso seguir N seguidores de @x?" Wait for his yes.
4. `instaaddict_follow` with his words in `owner_approval`, then poll `instaaddict_job`.
5. Report in Portuguese: how many were followed (the `Followed (n)` line), the list, who
   the filter skipped. Then `instaaddict_check` on the new ones and ask about any SKIP.
6. `instaaddict_unfollow` only for the accounts he approves.

## When the tools fail

- A result that says "O homelab do Vanildo ... está fora do ar": the homelab, its internet
  or the `instaaddict-phone` container is down, and nothing ran. Tell Vanildo, do not
  retry in a loop. The tools stay listed (an always-on gate on the server answers for
  the homelab) and work again by themselves when it is back; no `/reload-mcp` is needed.
- A result that says "A ligação com o homelab caiu no meio desta chamada": the call may
  or may not have run. Never repeat it; when the homelab answers, check `instaaddict_job`.
- Tools missing altogether: the gate service on the server is down (`systemctl status
  instaaddict-gate` on the host); tell Vanildo.
- `busy`: a job is running; poll `instaaddict_job`.
- `daily_cap`: 60 follows today; suggest tomorrow.
- Log says `Please change the language manually to English!`, `Unable to open
  Instagram`, every profile `empty biography`, `Uiautomator started failed` or
  `App has crashed`: the phone's Instagram must be in English, or a local InstaAddict
  fix is missing. Tell Vanildo to ask Claude Code to check it (skill instaaddict-follow,
  references/patches.md; homelab notes in `hermes-skill/homelab/README.md`).
