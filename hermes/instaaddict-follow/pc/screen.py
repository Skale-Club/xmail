"""Screen handling for a real Android phone driven by InstaAddict.

Goal (owner, 2026-12-10): the phone works with its screen dark, for example
overnight. When the owner presses the power button or touches the screen, the
phone lights up and the bot pauses; when the owner locks it again or leaves it
alone for a few minutes, the screen goes dark and the bot carries on.

How:
- Between jobs the phone sleeps (KEYCODE_SLEEP).
- For a job the phone is woken (Android must think the screen is on, or
  Instagram and uiautomator stop), the keyguard is dismissed (no secure lock),
  and scrcpy --turn-screen-off switches the physical panel off while Android
  keeps running.
- A watcher reads `getevent` over adb. It sees only physical input (touch,
  power and volume keys); the bot's own taps are injected and never show up
  there. Physical input pauses the job (SIGSTOP of its process group) and
  gives the screen back. The job resumes after IDLE_RESUME seconds without
  touches, or LOCKED_RESUME seconds after the owner turned the screen off.

Only used when IA_MODE=phone. Everything degrades to "do nothing" when adb or
scrcpy is missing, so the PC/LDPlayer path is untouched.
"""

from __future__ import annotations

import os
import re
import shutil
import signal
import subprocess
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Callable

ADB = shutil.which("adb") or "adb"
SCRCPY = shutil.which("scrcpy")
IG = "com.instagram.android"
IDLE_RESUME = int(os.environ.get("IA_IDLE_RESUME", "180"))
LOCKED_RESUME = int(os.environ.get("IA_LOCKED_RESUME", "15"))
PANEL_OFF = os.environ.get("IA_PANEL_OFF", "1") == "1"
SCRCPY_ARGS = os.environ.get(
    "IA_SCRCPY_ARGS",
    "--turn-screen-off --no-window --no-audio --no-video --no-power-on --no-clipboard-autosync",
).split()

# getevent lines: "/dev/input/event2: 0003 0035 000001a4" (type code value, hex).
EVENT = re.compile(r"^/dev/input/\S+: ([0-9a-f]{4}) ([0-9a-f]{4}) ([0-9a-f]{8})", re.I)
EV_KEY, EV_ABS = "0001", "0003"
TOUCH_CODES = {"0035", "0036", "0039", "003a", "0030"}  # ABS_MT_POSITION_X/Y, TRACKING_ID, PRESSURE, TOUCH_MAJOR


def adb_devices() -> list[tuple[str, str]]:
    """[(serial, state)] where state is device, unauthorized, offline..."""
    try:
        out = subprocess.run([ADB, "devices"], capture_output=True, text=True, timeout=15).stdout
    except Exception:
        return []
    rows = []
    for line in out.splitlines()[1:]:
        parts = line.split()
        if len(parts) >= 2:
            rows.append((parts[0], parts[1]))
    return rows


def device_state() -> dict:
    rows = adb_devices()
    ready = [s for s, st in rows if st == "device"]
    if len(ready) == 1:
        return {"device": "ready", "serial": ready[0]}
    if len(ready) > 1:
        return {"device": "several", "serials": ready}
    if any(st == "unauthorized" for _, st in rows):
        return {"device": "unauthorized"}
    if rows:
        return {"device": rows[0][1]}
    return {"device": "none"}


def adb_out(*args: str, timeout: int = 15) -> str:
    try:
        proc = subprocess.run([ADB, *args], capture_output=True, text=True, errors="replace", timeout=timeout)
        return proc.stdout + proc.stderr
    except Exception as exc:
        return str(exc)


