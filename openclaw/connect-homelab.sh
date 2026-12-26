#!/usr/bin/env bash
# Gives OpenClaw its own Cloudflare Access service token for the home lab SSH tunnel.
# Both values are typed at hidden prompts and never printed. The SSH key was created separately.
set -euo pipefail

read -rsp "Client ID of the OpenClaw service token (hidden): " id; echo
read -rsp "Client Secret (hidden): " secret; echo
# Drop stray keys such as Esc, and spaces around the pasted value.
id=$(printf %s "$id" | tr -cd '[:graph:] ' | xargs)
secret=$(printf %s "$secret" | tr -cd '[:graph:] ' | xargs)
id=${id#CF-Access-Client-Id: }
secret=${secret#CF-Access-Client-Secret: }
[[ $id == *.access && ${#secret} -ge 32 ]] || { echo "That does not look like a service token. Nothing was changed."; exit 1; }

printf '%s\n%s\n' "$id" "$secret" | docker exec -i openclaw sh -c '
  umask 077; d=~/.openclaw/homelab-ssh/secrets
  read -r id; read -r secret
  printf %s "$id" > "$d/cf_client_id"; printf %s "$secret" > "$d/cf_client_secret"'
docker exec openclaw ssh -F /home/node/.openclaw/homelab-ssh/ssh_config -o BatchMode=yes -o ConnectTimeout=20 homelab 'echo "Connected to $(hostname) as $(whoami)"'
