#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FILE="${1:-$HOME/.local/share/vouch-track/github-token}"
REPO="${TRACKER_REPO:-OctavioRodriguezPaseyro/vouch-tracker}"

if [ ! -s "$FILE" ]; then
  echo "missing GitHub token file: $FILE" >&2
  echo "create a fine-grained PAT (Contents: read, Metadata: read) and save it there" >&2
  exit 1
fi

cd "$ROOT"
tr -d '\r\n' < "$FILE" | gh secret set VOUCH_GITHUB_TOKEN --repo "$REPO"
echo "VOUCH_GITHUB_TOKEN set for $REPO"
