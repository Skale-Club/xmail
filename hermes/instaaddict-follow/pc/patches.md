# Local fixes to InstaAddict 1.0.5

All paths are relative to `Z:\Apps\InstaAddict\packages\InstaAddict`. Applied on
2026-12-09 for LDPlayer 14 (Android 14) and Instagram 458.0.0.58.163.

## 1. `core/navigation.py`: singular profile labels

The language check compared the profile labels with `posts` / `followers`. An account
with exactly one post or follower shows `post` / `follower`, so the bot stopped with
"Please change the language manually to English!".

```python
    # Profiles with exactly one post or follower show the singular label.
    elif (
        post in {"post", "posts"}
        and follower in {"follower", "followers"}
        and following == "following"
    ):
        logger.debug("Instagram in English.")
```

## 2. `core/utils.py`: open Instagram without `monkey`

LDPlayer 14 has no `monkey` binary, so `app_start(..., use_monkey=True)` never opened
Instagram. Inside `open_instagram`:

```python
    def call_ig():
        try:
            # Some emulators (LDPlayer 14) ship without the monkey tool.
            if device.deviceV2.shell("command -v monkey").output.strip():
                return device.deviceV2.app_start(app_id, use_monkey=True)
            launcher = device.deviceV2.shell(
                f"cmd package resolve-activity --brief {app_id}"
            ).output.strip().splitlines()[-1]
            device.deviceV2.shell(["am", "start", "-n", launcher])
            return None
        except uiautomator2.exceptions.BaseError as exc:
            return exc
```

## 3. `core/views.py`: read the biography without a resource id

Instagram 458 renders the biography in TextViews with no `profile_header_bio_text`
id, so every bio read as empty and the language filter skipped everyone.
`import html` was added at the top, `ProfileView.getProfileBiography` now ends with
`return self._getUnlabelledBiography()` instead of `return ""`, and this method was
added after it:

```python
    def _getUnlabelledBiography(self) -> str:
        """Instagram 458 shows the biography in TextViews without a resource id.

        They sit between the follower metrics and the action buttons of the
        profile header, so read them from the hierarchy in that range.
        """
        try:
            xml = self.device.deviceV2.dump_hierarchy()
        except Exception as e:
            logger.debug(f"Cannot dump hierarchy for biography: {e}")
            return ""
        lines = []
        collecting = False
        for node in re.finditer(r"<node ([^>]*)>", xml):
            attrs = dict(re.findall(r'([\w-]+)="([^"]*)"', node.group(1)))
            rid = attrs.get("resource-id", "").split("/")[-1]
            if rid == "profile_header_following_stacked_familiar":
                collecting = True
                continue
            if rid == "profile_header_actions_top_row":
                break
            text = html.unescape(attrs.get("text", "")).strip()
            if (
                not collecting
                or rid
                or not attrs.get("class", "").endswith("TextView")
                or not text
                or text == "AI-generated profile"
                or text.startswith("Followed by")
                or re.fullmatch(r"\S+\.\S+(/\S*)?", text)
            ):
                continue
            lines.append(text)
        return " ".join(lines)
```

## 4. `core/filter.py`: home and foreign hints

New filter fields, checked on the raw biography (emoji included, case ignored)
before the language check:

```python
FIELD_BIO_HOME_HINTS = "biography_home_hints"
FIELD_BIO_FOREIGN_HINTS = "biography_foreign_hints"
```

A foreign hint skips the profile; a home hint skips the language check (the
profile passes); otherwise `biography_language` decides as before.
