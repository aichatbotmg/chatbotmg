#!/usr/bin/env bash
# Run checks from a Linux shell (e.g. Claude's VM) against a Windows checkout.
# node_modules in the project folder are built for Windows, so this keeps a Linux-only mirror
# (outside the project) with its own node_modules, syncs the sources into it and runs a command.
#
#   bash scripts/maintenance/linux-mirror.sh pnpm check
#   bash scripts/maintenance/linux-mirror.sh pnpm build
set -euo pipefail
SRC="$(cd "$(dirname "$0")/../.." && pwd)"
MIRROR="${LINUX_MIRROR:-$HOME/work/app}"
PNPM="${PNPM:-$(command -v pnpm || echo "$HOME/.npm-global/bin/pnpm")}"
mkdir -p "$MIRROR"
rsync -a --delete \
  --exclude node_modules --exclude .next --exclude tsconfig.tsbuildinfo \
  --exclude test-results --exclude playwright-report \
  --exclude ".env.local" --exclude ".env.vercel" --exclude ".env.*.local" \
  "$SRC/" "$MIRROR/"
cd "$MIRROR"
if [ ! -d node_modules ] || [ pnpm-lock.yaml -nt node_modules/.modules.yaml ]; then
  "$PNPM" install --frozen-lockfile --reporter=append-only
fi
if [ "$#" -gt 0 ]; then
  if [ "$1" = "pnpm" ]; then shift; exec "$PNPM" "$@"; fi
  exec "$@"
fi
