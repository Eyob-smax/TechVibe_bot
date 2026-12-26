#!/usr/bin/env bash
# Builds the bot and runs it as a systemd user service that starts with the PC.
# Safe to run again: do so after changing the code or .env.
set -euo pipefail

dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
cd "$dir"

if [[ ! -f .env ]]; then
  echo "No .env yet. Run: cp .env.example .env, then fill it in." >&2
  exit 1
fi
chmod 600 .env

[[ -d node_modules ]] || npm ci
npm run build

mkdir -p "$units"
sed -e "s|@DIR@|$dir|" -e "s|@NODE@|$(node -p 'process.execPath')|" \
  deploy/techvibe-bot.service > "$units/techvibe-bot.service"

# Lingering starts user services at boot instead of at first login.
if [[ "$(loginctl show-user "$USER" -p Linger --value)" != yes ]]; then
  loginctl enable-linger "$USER"
fi

systemctl --user daemon-reload
systemctl --user enable techvibe-bot.service
systemctl --user restart techvibe-bot.service
sleep 5
systemctl --user --no-pager --lines=15 status techvibe-bot.service
