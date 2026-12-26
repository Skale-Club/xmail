#!/usr/bin/env bash
# Connects OpenClaw to its own Telegram bot. The token is typed at a hidden prompt and never printed.
# Use a new bot, never the Hermes one: two processes cannot poll the same bot.
set -euo pipefail
cd "$(dirname "$0")"
umask 077

read -rsp "Token of the NEW OpenClaw bot, from BotFather (hidden): " token
echo
[[ $token =~ ^[0-9]+:[A-Za-z0-9_-]{30,}$ ]] || { echo "That does not look like a bot token. Nothing was changed."; exit 1; }

{ grep -v '^TELEGRAM_BOT_TOKEN=' openclaw.env || true; printf 'TELEGRAM_BOT_TOKEN=%s\n' "$token"; } > openclaw.env.new
mv openclaw.env.new openclaw.env
docker compose up -d
# Registering the bot needs the gateway either up or stopped, not halfway through its start.
for _ in $(seq 1 60); do
  docker compose exec -T openclaw node -e 'fetch("http://127.0.0.1:18789/readyz").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' && break
  sleep 2
done
docker compose exec -T openclaw node openclaw.mjs channels add --channel telegram --use-env
docker compose restart openclaw
echo "Done. In about a minute, message the bot. It answers with a pairing code. Approve it with:"
echo "docker exec openclaw node openclaw.mjs pairing approve telegram <CODE>"
