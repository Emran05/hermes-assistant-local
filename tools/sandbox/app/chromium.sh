#!/bin/bash
# chromium.sh: the only way Chromium is started in the sandbox computer.
#
# start.py runs it, and so does NVIDIA's browser service (BROWSER_CDP_LAUNCHER)
# when the debug port did not answer within one second. That also happens when
# Chromium is only busy, so a living one is given 15 seconds before it is
# replaced, and never gets a second one beside it.
#
# There is no proxy switch here: the policy file sets the proxy, and makes
# Chromium ignore every other setting for it. --no-sandbox is needed: Docker's
# own filter blocks what Chromium's sandbox is made of. The container and the
# gate are the wall, not Chromium.
set -u
P=/home/sbx/chromium
PORT=35427

answers() {
  curl --noproxy '*' -s -f -o /dev/null -m 1 "http://127.0.0.1:$PORT/json/version"
}

# the lock is a link that points to <host name>-<process id>
pid="$(readlink "$P/SingletonLock" 2>/dev/null || true)"
pid="${pid##*-}"
case "$pid" in ''|*[!0-9]*) pid=0 ;; esac
if [ "$pid" -gt 1 ] && kill -0 "$pid" 2>/dev/null; then
  end=$((SECONDS + 15))
  while [ "$SECONDS" -lt "$end" ]; do
    if answers; then exit 0; fi
    sleep 0.5
  done
  kill -9 "$pid" 2>/dev/null
  sleep 0.5
fi
rm -f "$P"/Singleton*

exec /usr/lib/chromium/chromium \
  --no-sandbox --disable-gpu \
  --user-data-dir="$P" --remote-debugging-port="$PORT" \
  --host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE 127.0.0.1" \
  --disable-quic --webrtc-ip-handling-policy=disable_non_proxied_udp \
  --disable-background-networking --disable-component-update --disable-sync \
  --disable-default-apps --disable-domain-reliability --disable-breakpad \
  --disable-field-trial-config --no-pings --no-first-run --no-default-browser-check \
  --hide-crash-restore-bubble --password-store=basic \
  --force-renderer-accessibility=complete --renderer-process-limit=4 \
  --window-size=1024,768 --window-position=0,0 "$@"
