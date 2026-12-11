"""InstaAddict helper for the LDPlayer emulator.

Run it with InstaAddict's own Python, for example:
    Z:\\Apps\\InstaAddict\\runtime\\python.exe ia.py device
    Z:\\Apps\\InstaAddict\\runtime\\python.exe ia.py dry-run --source dynastyclubmanager --profiles 15
    Z:\\Apps\\InstaAddict\\runtime\\python.exe ia.py follow --source dynastyclubmanager --count 10
    Z:\\Apps\\InstaAddict\\runtime\\python.exe ia.py check user1 user2
    Z:\\Apps\\InstaAddict\\runtime\\python.exe ia.py unfollow user1 user2
    Z:\\Apps\\InstaAddict\\runtime\\python.exe ia.py report

Paths can be changed with the environment variables INSTAADDICT_HOME,
LDCONSOLE, ADB_DIR, IA_DEVICE, IA_ACCOUNT, IA_PYTHON and IA_PACKAGES.
IA_DEVICE=auto uses the one Android on adb (a real phone on the homelab);
the default is LDPlayer's emulator-5554 on the owner's PC.
"""

import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

HOME = Path(os.environ.get("INSTAADDICT_HOME", r"Z:\Apps\InstaAddict"))
LDCONSOLE = Path(os.environ.get("LDCONSOLE", r"C:\LDPlayer\LDPlayer14\ldconsole.exe"))
ADB_DIR = os.environ.get(
    "ADB_DIR",
    str(
        Path.home()
        / r"AppData\Local\Microsoft\WinGet\Packages\Genymobile.scrcpy_Microsoft.Winget.Source_8wekyb3d8bbwe\scrcpy-win64-v5.0.1"
    ),
)
DEVICE = os.environ.get("IA_DEVICE", "emulator-5554")
ACCOUNT = os.environ.get("IA_ACCOUNT", "simula.gol")
PYTHON = Path(os.environ.get("IA_PYTHON", HOME / "runtime" / "python.exe"))
PACKAGES = Path(os.environ.get("IA_PACKAGES", HOME / "packages"))
IG = "com.instagram.android"
FOLLOW_BUTTON = f"{IG}:id/profile_header_follow_button"
MAX_FOLLOWS = 30

os.environ["PATH"] = ADB_DIR + os.pathsep + os.environ.get("PATH", "")
sys.path.insert(0, str(PACKAGES))
ADB = os.environ.get("ADB") or shutil.which("adb") or "adb"


def adb_rows():
    out = subprocess.run([ADB, "devices"], capture_output=True, text=True).stdout
    return [line.split()[:2] for line in out.splitlines()[1:] if len(line.split()) >= 2]


if DEVICE == "auto":
    _ready = [serial for serial, state in adb_rows() if state == "device"]
    DEVICE = _ready[0] if len(_ready) == 1 else ""


def account_dir(account):
    folder = HOME / "accounts" / account
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def adb(*args, check=False):
    return subprocess.run(
        [ADB, "-s", DEVICE, *args], capture_output=True, text=True, check=check
    )


def device_ready():
    out = subprocess.run([ADB, "devices"], capture_output=True, text=True).stdout
    if not re.search(rf"^{re.escape(DEVICE)}\s+device$", out, re.M):
        return False
    return adb("shell", "getprop", "sys.boot_completed").stdout.strip() == "1"


def u2_device():
    import uiautomator2 as u2

    return u2.connect(DEVICE)


def dismiss_dialogs(d):
    """Decline Android permission prompts that block the bot (notifications)."""
    for _ in range(3):
        button = d(textMatches="(?i)DON.T ALLOW")
        if not button.exists:
            return
        button.click()
        d.sleep(1.5)


def open_profile(d, user):
    d.shell(
        f"am start -a android.intent.action.VIEW -d https://www.instagram.com/{user}/ {IG}"
    )
    d.sleep(7)
    dismiss_dialogs(d)


def phone_problem():
    """Plain-language reason the plugged-in phone cannot be used, or None."""
    rows = adb_rows()
    ready = [s for s, st in rows if st == "device"]
    if len(ready) > 1:
        return f"More than one Android on adb ({', '.join(ready)}); leave only the phone plugged in."
    if ready:
        return None
    if any(st == "unauthorized" for _, st in rows):
        return "The phone is plugged in but USB debugging is not allowed yet: unlock it and tap Allow (tick Always allow)."
    if rows:
        return f"The phone shows up as {rows[0][1]}; unplug and plug it again."
    return "No phone on adb: plug the phone into the homelab with USB debugging on."


