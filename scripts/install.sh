#!/usr/bin/env bash
# Sets up a new machine: perlica (macOS), tsuzuri (Debian) or express (Fedora). Gets Bun, which dot runs on, and
# Homebrew on macOS, then runs "dot init". Safe to rerun.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

have() { command -v "$1" >/dev/null 2>&1; }

case "$(uname -s)" in
  Darwin)
    export PATH="/opt/homebrew/bin:$PATH"
    if ! have brew; then
      installer="$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
      # Asks for confirmation and an admin password.
      /bin/bash -c "$installer"
    fi
    have bun || brew install bun
    ;;
  Linux)
    if [[ -f /etc/debian_version ]]; then
      install_packages() { sudo apt-get update -qq && sudo apt-get install -y -qq "$@"; }
    elif [[ -f /etc/fedora-release ]]; then
      install_packages() { sudo dnf install -y --quiet "$@"; }
    else
      echo "install.sh supports macOS, Debian and Fedora." >&2
      exit 1
    fi
    # Older setups got Bun from npm through Vite+.
    export PATH="$HOME/.vite-plus/bin:$HOME/.local/share/vite-plus/bin:$HOME/.bun/bin:$PATH"
    if ! have bun; then
      # Bun's installer needs unzip.
      if ! have curl || ! have unzip; then
        install_packages curl unzip
      fi
      # The installer adds Bun to the config of the shell in SHELL, and config.fish is a link into
      # this repo. It leaves an unknown shell alone.
      installer="$(mktemp)"
      trap 'rm -f "$installer"' EXIT
      curl -fsSL https://bun.sh/install -o "$installer"
      SHELL=none bash "$installer"
      rm -f "$installer"
    fi
    ;;
  *)
    echo "Unsupported OS: $(uname -s)" >&2
    exit 1
    ;;
esac

exec "$repo/dot/bin/dot" init
