#!/usr/bin/env python3
"""InstaAddict gate: an always-on MCP front for the InstaAddict bridge.

Hermes gives up on an MCP server after a few failed connects and never comes
back on its own. This gate runs on the Hermes host, listens on the
hermes_default gateway and forwards every request to a reverse SSH tunnel:
since 2026-12-10 the homelab phone bridge (10.0.2.1:18766, container
instaaddict-phone); before that the owner's PC (10.0.2.1:18765, LDPlayer).
When the tunnel or the bridge is down it answers by itself: initialize, ping
and tools/list from the last tool list the bridge sent, and tools/call with a
clear "offline" error. Hermes therefore always sees the 7 tools, and they
start working again as soon as the bridge is back, with no /reload-mcp.

Stdlib only. Config by environment:
  GATE_BIND      listen address           (default 10.0.2.1:18764)
  GATE_UPSTREAM  tunnel address           (default 10.0.2.1:18766, homelab phone)
  GATE_TOKEN_FILE bearer token file       (default $CREDENTIALS_DIRECTORY/token)
  GATE_STATE_DIR where tools.json is kept (default $STATE_DIRECTORY or .)
"""

from __future__ import annotations

import hmac
import http.client
import json
import os
import socket
import sys
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BIND = os.environ.get("GATE_BIND", "10.0.2.1:18764")
UPSTREAM = os.environ.get("GATE_UPSTREAM", "10.0.2.1:18766")
TOKEN_FILE = Path(
    os.environ.get("GATE_TOKEN_FILE")
    or Path(os.environ.get("CREDENTIALS_DIRECTORY", ".")) / "token"
)
STATE_DIR = Path(os.environ.get("GATE_STATE_DIR") or os.environ.get("STATE_DIRECTORY") or ".")
TOOLS_CACHE = STATE_DIR / "tools.json"
TOOLS_SEED = Path(__file__).with_name("tools.seed.json")  # used until the PC has sent a list
CONNECT_TIMEOUT = 5
READ_TIMEOUT = 230  # tools/call: Hermes waits 200 s; the PC's slowest sync call is 180 s
QUICK_TIMEOUT = 20  # initialize/ping/tools/list; a stale tunnel must not hang keepalives
PROTOCOL_VERSIONS = {"2025-06-18", "2025-03-26", "2024-11-05"}
PASS_HEADERS = ("Content-Type", "Accept", "Authorization", "Mcp-Session-Id", "MCP-Protocol-Version")

OFFLINE_TEXT = (
    "O homelab do Vanildo (onde fica o celular do Instagram) está fora do ar: servidor desligado, "
    "sem internet ou container instaaddict-phone parado. Nada foi feito no Instagram. Avise o Vanildo "
    "e não tente de novo agora; as ferramentas voltam sozinhas quando o homelab responder."
)
LOST_TEXT = (
    "A ligação com o homelab caiu no meio desta chamada; não dá para saber se ela rodou. "
    "Não repita: quando o homelab responder, use instaaddict_job (sem job_id) para ver o que aconteceu."
)


def log(event: str, **fields) -> None:
    print(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%S"), "event": event, **fields}), flush=True)


def load_tools() -> list:
    for path in (TOOLS_CACHE, TOOLS_SEED):
        try:
            tools = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(tools, list) and tools:
                return tools
        except Exception:
            continue
    return []


def save_tools(tools: list) -> None:
    try:
        tmp = TOOLS_CACHE.with_suffix(".tmp")
        tmp.write_text(json.dumps(tools, ensure_ascii=False), encoding="utf-8")
        tmp.replace(TOOLS_CACHE)
    except Exception as exc:  # cache is best effort
        log("cache_write_failed", error=str(exc))


class Offline(Exception):
    """The PC could not be reached; nothing was sent to it."""


class Lost(Exception):
    """The request may have reached the PC but no answer came back."""


def forward(body: bytes, headers: dict, read_timeout: float) -> tuple[int, dict, bytes]:
    host, port = UPSTREAM.rsplit(":", 1)
    conn = http.client.HTTPConnection(host, int(port), timeout=CONNECT_TIMEOUT)
    try:
        conn.connect()
    except OSError as exc:
        conn.close()
        raise Offline(str(exc)) from exc
    try:
        conn.sock.settimeout(read_timeout)
        conn.request("POST", "/mcp", body=body, headers=headers)
        resp = conn.getresponse()
        data = resp.read()
        return resp.status, dict(resp.getheaders()), data
    except (http.client.RemoteDisconnected, ConnectionResetError, BrokenPipeError) as exc:
        # sshd accepts the connection even when the PC end refuses it; then it
        # closes without a byte. Treat an empty close as offline.
        raise Lost(str(exc)) from exc
    except (OSError, http.client.HTTPException) as exc:
        raise Lost(str(exc)) from exc
    finally:
        conn.close()


def local_reply(msg: dict, reason: str) -> dict | None:
    """Answer one JSON-RPC message without the PC."""
    method, rid = msg.get("method"), msg.get("id")
    if rid is None:
        return None
    if method == "initialize":
        asked = (msg.get("params") or {}).get("protocolVersion")
        result = {
            "protocolVersion": asked if asked in PROTOCOL_VERSIONS else "2025-06-18",
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": "instaaddict-homelab", "version": "1.1.0"},
            "instructions": "Grows @simula.gol on Instagram from an Android phone on the owner's homelab. Real follows and unfollows need the owner's approval in the chat first.",
        }
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": load_tools()}
    elif method == "tools/call":
        text = LOST_TEXT if reason == "lost" else OFFLINE_TEXT
        result = {"content": [{"type": "text", "text": text}], "isError": True}
    else:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"Method not found: {method}"}}
    return {"jsonrpc": "2.0", "id": rid, "result": result}


