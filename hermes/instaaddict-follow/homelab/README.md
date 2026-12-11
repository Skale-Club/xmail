# InstaAddict on the homelab with a real Android phone

Set up 2026-12-10. The owner wanted the @simula.gol follow process to keep
running without the PC (for example overnight), on an old Android phone
plugged into the homelab (ZimaOS, 192.168.0.92), with the phone's screen dark
while it works.

## What runs where

- **Homelab**: container `instaaddict-phone` (this folder, `docker compose`).
  It runs the same bridge as the PC (`../mcp/ia_mcp.py`) with `IA_MODE=phone`:
  - adb talks to the phone over USB (`/dev/bus/usb`, hotplug allowed);
  - `../mcp/screen.py` wakes the phone for a job, dismisses the keyguard and
    starts `scrcpy --turn-screen-off` so the panel stays dark while Android
    runs. It reads `getevent` and pauses the job when the owner touches the
    phone or presses a key; it resumes 15 s after the owner locks the phone or
    3 min after the last touch. Between jobs the phone sleeps;
  - a reverse SSH tunnel `iatunnel@49.13.197.250`, `-R 10.0.2.1:18766`, with
    its own key (`/DATA/AppData/instaaddict-phone/state/tunnel_ed25519`).
- **Hermes host**: `/etc/ssh/authorized_keys/iatunnel` has a second key,
  restricted to `permitlisten="10.0.2.1:18766"`, and the `Match User iatunnel`
  block allows `PermitListen 10.0.2.1:18765 10.0.2.1:18766`.
- **Data**: the account history (`accounts/simula.gol`) is the same folder the
  PC uses (this share is `Z:` on the PC), so follows, filters and the daily cap
  are shared. Only one of the two bridges may run jobs at a time; the gate
  sends Hermes to exactly one of them.
- **State** (root only, outside the share): `/DATA/AppData/instaaddict-phone/`
  - `state/token`: same token as the PC bridge, so the gate can switch;
  - `state/known_hosts`: the Hermes host key;
  - `state/audit.jsonl`: every call, job, pause and resume;
  - `android/`: adb's key, so "Always allow" on the phone survives rebuilds.

The container uses US Eastern time like the PC, because the daily follow cap
counts follows by date.

## Preparing the phone (owner, once)

1. Settings > About phone: tap "Build number" 7 times (developer mode).
2. Developer options: turn on **USB debugging**.
3. Screen lock: **None** (the bridge must wake the phone by itself).
4. Install Instagram, set its language to **English** (InstaAddict reads the
   English UI; the PC needed the same) and log in to @simula.gol.
5. Plug it into the homelab by USB and tap **Allow** on "Allow USB debugging?"
   with "Always allow from this computer" ticked.
6. Optional: limit charging to 80-85 % if the phone offers it (it stays
   plugged in all the time), lowest brightness.

No other app is needed on the phone: uiautomator2 installs its helper app by
itself on the first run, and scrcpy copies its server only while it runs.

`GET /health` on the bridge says `device: none | unauthorized | ready`.

## The phone in use: Wi-Fi, not USB (2026-12-10)

The owner chose Wi-Fi. The phone is a **Samsung Galaxy Note10 (SM-N970F),
Android 12**, on the charger, at **192.168.0.114** (reserve it in the router;
the phone must use its device MAC, not the random one, for the reservation).

