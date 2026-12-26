#!/usr/bin/env bash
# Installs the browser that the game gate and the live check drive.
#
# Not `install --with-deps`: that also fetches fonts from the Ubuntu mirror,
# which crawled for over three minutes on two of six runs (2026-12-26). GitHub's
# runners already have every library Chromium needs.
#
# Needs: PLAYWRIGHT_CLI, the pinned package.
set -euo pipefail

for attempt in 1 2 3; do
  # A stalled download never fails by itself, so each try has a limit.
  if timeout 120 npm install -g "$PLAYWRIGHT_CLI" &&
    timeout 120 node "$(npm root -g)/@playwright/cli/node_modules/playwright/cli.js" install chromium; then
    exit 0
  fi
  echo "Try $attempt to install the browser failed."
  sleep 5
done
exit 1