def remember_tools(payload, data: bytes) -> None:
    """Keep the PC's latest tool list for the offline answers."""
    msgs = payload if isinstance(payload, list) else [payload]
    if not any(isinstance(m, dict) and m.get("method") == "tools/list" for m in msgs):
        return
    try:
        replies = json.loads(data)
    except Exception:
        return
    for reply in replies if isinstance(replies, list) else [replies]:
        tools = ((reply or {}).get("result") or {}).get("tools")
        if isinstance(tools, list) and tools:
            save_tools(tools)


class Handler(BaseHTTPRequestHandler):
    token = ""
    server_version = "instaaddict-gate/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def _send(self, code: int, body: bytes | None, ctype: str | None = None, extra: dict | None = None):
        data = body or b""
        self.send_response(code)
        if ctype and data:
            self.send_header("Content-Type", ctype)
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _json(self, code: int, obj, extra: dict | None = None):
        body = None if obj is None else json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send(code, body, "application/json; charset=utf-8", extra)

    def _authorized(self) -> bool:
        got = self.headers.get("Authorization", "")
        return bool(self.token) and hmac.compare_digest(got.encode(), f"Bearer {self.token}".encode())

    def do_GET(self):
        if self.path == "/health":
            try:
                status, _, data = forward_health()
                pc = status == 200
            except Exception:
                pc = False
            return self._json(200, {"gate": True, "pc": pc, "tools_cached": len(load_tools())})
        self._json(405, {"error": "Use POST /mcp"}, {"Allow": "POST"})

    def do_DELETE(self):
        self._json(405, {"error": "No sessions"})

    def do_POST(self):
        if self.path.split("?")[0] != "/mcp":
            return self._json(404, {"error": "not found"})
        if not self._authorized():
            log("unauthorized", ip=self.client_address[0])
            return self._json(401, {"error": "unauthorized"})
        length = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(length)
        try:
            payload = json.loads(body or b"null")
        except Exception:
            return self._json(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}})
        headers = {k: v for k in PASS_HEADERS if (v := self.headers.get(k))}
        msgs = payload if isinstance(payload, list) else [payload or {}]
        has_call = any(isinstance(m, dict) and m.get("method") == "tools/call" for m in msgs)
        try:
            status, resp_headers, data = forward(body, headers, READ_TIMEOUT if has_call else QUICK_TIMEOUT)
        except (Offline, Lost) as exc:
            reason = "lost" if isinstance(exc, Lost) else "offline"
            calls = [m.get("params", {}).get("name") for m in msgs if isinstance(m, dict) and m.get("method") == "tools/call"]
            if calls:
                log(reason, tools=calls, error=str(exc)[:200])
            replies = [r for r in (local_reply(m, reason) for m in msgs if isinstance(m, dict)) if r]
            sid = {"Mcp-Session-Id": self.headers.get("Mcp-Session-Id") or uuid.uuid4().hex}
            if not replies:
                return self._json(202, None, sid)
            return self._json(200, replies if isinstance(payload, list) else replies[0], sid)
        if status == 200:
            remember_tools(payload, data)
        extra = {}
        if resp_headers.get("Mcp-Session-Id"):
            extra["Mcp-Session-Id"] = resp_headers["Mcp-Session-Id"]
        self._send(status, data, resp_headers.get("Content-Type"), extra)


def forward_health() -> tuple[int, dict, bytes]:
    host, port = UPSTREAM.rsplit(":", 1)
    conn = http.client.HTTPConnection(host, int(port), timeout=CONNECT_TIMEOUT)
    try:
        conn.request("GET", "/health")
        resp = conn.getresponse()
        return resp.status, dict(resp.getheaders()), resp.read()
    finally:
        conn.close()


def main() -> int:
    try:
        Handler.token = TOKEN_FILE.read_text(encoding="utf-8").strip()
    except OSError as exc:
        print(f"cannot read token file {TOKEN_FILE}: {exc}", file=sys.stderr)
        return 1
    if not Handler.token:
        print("empty token", file=sys.stderr)
        return 1
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    host, port = BIND.rsplit(":", 1)
    ThreadingHTTPServer.daemon_threads = True
    server = ThreadingHTTPServer((host, int(port)), Handler)
    log("gate_start", bind=BIND, upstream=UPSTREAM, tools_cached=len(load_tools()))
    try:
        server.serve_forever()
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    socket.setdefaulttimeout(None)
    sys.exit(main())
