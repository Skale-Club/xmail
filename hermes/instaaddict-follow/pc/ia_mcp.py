"""InstaAddict MCP bridge for the Hermes agent on the mail server.

Runs on the owner's PC (where LDPlayer and InstaAddict live) and exposes a few
fixed tools over MCP Streamable HTTP, JSON responses only, on 127.0.0.1. A
reverse SSH tunnel (also started here) publishes the port on the server's Docker
bridge only, so the Hermes container can call it and nothing else can.

The tools wrap scripts/ia.py of the instaaddict-follow skill. There is no shell
or free-form command: only these actions, with the same caps as the skill
(30 follows per session, 60 per day, one job at a time).

Run with InstaAddict's runtime:  Z:\\Apps\\InstaAddict\\runtime\\python.exe ia_mcp.py
"""

from __future__ import annotations

import datetime as dt
import hmac
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOME = Path(os.environ.get("INSTAADDICT_HOME", r"Z:\Apps\InstaAddict"))
PYTHON = Path(os.environ.get("IA_PYTHON", HOME / "runtime" / "python.exe"))
# "pc": LDPlayer on the owner's PC (default). "phone": a real Android phone
# plugged into the homelab, run in Docker (hermes-skill/homelab), screen dark.
MODE = os.environ.get("IA_MODE", "pc")
SERVER_NAME = os.environ.get("IA_SERVER_NAME", "instaaddict-pc")
IA = HOME / "hermes-skill" / "instaaddict-follow" / "scripts" / "ia.py"
ACCOUNT = os.environ.get("IA_ACCOUNT", "simula.gol")
STATE_DIR = Path(os.environ.get("IA_MCP_STATE", Path.home() / ".instaaddict-mcp"))
PORT = int(os.environ.get("IA_MCP_PORT", "8765"))

# Reverse tunnel to the Hermes host. The server only lets this key listen on
# REMOTE_BIND (the Docker bridge gateway of the hermes container).
TUNNEL_HOST = os.environ.get("IA_TUNNEL_HOST", "iatunnel@49.13.197.250")
REMOTE_BIND = os.environ.get("IA_TUNNEL_BIND", "10.0.2.1:18765")
TUNNEL_KEY = Path(os.environ.get("IA_TUNNEL_KEY", Path.home() / ".ssh" / "instaaddict_tunnel_ed25519"))
KNOWN_HOSTS = os.environ.get("IA_KNOWN_HOSTS", "")
SSH_CANDIDATES = [r"C:\Program Files\Git\usr\bin\ssh.exe", r"C:\Windows\System32\OpenSSH\ssh.exe"]

if MODE == "phone":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import screen as phone_screen  # noqa: E402
else:
    phone_screen = None

MAX_SESSION_FOLLOWS = 30
MAX_DAILY_FOLLOWS = 60
USER_RE = re.compile(r"^[A-Za-z0-9._]{1,30}$")
PROTOCOL_VERSIONS = {"2025-06-18", "2025-03-26", "2024-11-05"}

LOG_LOCK = threading.Lock()
JOB_LOCK = threading.Lock()
JOBS: dict[str, dict] = {}
CURRENT_JOB: dict | None = None
PHONE = None  # phone_screen.Phone in phone mode, set in main()


def log(event: str, **fields) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    row = {"at": dt.datetime.now().isoformat(timespec="seconds"), "event": event, **fields}
    with LOG_LOCK, open(STATE_DIR / "audit.jsonl", "a", encoding="utf-8") as fh:
        fh.write(json.dumps(row, ensure_ascii=False) + "\n")


def load_token() -> str:
    path = STATE_DIR / "token"
    if not path.exists():
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        path.write_text(secrets.token_hex(32), encoding="ascii")
    return path.read_text(encoding="ascii").strip()


# --------------------------------------------------------------------- jobs


def ia_env() -> dict:
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    env.pop("PYTHONPATH", None)
    return env


def run_sync(args: list[str], timeout: int, screen: bool = False) -> tuple[int, str]:
    if screen and PHONE:
        with PHONE.session():
            return _run_sync(args, timeout)
    return _run_sync(args, timeout)