def cmd_device(args):
    if os.environ.get("IA_DEVICE") == "auto":
        problem = phone_problem()
        if problem:
            sys.exit(problem)
    if not device_ready():
        if not LDCONSOLE.exists():
            sys.exit(f"LDPlayer not found at {LDCONSOLE}")
        print("Starting LDPlayer...")
        subprocess.Popen([str(LDCONSOLE), "launch", "--index", "0"])
        for _ in range(90):
            time.sleep(2)
            if device_ready():
                break
        else:
            sys.exit("LDPlayer did not appear on adb within 3 minutes.")
    devices = subprocess.run([ADB, "devices"], capture_output=True, text=True).stdout
    ready = [l.split()[0] for l in devices.splitlines()[1:] if l.endswith("\tdevice")]
    if len(ready) != 1:
        sys.exit(f"InstaAddict needs exactly one Android on adb, found: {ready}")
    if not adb("shell", "pm", "path", IG).stdout.startswith("package:"):
        sys.exit("Instagram is not installed on the emulator.")
    d = u2_device()
    dismiss_dialogs(d)
    print(f"Ready: {DEVICE}, Android {adb('shell', 'getprop', 'ro.build.version.release').stdout.strip()}, "
          f"Instagram installed, screen {d.window_size()}")


def write_config(account, name, settings):
    path = account_dir(account) / name
    path.write_text(
        "".join(f"{k}: {json.dumps(v)}\n" for k, v in settings.items()),
        encoding="utf-8",
    )
    return path


def base_settings(account, sources):
    return {
        "username": account,
        "device": DEVICE,
        "blogger-followers": sources,
        "likes-count": "0",
        "likes-percentage": "0",
        "stories-count": "0",
        "stories-percentage": "0",
        "comment-percentage": "0",
        "pm-percentage": "0",
        "total-sessions": "1",
        "allow-untested-ig-version": True,
    }


def run_bot(account, config):
    logs = account_dir(account) / "logs"
    logs.mkdir(exist_ok=True)
    log = logs / f"hermes-{datetime.datetime.now():%Y%m%d-%H%M%S}.log"
    env = dict(os.environ)
    env.update(
        PYTHONPATH=str(PACKAGES),
        PYTHONNOUSERSITE="1",
        PYTHONDONTWRITEBYTECODE="1",
        PYTHONIOENCODING="utf-8",
    )
    interesting = re.compile(
        r"Followed @|already follow|, skip|Skip\.|ERROR|CRITICAL|Traceback|limit, finish|FINISH|block",
        re.I,
    )
    followed, skipped = [], []
    with open(log, "w", encoding="utf-8") as out:
        proc = subprocess.Popen(
            [str(PYTHON), "-m", "InstaAddict", "run", "--config", str(config)],
            cwd=HOME,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        for line in proc.stdout:
            out.write(line)
            if interesting.search(line):
                print(line.rstrip(), flush=True)
            m = re.search(r"Followed @(\S+)", line)
            if m:
                followed.append(m.group(1))
            m = re.search(r"@(\S+?)(?:'s)? .*(?:, skip|Skip\.)", line)
            if m and "already interacted" not in line:
                skipped.append(m.group(1))
        code = proc.wait()
    print(f"\nExit code {code}. Log: {log}")
    print(f"Followed ({len(followed)}): {', '.join(followed) or '-'}")
    print(f"Skipped by filters ({len(skipped)}): {', '.join(skipped) or '-'}")
    return code


def cmd_dry_run(args):
    settings = base_settings(args.account, args.source)
    settings.update(
        {
            "follow-percentage": "0",
            "interactions-count": str(args.profiles),
            "total-interactions-limit": str(args.profiles),
        }
    )
    config = write_config(args.account, "hermes-dry-run.yml", settings)
    sys.exit(run_bot(args.account, config))


def cmd_follow(args):
    if args.count > MAX_FOLLOWS and not args.allow_more:
        sys.exit(f"Refusing {args.count} follows in one session; the cap is {MAX_FOLLOWS}.")
    if not (account_dir(args.account) / "filters.yml").exists():
        sys.exit("filters.yml is missing in the account folder; refusing to follow unfiltered.")
    settings = base_settings(args.account, args.source)
    settings.update(
        {
            "follow-percentage": "100",
            "follow-limit": str(args.count),
            "total-follows-limit": str(args.count),
            "end-if-follows-limit-reached": True,
            "interactions-count": str(args.count),
        }
    )
    config = write_config(args.account, "hermes-follow.yml", settings)
    sys.exit(run_bot(args.account, config))


def load_filters(account):
    import yaml

    path = account_dir(account) / "filters.yml"
    return yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}