- Pairing was done once with Wireless debugging ("Pair device with pairing
  code", `adb pair ip:port code` inside the container). The adb key lives in
  `/DATA/AppData/instaaddict-phone/android`, so the pairing survives rebuilds.
- After connecting, `adb tcpip 5555` moves adbd to the fixed port 5555;
  `IA_PHONE_ADDR=192.168.0.114:5555` (compose) and `state/phone_addr` let the
  bridge reconnect every 20 s by itself, including after container restarts.
- **After a phone reboot** the 5555 mode is gone and Wireless debugging comes
  back on a new random port. mDNS discovery (`adb mdns services`) found nothing
  on this network, so the bridge cannot find that port alone. Hermes has the
  tool `instaaddict_connect_phone`: the owner turns Wireless debugging on and
  sends the "IP address & Port" in Telegram; the tool connects, switches to
  5555 and saves the address. A new pairing (new phone, keys lost) takes the
  pairing window's IP:port and 6-digit code too.
- **Play Protect** held the first install of the uiautomator2 helper apps
  (`com.github.uiautomator` and `com.github.uiautomator.test`): `pm install`
  hung with no output while a Play Protect window waited on the phone, and the
  window closes by itself after a short time. Fix used: the owner turned off
  "Scan apps with Play Protect" for one minute, both apps installed, he turned
  it back on. uiautomator2 reinstalls both only when one is missing.
- Instagram on the phone is in English, as InstaAddict needs.
- Samsung **Accidental touch protection** (Settings > Display) is OFF: with it on,
  waking the phone while the top sensor is covered shows a screen that eats every
  touch, and jobs silently do nothing (seen 2026-12-10 on an unfollow).
- `ia.py unfollow` waits for the profile's follow button to load (`follow_state`);
  it used to read "Loading" and report "not followed".
- Tested: status ready, panel kept dark (`panel_off`), the pause on touch and
  the resume after lock (`paused_by_owner`, `resumed` in the audit log), and a
  real follow session from @manafootbr.

## Cutover from the PC to the phone

**Done 2026-12-10 at the owner's request, before a phone was plugged in**: the
gate points at 10.0.2.1:18766, its offline text names the homelab, the Hermes
skill was rewritten for the phone, and the PC bridge was stopped (PID) with its
Startup entry renamed to `InstaAddict MCP bridge.vbs.disabled`. Until the phone
is plugged in, `instaaddict_status` answers "No phone on adb" and nothing runs.
The steps, for the record and for a rollback:

1. Check: `docker exec instaaddict-phone python -c "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8765/health').read().decode())"`
   shows `"device": "ready"`.
2. Test with no follows, from the Hermes host (token in
   `/etc/instaaddict-gate/token`): `instaaddict_status`, then
   `instaaddict_dry_run` against 10.0.2.1:18766. Watch the panel stay dark,
   touch the phone and see `paused_by_owner` / `resumed` in `audit.jsonl`.
3. On the Hermes host: in `/etc/systemd/system/instaaddict-gate.service` set
   `GATE_UPSTREAM=10.0.2.1:18766`, change the gate's offline text from "PC de
   casa" to the homelab phone, `systemctl daemon-reload && systemctl restart
   instaaddict-gate`. Hermes needs nothing: the gate stays at 18764.
4. On the PC, stop the bridge python by PID (never by name) and remove
   `Startup\InstaAddict MCP bridge.vbs` so LDPlayer is no longer used.

Rollback: set `GATE_UPSTREAM` back to `10.0.2.1:18765` (and the gate's texts
back to the PC), rename the Startup entry back to `.vbs` and log on again, or start
`runtime\python.exe hermes-skill\mcp\ia_mcp.py` on the PC.

First run with the phone: `instaaddict_status`, then a dry run of 5 profiles
with no follows; watch the panel stay dark, touch the phone and look for
`paused_by_owner` / `resumed` in `state/audit.jsonl`.

## Operations

- Start / rebuild: `cd /DATA/Apps/InstaAddict/hermes-skill/homelab && docker compose up -d --build`
- Stop: `docker compose down` (the PC path is untouched).
- Logs: `docker logs instaaddict-phone`, audit in `state/audit.jsonl`.
- scrcpy is the official static Linux build 5.0.1, checked against the
  release SHA-256 in the Dockerfile.
- Wi-Fi instead of USB works (`adb connect <phone-ip>:5555` after `adb tcpip
  5555`, or Android 11+ wireless debugging) but drops on reboot or network
  change; USB is the supported setup.

## Not verified yet

Everything up to the phone is tested (container healthy, tunnel, initialize,
7 tools, `instaaddict_status` answering "No phone on adb", 401 without the
token). The phone-specific parts need the real phone: scrcpy keeping the panel
off with `--no-video`, the getevent pause and resume, and the uiautomator2
first-run install.
