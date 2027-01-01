import type { Component } from "./component.ts"
import { actionlint, basedpyright, docker, forgejoCli, gh, hunk, neovim, starship, tailscale, uv } from "./components/linux-tools.ts"
import {
  discord,
  dropbox,
  grokBot,
  helium,
  hex,
  onePassword,
  spotify,
  steam,
  symbolsNerdFont,
  t3codeDesktop,
  yubicoAuthenticator
} from "./components/desktop-apps.ts"
import { executorMcp } from "./components/executor-mcp.ts"
import { homebrew } from "./components/homebrew.ts"
import { loginShell } from "./components/login-shell.ts"
import { macosDefaults } from "./components/macos-defaults.ts"
import { packages } from "./components/packages.ts"
import { piMpl } from "./components/pi-mpl.ts"
import { rexServer, rexTheme } from "./components/rex.ts"
import { browse, bun, claudeCode, cuaDriver, grok, pi, rust, vitePlus } from "./components/self-updating-tools.ts"
import { skills } from "./components/skills.ts"
import { sshKey } from "./components/ssh-key.ts"
import { stow } from "./components/stow.ts"
import { t3code } from "./components/t3code.ts"
import { antigravity, btop, codex, opencode, plannotator } from "./components/themed-tools.ts"

/**
 * Everything dot manages, in run order. Later components may use what earlier ones installed.
 *
 * **Details**
 *
 * Dotfiles and skills come right after the packages, so a tool that fails to install later never
 * leaves a machine without its config.
 */
export const componentRegistry: ReadonlyArray<Component> = [
  sshKey, // waits for the user, so it comes first; pi clones a package with the key
  homebrew,
  packages,
  stow,
  skills,
  macosDefaults,
  gh,
  docker,
  neovim,
  forgejoCli,
  actionlint,
  uv,
  basedpyright, // needs uv
  hunk,
  starship,
  tailscale, // rex-server uses it
  bun,
  vitePlus,
  rust,
  claudeCode,
  antigravity,
  grok,
  opencode, // uses npm from vite-plus
  codex,
  executorMcp, // needs Claude Code and Codex
  pi, // needs Node.js from vite-plus
  piMpl, // needs npm from vite-plus
  browse,
  cuaDriver,
  btop,
  plannotator,
  rexTheme,
  rexServer, // needs the drop-in from stow
  t3code,
  helium,
  onePassword,
  grokBot,
  hex,
  discord,
  spotify,
  steam,
  t3codeDesktop,
  symbolsNerdFont,
  dropbox,
  yubicoAuthenticator,
  loginShell
]
