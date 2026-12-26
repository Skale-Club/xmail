# OpenClaw on the Xmail host

[OpenClaw](https://openclaw.ai) runs next to [Hermes](../hermes/README.md) on the shared Hetzner host
so the owner can compare both agents. Installed on 2026-12-25. It is not part of Xmail.

| | |
|---|---|
| Directory | `/opt/openclaw` (`docker-compose.yml`, `connect-telegram.sh`, `connect-homelab.sh`, `openclaw.env` with mode 600) |
| Container | `openclaw`, image `ghcr.io/openclaw/openclaw:2026.12.20` (pinned, no auto-update) |
| Data | Docker volumes `openclaw_openclaw-data` and `openclaw_openclaw-auth` |
| Port | `127.0.0.1:18789` only. The gateway token gives full control, so never publish it |
| Limits | 1.5 GB RAM, 2 GB with swap (1 GB was killed on the second Telegram message), 0.75 CPU, low CPU priority, first to be killed when memory runs out |

It shares no network, volume, credential or bot with Hermes or Xmail. It has no MCP server and no
access to the email system. Its home lab access is described below.

## Finish the setup (owner)

Run these on the host (`ssh root@<host>`).

1. Sign in to the model. This prints a URL and a code for the ChatGPT account:

   ```bash
   docker exec -it openclaw node openclaw.mjs models auth login --provider openai --device-code
   docker exec openclaw node openclaw.mjs models set openai/gpt-6.2-sol
   ```

2. Create a **new** bot in BotFather, then connect it. Hermes keeps its own bot, because two processes
   cannot poll the same one:

   ```bash
   bash /opt/openclaw/connect-telegram.sh
   ```

3. Message the new bot and approve the pairing code it returns:

   ```bash
   docker exec openclaw node openclaw.mjs pairing approve telegram <CODE>
   ```

## Home lab access and Hermes skills

The owner asked for the same home lab access as Hermes (2026-12-25). OpenClaw has its own SSH key,
`openclaw-agent`, for the user `vanildinho`, who can use Docker. That is close to administrator access.

- Files: `~/.openclaw/homelab-ssh` in the container. Notes for the agent: `~/.openclaw/workspace/TOOLS.md`.
- The Cloudflare tunnel uses the service token `openclaw` (no expiry). The policy "OpenClaw machine access" allows it
  on the Access application "Homelab SSH" (`terminal.skale.club`). To replace the token, create a new one, add it to
  that policy and run `bash /opt/openclaw/connect-homelab.sh` on the host.
- To cut the access, delete that policy, or the `openclaw-agent` line from `~/.ssh/authorized_keys` on the home lab.
  Hermes has its own policy, token and key.
- The 33 active Hermes skills are in `~/.openclaw/skills`. They are a copy, so later Hermes changes do not reach
  it. Skills that use Hermes MCP servers or `/opt/data` do not fully work here.

## Web panel

Open a tunnel with `ssh -L 18789:127.0.0.1:18789 root@<host>`, then visit `http://localhost:18789`. The
token is `OPENCLAW_GATEWAY_TOKEN` in `/opt/openclaw/openclaw.env`.

## Operation

```bash
curl -s http://127.0.0.1:18789/readyz                         # {"ready":true}
docker logs --tail 50 openclaw
docker exec openclaw node openclaw.mjs security audit
cd /opt/openclaw && docker compose stop                       # pause the trial, keep the data
cd /opt/openclaw && docker compose down -v --rmi all          # remove it completely, data included
```

To update, change the image tag here and on the host, then run
`DOCKER_CONFIG=/tmp/emptydocker docker compose pull` (the host's saved ghcr.io login is expired; that
directory only has to exist and be empty) and `docker compose up -d`.

## Watch out

- **Disk.** The image takes about 2.7 GB. After the install the host had 1.8 GB free (96% used). A
  second image during an update may not fit, so remove the old one first.
- **Memory.** The gateway idles near 650 MB, twice Hermes. Each `openclaw.mjs` command starts another
  process in the same container and adds a few hundred MB while it runs.
- **Slow commands.** A start takes about 40 seconds and a command 10 to 20 seconds on this CPU.
- The agent may run any command inside its own container (tool profile `full`).
