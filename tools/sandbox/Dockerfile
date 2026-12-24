# The sandbox computer's image. tools/sandbox.sh setup builds it, after it has
# shown the owner the four downloads and got a yes. Nothing else builds it.
#
# Pinned: the base by digest, Debian by one moment of snapshot.debian.org (the
# checksums of its three signed lists fix every package), the package set by
# image.lock, NVIDIA's archive by checksum. Any difference ends the build.
# There is no "syntax" line on purpose: it would download one more image.
#
# Both containers use this image: hermes-sbx-gate runs gate.py, hermes-sbx runs
# start.py. dashboard/sandbox_box.py holds their arguments.

FROM --platform=linux/arm64 debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979

ARG SNAPSHOT=20261222T000000Z
ARG SOURCE_DATE_EPOCH=1797897600
SHELL ["/bin/bash", "-euo", "pipefail", "-c"]

COPY --chmod=0644 image.lock /usr/share/hermes-sandbox/image.lock

# 1. Debian, the two users, the shared folder of the gate
RUN export DEBIAN_FRONTEND=noninteractive; \
    key=/usr/share/keyrings/debian-archive-keyring.pgp; \
    from=http://snapshot.debian.org/archive; \
    printf 'Types: deb\nURIs: %s\nSuites: %s\nComponents: main\nSigned-By: %s\nCheck-Valid-Until: no\n\n' \
      "$from/debian/$SNAPSHOT" "trixie trixie-updates" "$key" \
      "$from/debian-security/$SNAPSHOT" "trixie-security" "$key" \
      > /etc/apt/sources.list.d/debian.sources; \
    apt-get -o Acquire::Retries=5 -o APT::Update::Error-Mode=any update; \
    sha256sum /var/lib/apt/lists/*InRelease > /tmp/lists; \
    for h in bfacad4ca61899ce20d4a0d439f29339f66541561b67506364efb88e27dee870 \
             e2bbd9e44cfdc8965357ce3ceabd4db72ed477f42f2ecc4e5ca06841afb78a04 \
             583e0084350ed44c95738e8ffcc90109bef96541777828844ba7086c9f3c2f43; do \
      grep -q "^$h " /tmp/lists || { echo "WRONG CHECKSUM of a Debian list, expected $h"; cat /tmp/lists; exit 1; }; \
    done; \
    apt-get -o Acquire::Retries=5 install -y --no-install-recommends --no-install-suggests \
      chromium xvfb matchbox-window-manager at-spi2-core dbus-x11 \
      fonts-liberation fonts-droid-fallback python3 openssl ca-certificates curl; \
    grep -v '^#' /usr/share/hermes-sandbox/image.lock | cut -d' ' -f1-3 | LC_ALL=C sort > /tmp/want; \
    dpkg-query -W -f '${Package} ${Version} ${Architecture}\n' | LC_ALL=C sort > /tmp/have; \
    diff /tmp/want /tmp/have || { echo "OTHER PACKAGES than image.lock names"; exit 1; }; \
    groupadd --gid 10001 sbx; \
    useradd --uid 10001 --gid 10001 --no-create-home --home-dir /home/sbx --shell /bin/bash sbx; \
    useradd --uid 10002 --gid 10001 --no-create-home --home-dir / --shell /usr/sbin/nologin gate; \
    mkdir -p /home/sbx; \
    install -d -o 10002 -g 10001 -m 0750 /s; \
    rm -rf /etc/chromium.d; \
    printf 'hermes-sandbox' | md5sum | cut -c1-32 > /etc/machine-id; \
    find / -xdev -type f -perm /6000 -exec chmod a-s {} +; \
    apt-get clean; \
    rm -rf /var/lib/apt/lists/* /var/cache/debconf/*-old /var/cache/ldconfig/aux-cache /var/log/* /tmp/* /var/tmp/*; \
    { find / -xdev -newermt "@$SOURCE_DATE_EPOCH" -exec touch -h -d "@$SOURCE_DATE_EPOCH" {} + 2>/dev/null || true; }

# 2. NVIDIA's three controllers. The archive stays in memory and is checked
#    before it is unpacked. Their licence files stay beside them; the three
#    helper scripts go, because we start the programs ourselves.
RUN --mount=type=tmpfs,target=/dl \
    curl -fsSL --retry 3 --proto '=https' --proto-redir '=https' -o /dl/noca.tgz \
      https://github.com/NVIDIA/NOCA/releases/download/v0.0.1/noca-controllers-linux-arm64-v0.0.1.tar.gz; \
    echo "7c95b7f645734ce7fa41940b741baae31adf52d85876af49b8fee0231841c844  /dl/noca.tgz" | sha256sum -c -; \
    mkdir -p /opt/noca; \
    tar -xzf /dl/noca.tgz -C /opt/noca --no-same-owner --no-same-permissions; \
    cd /opt/noca; \
    rm -f run_executables.sh noca-host-setup.sh launch-persistent-chromium.sh; \
    chmod -R u=rwX,go=rX .; \
    for f in computer_controller browser_controller terminal_controller; do \
      test -f "$f" || { echo "MISSING in NVIDIA's archive: $f"; exit 1; }; \
      chmod 0755 "$f"; \
    done; \
    test -s LICENSE || { echo "MISSING in NVIDIA's archive: LICENSE"; exit 1; }; \
    { find /opt/noca -newermt "@$SOURCE_DATE_EPOCH" -exec touch -h -d "@$SOURCE_DATE_EPOCH" {} + 2>/dev/null || true; }

# 3. Our own files, last: a change here downloads nothing again. The folders come
#    first: COPY would give them its own 0644, nobody but root could enter them,
#    and Chromium would run without its policy, so without the guard.
RUN install -d -m 0755 /etc/chromium/policies /etc/chromium/policies/managed /usr/share/hermes-sandbox
COPY --chmod=0644 hermes.json /etc/chromium/policies/managed/hermes.json
COPY --chmod=0644 NOTICE.md /usr/share/hermes-sandbox/NOTICE.md
COPY --chmod=0755 app/start.py app/gate.py app/relay.py app/client.py app/chromium.sh /opt/hermes/

ENV DISPLAY=:99 ACCESSIBILITY_ENABLED=1 GSETTINGS_BACKEND=memory ANONYMIZED_TELEMETRY=false LANG=C.UTF-8
USER 10001:10001
WORKDIR /home/sbx
ENTRYPOINT ["/usr/bin/python3", "-I", "-S", "-u", "/opt/hermes/start.py"]
