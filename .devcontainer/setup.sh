#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
npm install

export PATH="$HOME/.local/bin:$PATH"
path_line='export PATH="$HOME/.local/bin:$PATH"'
for rc in "$HOME/.bashrc" "$HOME/.zshrc"; do
  touch "$rc"
  if ! grep -Fqx "$path_line" "$rc"; then
    printf '\n%s\n' "$path_line" >> "$rc"
  fi
done

install_antigravity() {
  local installer
  installer="$(mktemp)" || return 1
  if ! curl --fail --silent --show-error --location \
    --connect-timeout 10 --max-time 60 \
    https://antigravity.google/cli/install.sh --output "$installer"; then
    rm -f "$installer"
    return 1
  fi

  if ! timeout 180 bash "$installer"; then
    rm -f "$installer"
    return 1
  fi
  rm -f "$installer"

  # The official installer defaults to ~/.local/bin; also expose agy globally.
  if [[ ! -x "$HOME/.local/bin/agy" ]]; then
    return 1
  fi
  if [[ -w /usr/local/bin ]]; then
    install -m 755 "$HOME/.local/bin/agy" /usr/local/bin/agy
  else
    sudo -n install -m 755 "$HOME/.local/bin/agy" /usr/local/bin/agy
  fi
}

if ! command -v agy >/dev/null 2>&1; then
  if ! install_antigravity; then
    printf '%s\n' 'Warning: Antigravity installation failed. The app is ready; rerun bash .devcontainer/setup.sh to retry.' >&2
  fi
fi

if command -v agy >/dev/null 2>&1; then
  if ! timeout 15 agy --version; then
    printf '%s\n' 'Warning: agy is installed but version verification failed.' >&2
  fi
else
  printf '%s\n' 'Warning: agy is unavailable. See README.md for the official installer.' >&2
fi