def connect_wifi(log: Callable[..., None]) -> None:
    """Reconnect a phone that works over Wi-Fi. Called every few seconds.

    Android 11+ wireless debugging moves to a new port whenever it is turned
    on again (reboot, Wi-Fi change), so the phone is found by mDNS
    (_adb-tls-connect._tcp; needs the container on the host network) after it
    was paired once with `adb pair`. IA_PHONE_ADDR (ip:port, e.g. a fixed
    5555 after `adb tcpip 5555`) is tried too.
    """
    if device_state()["device"] == "ready":
        return
    targets = []
    for line in adb_out("mdns", "services").splitlines():
        if "_adb-tls-connect._tcp" in line:
            m = re.search(r"(\d+\.\d+\.\d+\.\d+:\d+)", line)
            if m:
                targets.append(m.group(1))
    for fixed in (saved_addr(), os.environ.get("IA_PHONE_ADDR", "").strip()):
        if fixed:
            targets.append(fixed)
    for target in dict.fromkeys(targets):
        out = adb_out("connect", target).strip()
        log("wifi_connect", target=target, result=out[-200:])
        if device_state()["device"] == "ready":
            return


PRIVATE_ADDR = re.compile(r"^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}:\d{2,5}$")
SAVED_ADDR = Path(os.environ.get("IA_MCP_STATE", "/state")) / "phone_addr"


def saved_addr() -> str:
    try:
        return SAVED_ADDR.read_text(encoding="ascii").strip()
    except OSError:
        return ""


def connect_phone(address: str, pairing_address: str = "", pairing_code: str = "",
                  log: Callable[..., None] = lambda *a, **k: None) -> dict:
    """Connect the phone over Wi-Fi from what its Wireless debugging screen shows.

    address: "IP address & Port" of the Wireless debugging screen.
    pairing_address + pairing_code: only for a new pairing ("Pair device with
    pairing code"). After connecting, adbd is moved to the fixed port 5555 and
    ip:5555 is saved, so the bridge finds the phone again until it reboots.
    """
    steps = []
    for value in filter(None, (address, pairing_address)):
        if not PRIVATE_ADDR.match(value):
            raise ValueError(f"{value!r} is not a home network address like 192.168.0.114:43335.")
    if pairing_code and not re.fullmatch(r"\d{6}", pairing_code):
        raise ValueError("pairing_code must be the 6 digits shown on the phone.")
    if pairing_code:
        if not pairing_address:
            raise ValueError("pairing_address is required with pairing_code.")
        steps.append(("pair", adb_out("pair", pairing_address, pairing_code, timeout=30).strip()[-200:]))
    steps.append(("connect", adb_out("connect", address, timeout=20).strip()[-200:]))
    ip = address.rsplit(":", 1)[0]
    fixed = f"{ip}:5555"
    if any(s == address and st == "device" for s, st in adb_devices()) and address != fixed:
        steps.append(("tcpip", adb_out("-s", address, "tcpip", "5555", timeout=20).strip()[-200:]))
        time.sleep(4)
        steps.append(("connect_5555", adb_out("connect", fixed, timeout=20).strip()[-200:]))
        adb_out("disconnect", address)
    state = device_state()
    if state.get("device") == "ready":
        SAVED_ADDR.write_text(state["serial"], encoding="ascii")
    log("connect_phone", address=address, paired=bool(pairing_code), steps=steps, state=state)
    return {**state, "steps": steps}


def keep_connected(log: Callable[..., None], stop: threading.Event, every: int = 20) -> None:
    last = ""
    while not stop.is_set():
        try:
            connect_wifi(log)
            state = device_state()["device"]
            if state != last:
                log("device_state", state=state)
                last = state
        except Exception as exc:  # never kill the bridge
            log("wifi_loop_error", err=str(exc)[-200:])
        stop.wait(every)


