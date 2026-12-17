#!/usr/bin/env python3
"""Connect the Hermes `simulagol` MCP server with READ-ONLY game permissions.

Why this script exists: the MCP Python SDK that Hermes uses follows the MCP
"scope selection strategy" and asks for every scope the server advertises
(protected resource metadata `scopes_supported`), ignoring `oauth.scope` in
config.yaml. That would request the write scopes too. This script runs the
same OAuth 2.1 + PKCE flow with only the `sg:*:read` scopes listed in
config.yaml and stores the result in Hermes' own token storage
(HERMES_HOME/mcp-tokens/simulagol*.json). Hermes then refreshes the access
token by itself; refreshes keep the granted scopes.

Run inside the hermes container, interactively, as the hermes user:
  docker exec -it -u hermes -w /opt/data -e HOME=/opt/data hermes \
    /opt/hermes/.venv/bin/python /opt/data/scripts/simulagol-mcp-connect.py

Then open the printed link in a browser signed in to the SimulaGol account,
approve, and paste the address the browser ends on (http://127.0.0.1:53682/...,
the page itself fails to load, that is expected).

The game grant lasts 30 days. Run the script again to renew it.
"""
import asyncio
import base64
import hashlib
import json
import secrets
import sys
import urllib.parse

import httpx
import yaml

sys.path.insert(0, "/opt/hermes")
from tools.mcp_oauth import HermesTokenStorage  # noqa: E402
from mcp.shared.auth import OAuthClientInformationFull, OAuthMetadata, OAuthToken  # noqa: E402

SERVER = "simulagol"
CONFIG = "/opt/data/config.yaml"


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def main() -> None:
    cfg = yaml.safe_load(open(CONFIG))["mcp_servers"][SERVER]
    resource = cfg["url"].rstrip("/")
    api = resource.rsplit("/mcp", 1)[0]
    oauth = cfg.get("oauth") or {}
    scopes = oauth.get("scope", "").split()
    if not scopes or not all(s.startswith("sg:") and s.endswith(":read") for s in scopes):
        sys.exit("config.yaml mcp_servers.simulagol.oauth.scope must list only sg:*:read scopes")
    port = int(oauth.get("redirect_port") or 53682)
    redirect = f"http://127.0.0.1:{port}/callback"
    client_name = oauth.get("client_name") or "Hermes (read-only)"

    with httpx.Client(timeout=30) as http:
        meta = http.get(api + "/.well-known/oauth-authorization-server").raise_for_status().json()
        reg = http.post(meta["registration_endpoint"], json={
            "client_name": client_name,
            "redirect_uris": [redirect],
            "token_endpoint_auth_method": "none",
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "scope": " ".join(scopes),
        })
        if reg.status_code != 201:
            sys.exit(f"Client registration failed: {reg.status_code} {reg.text[:300]}")
        client = reg.json()

        verifier = secrets.token_urlsafe(48)
        challenge = b64url(hashlib.sha256(verifier.encode()).digest())
        state = secrets.token_urlsafe(24)
        url = meta["authorization_endpoint"] + "?" + urllib.parse.urlencode({
            "response_type": "code",
            "client_id": client["client_id"],
            "redirect_uri": redirect,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "resource": resource,
            "scope": " ".join(scopes),
            "state": state,
        })
        print("\nSimulaGol MCP, read-only. Permissions requested:")
        print("  " + ", ".join(s.split(":")[1] for s in scopes))
        print("\nOpen this link in a browser signed in to the SimulaGol account and approve:\n")
        print("  " + url + "\n")
        print("Then paste here the full address the browser ends on (http://127.0.0.1:...):")
        pasted = input("> ").strip()
        query = urllib.parse.urlparse(pasted).query if "://" in pasted else pasted.lstrip("?")
        params = urllib.parse.parse_qs(query)
        if params.get("error"):
            sys.exit("Authorization refused: " + params["error"][0])
        if params.get("state", [""])[0] != state:
            sys.exit("State does not match this login. Run the script again.")
        code = params.get("code", [""])[0]
        if not code:
            sys.exit("No code in the pasted address.")

        tok = http.post(meta["token_endpoint"], data={
            "grant_type": "authorization_code",
            "client_id": client["client_id"],
            "code": code,
            "redirect_uri": redirect,
            "code_verifier": verifier,
            "resource": resource,
        })
        if tok.status_code != 200:
            sys.exit(f"Token exchange failed: {tok.status_code} {tok.text[:300]}")
        tokens = tok.json()

        check = http.post(resource, json={"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                                          "params": {"name": "get_manager_context", "arguments": {}}},
                          headers={"authorization": "Bearer " + tokens["access_token"],
                                   "accept": "application/json, text/event-stream",
                                   "mcp-protocol-version": "2025-11-25"})
        data = json.loads(check.json()["result"]["content"][0]["text"])["data"]

    storage = HermesTokenStorage(SERVER)

    async def save() -> None:
        await storage.set_client_info(OAuthClientInformationFull(
            client_id=client["client_id"], client_name=client_name, redirect_uris=[redirect],
            token_endpoint_auth_method="none", grant_types=["authorization_code", "refresh_token"],
            response_types=["code"], scope=" ".join(scopes)))
        await storage.set_tokens(OAuthToken(**tokens))
        storage.save_oauth_metadata(OAuthMetadata(**meta))

    asyncio.run(save())
    granted = sorted(data.get("scopes") or [])
    writes = [s for s in granted if not s.endswith(":read")]
    manager = (data.get("manager") or {}).get("name")
    club = (data.get("club") or {}).get("name")
    print(f"\nConnected as {manager} ({club}). {len(granted)} permissions, write permissions: {len(writes)}.")
    if writes:
        print("WARNING: write permissions were granted: " + ", ".join(writes))
    print("Tokens saved for Hermes. Restart Hermes from the host: docker restart hermes")


if __name__ == "__main__":
    main()
