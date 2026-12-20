#!/bin/sh
set -eu
entry=/off/node_modules/@offckb/cli/build/index.js
cli() { /tools/node "$entry" "$@"; }
trap 'cli node stop >/tmp/cleanup.log 2>&1 || true' EXIT
if ! timeout 100 /tools/node "$entry" node --daemon --fiber --fiber-nodes 2 --binary-path "/tools/$1" --fnn-binary-path /usr/local/bin/fnn >/tmp/startup.log 2>&1; then
  tail -30 /tmp/startup.log >&2
  exit 1
fi
cli fiber status --json >/tmp/status.json 2>/tmp/status.log
timeout 480 /tools/node /recipe/payment.cjs