class Phone:
    def __init__(self, log: Callable[..., None]):
        self.log = log
        self.scrcpy: subprocess.Popen | None = None

    # ------------------------------------------------------------- basics
    def serial(self) -> str | None:
        st = device_state()
        return st.get("serial")

    def shell(self, *args: str, timeout: int = 20) -> str:
        serial = self.serial()
        if not serial:
            return ""
        try:
            return subprocess.run([ADB, "-s", serial, "shell", *args], capture_output=True,
                                  text=True, errors="replace", timeout=timeout).stdout
        except Exception:
            return ""

    def awake(self) -> bool:
        out = self.shell("dumpsys", "power")
        m = re.search(r"mWakefulness=(\w+)", out)
        return bool(m) and m.group(1) == "Awake"

    def wake(self) -> None:
        self.shell("input", "keyevent", "KEYCODE_WAKEUP")
        time.sleep(0.8)
        self.shell("wm", "dismiss-keyguard")
        time.sleep(0.8)

    def sleep(self) -> None:
        if self.awake():
            self.shell("input", "keyevent", "KEYCODE_SLEEP")

    def instagram_in_front(self) -> bool:
        return IG in self.shell("dumpsys", "window", "displays").split("mCurrentFocus", 1)[-1][:300]

    # -------------------------------------------------------------- panel
    def panel_off(self) -> None:
        if not (PANEL_OFF and SCRCPY) or (self.scrcpy and self.scrcpy.poll() is None):
            return
        serial = self.serial()
        if not serial:
            return
        self.scrcpy = subprocess.Popen([SCRCPY, "-s", serial, *SCRCPY_ARGS],
                                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                       stderr=subprocess.PIPE, text=True, errors="replace")
        time.sleep(3)
        if self.scrcpy.poll() is not None:
            err = (self.scrcpy.stderr.read() if self.scrcpy.stderr else "")[-400:]
            self.log("panel_off_failed", code=self.scrcpy.returncode, err=err)
            self.scrcpy = None
        else:
            self.log("panel_off")

    def panel_restore(self) -> None:
        if self.scrcpy and self.scrcpy.poll() is None:
            self.scrcpy.terminate()
            try:
                self.scrcpy.wait(10)
            except subprocess.TimeoutExpired:
                self.scrcpy.kill()
        self.scrcpy = None

    @contextmanager
    def session(self):
        """Screen on for Android, panel dark for people; sleep afterwards."""
        if not self.serial():
            yield
            return
        self.wake()
        self.panel_off()
        try:
            yield
        finally:
            self.panel_restore()
            self.sleep()

    # ------------------------------------------------------------ watcher
    def watch(self, proc: subprocess.Popen, job: dict, stop: threading.Event) -> None:
        """Pause the job while the owner uses the phone. Runs in a thread."""
        serial = self.serial()
        if not serial or os.name != "posix":
            return
        last_touch = [0.0]
        reader = subprocess.Popen([ADB, "-s", serial, "shell", "getevent"],
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  text=True, errors="replace")

        def read() -> None:
            for line in reader.stdout:
                m = EVENT.match(line.strip())
                if not m:
                    continue
                etype, code = m.group(1).lower(), m.group(2).lower()
                if etype == EV_KEY or (etype == EV_ABS and code in TOUCH_CODES):
                    last_touch[0] = time.time()

        threading.Thread(target=read, daemon=True).start()
        paused_at = 0.0
        asleep_since = 0.0
        try:
            while not stop.is_set() and proc.poll() is None:
                stop.wait(2)
                now = time.time()
                if not paused_at:
                    if last_touch[0] and now - last_touch[0] < 3:
                        os.killpg(proc.pid, signal.SIGSTOP)
                        paused_at = now
                        job["status"] = "paused"
                        self.panel_restore()
                        self.log("paused_by_owner", job=job["id"])
                    continue
                awake = self.awake()
                asleep_since = 0.0 if awake else (asleep_since or now)
                idle = now - max(last_touch[0], paused_at)
                if (asleep_since and now - asleep_since >= LOCKED_RESUME) or (awake and idle >= IDLE_RESUME):
                    self.wake()
                    if not self.instagram_in_front():
                        self.shell("monkey", "-p", IG, "-c", "android.intent.category.LAUNCHER", "1")
                        time.sleep(4)
                    self.panel_off()
                    last_touch[0] = 0.0
                    os.killpg(proc.pid, signal.SIGCONT)
                    job["status"] = "running"
                    self.log("resumed", job=job["id"], paused_s=int(now - paused_at))
                    paused_at = 0.0
                    asleep_since = 0.0
        finally:
            if paused_at and proc.poll() is None:
                os.killpg(proc.pid, signal.SIGCONT)
            reader.terminate()
