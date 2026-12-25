# OpenClaw on the Xmail host

[OpenClaw](https://openclaw.ai) runs next to [Hermes](../hermes/README.md) on the shared Hetzner host
so the owner can compare both agents. Installed on 2026-12-25. It is not part of Xmail.

| | |
|---|---|
| Directory | `/opt/openclaw` (`docker-compose.yml`, `connect-telegram.sh`, `openclaw.env` with mode 600) |
| Container | `openclaw`, image `ghcr.io/openclaw/openclaw:2026.12.20` (pinned, no auto-update) |
| Data | Docker volumes `openclaw_openclaw-data` and `openclaw_openclaw-auth` |
| Port | `127.0.0.1:18789` only. The gateway token gives full control, so never publish it |
| Limits | 1 GB RAM, 1.5 GB with swap, 0.75 CPU, low CPU priority, first to be killed when memory runs out |

It shares no network, volume, credential or bot with Hermes or Xmail. It has no MCP server and no
access to the email system.

## Finish the setup (owner)

Run these on the host (`ssh root@<host>`).

1. Sign in to the model. This prints a URL and a code for the ChatGPT account:

   ```bash
   docker exec -it openclaw node openclaw.mjs models auth login --provider openai --device-code --set-default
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