def _run_sync(args: list[str], timeout: int) -> tuple[int, str]:
    proc = subprocess.run(
        [str(PYTHON), str(IA), *args],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
        timeout=timeout, env=ia_env(), cwd=str(IA.parent),
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    out = (proc.stdout + proc.stderr).splitlines()
    return proc.returncode, "\n".join(line for line in out if "pkg_resources" not in line and "UserWarning" not in line)


def start_job(kind: str, args: list[str], meta: dict) -> dict:
    global CURRENT_JOB
    with JOB_LOCK:
        if CURRENT_JOB and CURRENT_JOB["status"] in ("running", "paused"):
            return {"error": "busy", "message": "Another InstaAddict job is running; wait for it.", "job": summary(CURRENT_JOB)}
        job = {
            "id": uuid.uuid4().hex[:12], "kind": kind, "args": args, "meta": meta,
            "status": "running", "started": time.time(), "ended": None,
            "exit_code": None, "lines": [],
        }
        JOBS[job["id"]] = job
        CURRENT_JOB = job
    threading.Thread(target=_run_job, args=(job,), daemon=True).start()
    log("job_start", job=job["id"], kind=kind, args=args, **meta)
    return {"job_id": job["id"], "status": "running", "hint": "Poll instaaddict_job every 30-60 s until status is done."}


def _run_job(job: dict) -> None:
    try:
        if PHONE:
            with PHONE.session():
                _run_proc(job)
        else:
            _run_proc(job)
    except Exception as exc:  # report, never crash the server
        job["lines"].append(f"bridge error: {exc}")
        job["exit_code"] = -1
    job["status"] = "done"
    job["ended"] = time.time()
    log("job_end", job=job["id"], kind=job["kind"], exit_code=job["exit_code"], tail=job["lines"][-12:])


def _run_proc(job: dict) -> None:
    proc = subprocess.Popen(
        [str(PYTHON), str(IA), *job["args"]],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding="utf-8", errors="replace",
        env=ia_env(), cwd=str(IA.parent),
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        start_new_session=os.name == "posix",  # own process group, so the phone watcher can pause it
    )
    stop = threading.Event()
    if PHONE:
        threading.Thread(target=PHONE.watch, args=(proc, job, stop), daemon=True).start()
    try:
        for line in proc.stdout:
            line = line.rstrip()
            if line and "pkg_resources" not in line and "UserWarning" not in line:
                job["lines"].append(line)
        job["exit_code"] = proc.wait()
    finally:
        stop.set()


def summary(job: dict, tail: int = 40) -> dict:
    end = job["ended"] or time.time()
    return {
        "job_id": job["id"], "kind": job["kind"], "status": job["status"],
        "exit_code": job["exit_code"], "elapsed_s": int(end - job["started"]),
        "output_tail": job["lines"][-tail:],
    }


def busy() -> dict | None:
    if CURRENT_JOB and CURRENT_JOB["status"] in ("running", "paused"):
        return {"error": "busy", "message": "A job is running (paused while the owner uses the phone)" if CURRENT_JOB["status"] == "paused" else "A job is running; only instaaddict_job and instaaddict_report work now.", "job": summary(CURRENT_JOB, 10)}
    return None


def follows_today() -> int:
    path = HOME / "accounts" / ACCOUNT / "interacted_users.json"
    if not path.exists():
        return 0
    history = json.loads(path.read_text(encoding="utf-8"))
    today = dt.date.today().isoformat()
    return sum(1 for v in history.values() if v.get("followed") and str(v.get("last_interaction", "")).startswith(today))


# -------------------------------------------------------------------- tools


def _users(value, limit: int) -> list[str]:
    users = [str(u).strip().lstrip("@") for u in (value or [])]
    if not users or len(users) > limit or not all(USER_RE.match(u) for u in users):
        raise ValueError(f"Give 1 to {limit} Instagram usernames (letters, digits, dot, underscore).")
    return users


def _approval(args: dict) -> str:
    text = str(args.get("owner_approval", "")).strip()
    if len(text) < 2:
        raise ValueError("owner_approval is required: quote the owner's own words approving this action.")
    return text[:300]


def tool_status(args):
    if (b := busy()):
        return b
    code, out = run_sync(["device"], timeout=180, screen=True)
    return {"ready": code == 0, "output": out[-2000:], "follows_today": follows_today(), "daily_cap": MAX_DAILY_FOLLOWS}


def tool_report(args):
    code, out = run_sync(["report"], timeout=60)
    return {"exit_code": code, "report": out[-6000:], "follows_today": follows_today(), "daily_cap": MAX_DAILY_FOLLOWS}


def tool_dry_run(args):
    if (b := busy()):
        return b
    sources = _users(args.get("sources"), 5)
    profiles = int(args.get("profiles", 15))
    if not 1 <= profiles <= 30:
        raise ValueError("profiles must be 1 to 30.")
    return start_job("dry_run", ["dry-run", "--source", *sources, "--profiles", str(profiles)], {"sources": sources})


def tool_follow(args):
    if (b := busy()):
        return b
    sources = _users(args.get("sources"), 5)
    count = int(args.get("count", 10))
    if not 1 <= count <= MAX_SESSION_FOLLOWS:
        raise ValueError(f"count must be 1 to {MAX_SESSION_FOLLOWS}.")
    approval = _approval(args)
    done = follows_today()
    if done + count > MAX_DAILY_FOLLOWS:
        return {"error": "daily_cap", "message": f"{done} follows already today; the cap is {MAX_DAILY_FOLLOWS}. Try tomorrow."}
    return start_job("follow", ["follow", "--source", *sources, "--count", str(count)], {"sources": sources, "approval": approval})


def tool_check(args):
    if (b := busy()):
        return b
    users = _users(args.get("users"), 20)
    return start_job("check", ["check", *users], {"users": users})


def tool_unfollow(args):
    if (b := busy()):
        return b
    users = _users(args.get("users"), 20)
    approval = _approval(args)
    return start_job("unfollow", ["unfollow", *users], {"users": users, "approval": approval})


def tool_job(args):
    job_id = str(args.get("job_id", "")) or (CURRENT_JOB or {}).get("id", "")
    job = JOBS.get(job_id)
    if not job:
        return {"error": "not_found", "message": "Unknown job_id (jobs are forgotten when the bridge restarts)."}
    return summary(job, tail=int(args.get("tail", 40)))


def tool_connect_phone(args):
    if (b := busy()):
        return b
    return phone_screen.connect_phone(
        str(args.get("address", "")).strip(),
        str(args.get("pairing_address", "")).strip(),
        str(args.get("pairing_code", "")).strip(),
        log,
    )


USERS = {"type": "array", "items": {"type": "string"}, "description": "Instagram usernames without @"}
APPROVAL = {"type": "string", "description": "The owner's own words approving this exact action, quoted from the chat."}
STATUS_DESC = {
    "pc": "Check the Android emulator on the owner's PC: starts LDPlayer if needed, checks Instagram, declines permission prompts. Also returns follows done today. No follows.",
    "phone": "Check the Android phone plugged into the owner's homelab: wakes it with the panel dark, checks Instagram, declines permission prompts. If it is not ready the output says what the owner must do on the phone. Also returns follows done today. No follows.",
}
TOOLS = {
    "instaaddict_status": (tool_status, STATUS_DESC.get(MODE, STATUS_DESC["pc"]), {}, []),
    "instaaddict_report": (tool_report, "List every account the bot followed for @simula.gol, with date, source and current status (followed/unfollowed). Read only.", {}, []),
    "instaaddict_dry_run": (tool_dry_run, "Start a dry run: visit followers of the source accounts and show who the Brazil filter would follow or skip. Follows nobody. Returns a job_id.", {"sources": {**USERS, "description": "Source accounts whose followers are visited"}, "profiles": {"type": "integer", "minimum": 1, "maximum": 30}}, ["sources"]),
    "instaaddict_follow": (tool_follow, "Start a REAL follow session for @simula.gol: follows Brazilian followers of the source accounts. Only after the owner approved the source and the number in the chat. Max 30 per session, 60 per day. Returns a job_id.", {"sources": USERS, "count": {"type": "integer", "minimum": 1, "maximum": MAX_SESSION_FOLLOWS}, "owner_approval": APPROVAL}, ["sources", "count", "owner_approval"]),
    "instaaddict_check": (tool_check, "Start a check of profiles: opens each one, reads the bio and says FOLLOW or SKIP with the reason (Brazil filter). Changes nothing. Returns a job_id.", {"users": USERS}, ["users"]),
    "instaaddict_unfollow": (tool_unfollow, "Start unfollowing accounts for @simula.gol (they are never followed again). Only after the owner approved these exact accounts. Returns a job_id.", {"users": USERS, "owner_approval": APPROVAL}, ["users", "owner_approval"]),
    "instaaddict_job": (tool_job, "Status and recent output of a job started by dry_run/follow/check/unfollow. Omit job_id for the latest job. A follow session of 10 takes about 4 minutes. Status paused means the owner is using the phone; it resumes by itself.", {"job_id": {"type": "string"}, "tail": {"type": "integer", "minimum": 5, "maximum": 200}}, []),
}


if MODE == "phone":
    TOOLS["instaaddict_connect_phone"] = (
        tool_connect_phone,
        "Reconnect the homelab phone over Wi-Fi when instaaddict_status says 'No phone on adb' (phone rebooted or Wi-Fi changed). "
        "Ask Vanildo to open Settings > Developer options > Wireless debugging on the phone, turn it on and send the 'IP address & Port' shown there; "
        "pass it as address. Only if the reply says the phone is not paired (or a new phone): he taps 'Pair device with pairing code' and sends that "
        "window's IP:port and 6-digit code (pairing_address, pairing_code), keeping the window open. Changes nothing on Instagram.",
        {"address": {"type": "string", "description": "IP:port from the Wireless debugging screen, e.g. 192.168.0.114:33495"},
         "pairing_address": {"type": "string", "description": "IP:port from the 'Pair device with pairing code' window (new pairing only)"},
         "pairing_code": {"type": "string", "description": "6-digit code from that window (new pairing only)"}},
        ["address"],
    )


def tools_list() -> list[dict]:
    return [
        {"name": name, "description": desc, "inputSchema": {"type": "object", "properties": props, "required": req, "additionalProperties": False}}
        for name, (_, desc, props, req) in TOOLS.items()
    ]


def call_tool(name: str, args: dict) -> dict:
    if name not in TOOLS:
        return {"content": [{"type": "text", "text": f"Unknown tool {name}"}], "isError": True}
    log("call", tool=name, args=args)
    try:
        result = TOOLS[name][0](args or {})
        is_error = "error" in result
    except ValueError as exc:
        result, is_error = {"error": "bad_input", "message": str(exc)}, True
    except subprocess.TimeoutExpired:
        result, is_error = {"error": "timeout", "message": "The Android device did not answer in time."}, True
    except Exception as exc:
        result, is_error = {"error": "bridge_error", "message": str(exc)}, True
    return {"content": [{"type": "text", "text": json.dumps(result, ensure_ascii=False, indent=1)}], "isError": is_error}


# --------------------------------------------------------------------- http


def handle_rpc(msg: dict) -> dict | None:
    method, rid = msg.get("method"), msg.get("id")
    if rid is None:  # notification
        return None
    if method == "initialize":
        asked = (msg.get("params") or {}).get("protocolVersion")
        result = {
            "protocolVersion": asked if asked in PROTOCOL_VERSIONS else "2025-06-18",
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": SERVER_NAME, "version": "1.1.0"},
            "instructions": ("Grows @simula.gol on Instagram from an Android phone on the owner's homelab." if MODE == "phone" else "Grows @simula.gol on Instagram from the owner's PC.") + " Real follows and unfollows need the owner's approval in the chat first.",
        }
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": tools_list()}
    elif method == "tools/call":
        params = msg.get("params") or {}
        result = call_tool(params.get("name", ""), params.get("arguments") or {})
    else:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"Method not found: {method}"}}
    return {"jsonrpc": "2.0", "id": rid, "result": result}