def decide(bio, conditions):
    """Mirror of the account filter: empty, foreign hint, home hint, language."""
    import emoji
    from InstaAddict.core.filter import Filter

    if not bio.strip():
        return False, "empty bio"
    raw = bio.lower()
    for hint in conditions.get("biography_foreign_hints", []):
        if str(hint).lower() in raw:
            return False, f"foreign hint {hint}"
    for hint in conditions.get("biography_home_hints", []):
        if str(hint).lower() in raw:
            return True, f"home hint {hint}"
    languages = conditions.get("biography_language")
    if not languages:
        return True, "no language rule"
    cleaned = " ".join(emoji.get_emoji_regexp().sub("", bio.replace("\n", " ")).lower().split())
    lang = Filter._find_language(cleaned)
    return lang in languages, f"language {lang or '?'}"


def read_bio(d):
    from InstaAddict.core.views import ProfileView

    class Facade:
        deviceV2 = d

    view = ProfileView.__new__(ProfileView)
    view.device = Facade()
    return view._getUnlabelledBiography()


def cmd_check(args):
    d = u2_device()
    conditions = load_filters(args.account)
    for user in args.users:
        open_profile(d, user)
        bio = read_bio(d)
        ok, why = decide(bio, conditions)
        print(f"@{user}: {'FOLLOW' if ok else 'SKIP'} ({why}) | {bio[:90]!r}")


def follow_state(d, timeout=20):
    """Text of the profile's follow button once it has loaded (not 'Loading' or empty)."""
    deadline = time.time() + timeout
    state = None
    while time.time() < deadline:
        button = d(resourceId=FOLLOW_BUTTON)
        state = button.get_text() if button.exists else None
        if state and state.strip().lower() not in ("loading", "..."):
            return state
        d.sleep(1)
    return state


def cmd_unfollow(args):
    d = u2_device()
    history_path = account_dir(args.account) / "interacted_users.json"
    history = json.loads(history_path.read_text(encoding="utf-8")) if history_path.exists() else {}
    for user in args.users:
        open_profile(d, user)
        state = follow_state(d)
        button = d(resourceId=FOLLOW_BUTTON)
        if state != "Following":
            print(f"@{user}: not followed (button {state!r}), nothing to do")
            continue
        button.click()
        d.sleep(2)
        unfollow = d(text="Unfollow")
        if not unfollow.exists:
            print(f"@{user}: Unfollow option not found, left as is")
            d.press("back")
            continue
        unfollow.click()
        d.sleep(3)
        open_profile(d, user)
        now = follow_state(d)
        print(f"@{user}: button now {now!r}")
        if now == "Follow" and user in history:
            history[user]["following_status"] = "unfollowed"
            history[user]["unfollowed"] = True
    history_path.write_text(json.dumps(history, indent=4, ensure_ascii=False), encoding="utf-8")


def cmd_report(args):
    history_path = account_dir(args.account) / "interacted_users.json"
    if not history_path.exists():
        sys.exit("No history yet.")
    history = json.loads(history_path.read_text(encoding="utf-8"))
    rows = sorted(
        ((u, v) for u, v in history.items() if v.get("followed")),
        key=lambda kv: kv[1].get("last_interaction", ""),
    )
    for user, data in rows:
        print(f"{data.get('last_interaction', '')[:16]}  @{user:32} {data.get('following_status')}  (source @{data.get('target')})")
    active = sum(1 for _, v in rows if v.get("following_status") == "followed")
    print(f"\nFollowed by the bot: {len(rows)}, still followed: {active}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--account", default=ACCOUNT)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("device").set_defaults(func=cmd_device)
    p = sub.add_parser("dry-run")
    p.add_argument("--source", nargs="+", required=True)
    p.add_argument("--profiles", type=int, default=15)
    p.set_defaults(func=cmd_dry_run)
    p = sub.add_parser("follow")
    p.add_argument("--source", nargs="+", required=True)
    p.add_argument("--count", type=int, default=10)
    p.add_argument("--allow-more", action="store_true")
    p.set_defaults(func=cmd_follow)
    p = sub.add_parser("check")
    p.add_argument("users", nargs="+")
    p.set_defaults(func=cmd_check)
    p = sub.add_parser("unfollow")
    p.add_argument("users", nargs="+")
    p.set_defaults(func=cmd_unfollow)
    sub.add_parser("report").set_defaults(func=cmd_report)
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
