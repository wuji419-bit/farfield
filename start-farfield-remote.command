#!/bin/zsh
set -uo pipefail

trap 'stty echo 2>/dev/null || true' EXIT

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "Farfield remote launcher"
echo "Repo: $SCRIPT_DIR"
echo

if ! command -v pnpm >/dev/null 2>&1; then
  echo "Error: pnpm is not installed or not in PATH."
  read -r "?Press Enter to close..."
  exit 1
fi

if [[ -z "${FARFIELD_AUTH_PIN:-}" ]]; then
  echo -n "Enter FARFIELD_AUTH_PIN: "
  stty -echo
  IFS= read -r FARFIELD_AUTH_PIN_INPUT
  stty echo
  echo

  if [[ -z "${FARFIELD_AUTH_PIN_INPUT}" ]]; then
    echo "Error: FARFIELD_AUTH_PIN cannot be empty."
    read -r "?Press Enter to close..."
    exit 1
  fi

  export FARFIELD_AUTH_PIN="$FARFIELD_AUTH_PIN_INPUT"
fi

echo "Starting Farfield in remote mode..."
echo

pnpm dev:remote
STATUS=$?

echo
echo "Farfield stopped (exit code $STATUS)."
read -r "?Press Enter to close..."
exit "$STATUS"