class Handler(BaseHTTPRequestHandler):
    token = ""
    server_version = "instaaddict-mcp/1.0"

    def log_message(self, *args):
        pass

    def _send(self, code: int, body: dict | list | None = None, extra: dict | None = None):
        data = b"" if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        if body is not None:
            self.send_header("Content-Type", "application/json; charset=utf-8")
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _authorized(self) -> bool:
        got = self.headers.get("Authorization", "")
        return hmac.compare_digest(got.encode(), f"Bearer {self.token}".encode())

    def do_GET(self):
        if self.path == "/health":
            body = {"ok": True, "busy": bool(busy()), "mode": MODE}
            if phone_screen:
                body.update(phone_screen.device_state())
            return self._send(200, body)
        self._send(405, {"error": "Use POST /mcp"}, {"Allow": "POST"})

    def do_DELETE(self):
        self._send(405, {"error": "No sessions"})

    def do_POST(self):
        if self.path.split("?")[0] != "/mcp":
            return self._send(404, {"error": "not found"})
        if not self._authorized():
            log("unauthorized", ip=self.client_address[0])
            return self._send(401, {"error": "unauthorized"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length) or b"null")
        except Exception:
            return self._send(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}})
        sid = {"Mcp-Session-Id": self.headers.get("Mcp-Session-Id") or uuid.uuid4().hex}
        if isinstance(payload, list):
            replies = [r for r in (handle_rpc(m) for m in payload) if r]
            return self._send(200, replies, sid) if replies else self._send(202, None, sid)
        reply = handle_rpc(payload or {})
        return self._send(200, reply, sid) if reply else self._send(202, None, sid)


