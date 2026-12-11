# InstaAddict bridge for an Android phone plugged into the homelab (ZimaOS).
# adb talks to the phone over USB (or Wi-Fi), scrcpy keeps the panel dark
# while the bot works, ssh keeps the reverse tunnel to the Hermes host.
FROM python:3.12-slim-trixie

RUN apt-get update \
 && apt-get install -y --no-install-recommends adb openssh-client tzdata ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

# scrcpy is not packaged in Debian trixie: official static Linux build, same
# version as the PC (winget scrcpy 5.0.1), checked against the release digest.
ARG SCRCPY_VERSION=5.0.1
ARG SCRCPY_SHA256=9f969d30cc574816077edecda65719c1c70b0aee1df1ba5fa00779ac07b8fd6e
RUN curl -fsSL -o /tmp/scrcpy.tgz \
      https://github.com/Genymobile/scrcpy/releases/download/v${SCRCPY_VERSION}/scrcpy-linux-x86_64-v${SCRCPY_VERSION}.tar.gz \
 && echo "${SCRCPY_SHA256}  /tmp/scrcpy.tgz" | sha256sum -c - \
 && mkdir -p /opt/scrcpy && tar -xzf /tmp/scrcpy.tgz -C /opt/scrcpy --strip-components=1 \
 && rm /tmp/scrcpy.tgz \
 && ln -s /opt/scrcpy/scrcpy /usr/local/bin/scrcpy
# Use Debian's adb everywhere (one adb server), not the copy bundled with scrcpy.
ENV ADB=/usr/bin/adb

COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 TZ=America/New_York
WORKDIR /ia
CMD ["python", "/ia/hermes-skill/mcp/ia_mcp.py"]