# ------------------------------------------------------------------- tunnel


def tunnel_loop(stop: threading.Event) -> None:
    ssh = next((p for p in SSH_CANDIDATES if Path(p).exists()), shutil.which("ssh"))
    if not ssh or not TUNNEL_KEY.exists():
        log("tunnel_disabled", ssh=ssh, key=str(TUNNEL_KEY), exists=TUNNEL_KEY.exists())
        return
    cmd = [
        ssh, "-N", "-T", "-i", str(TUNNEL_KEY),
        "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes",
        "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=3",
        "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=20",
        *(["-o", f"UserKnownHostsFile={KNOWN_HOSTS}"] if KNOWN_HOSTS else []),
        "-R", f"{REMOTE_BIND}:127.0.0.1:{PORT}", TUNNEL_HOST,
    ]
    delay = 5
    while not stop.is_set():
        started = time.time()
        log("tunnel_up", bind=REMOTE_BIND)
        proc = subprocess.run(cmd, capture_output=True, text=True, errors="replace",
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        log("tunnel_down", code=proc.returncode, err=proc.stderr[-400:])
        delay = 5 if time.time() - started > 120 else min(delay * 2, 300)
        stop.wait(delay)


def main() -> None:
    if sys.platform == "win32":
        sys.stdout.reconfigure(encoding="utf-8")
    while not IA.exists():  # the NAS drive may mount after logon
        time.sleep(15)
    Handler.token = load_token()
    global PHONE
    if phone_screen:
        PHONE = phone_screen.Phone(log)
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    stop = threading.Event()
    if "--no-tunnel" not in sys.argv:
        threading.Thread(target=tunnel_loop, args=(stop,), daemon=True).start()
    if phone_screen:  # phone over Wi-Fi: find it again after reboots or port changes
        threading.Thread(target=phone_screen.keep_connected, args=(log, stop), daemon=True).start()
    log("server_start", port=PORT, pid=os.getpid())
    try:
        server.serve_forever()
    finally:
        stop.set()


if __name__ == "__main__":
    main()
