# Machine-local settings and secrets go in conf.d/*.fish files that aren't
# tracked (e.g. conf.d/secrets.fish). Fish sources conf.d before this file.

set -gx EDITOR nvim
set -gx PAGER less
set -gx AGY_CLI_HIDE_ACCOUNT_INFO 1
# Plannotator's installer and self-update otherwise add /plannotator-* skills to every agent.
set -gx PLANNOTATOR_SKIP_SKILLS_INSTALL 1
# Hunk's installer and self-update otherwise append a PATH line to this file.
set -gx HUNK_NO_MODIFY_PATH 1
# pi-web-tools websearch. The key, PI_WEB_TOOLS_EXA_API_KEY, goes in conf.d/secrets.fish.
set -gx PI_WEB_TOOLS_EXA_ENDPOINT https://mcp.exa.ai/mcp

if test -x /opt/homebrew/bin/brew
    /opt/homebrew/bin/brew shellenv fish | source
    set -gx PNPM_HOME $HOME/Library/pnpm
    fish_add_path --global --path $HOME/Library/pnpm/bin
end

fish_add_path --global --path --move \
    $HOME/.bun/bin \
    $HOME/.cargo/bin \
    $HOME/.grok/bin \
    $HOME/.hunk/bin \
    $HOME/.opencode/bin \
    $HOME/.local/bin

# Vite+ puts its shims first on PATH and wraps `vp env use`.
# New installs keep env.fish in ~/.config/vite-plus; older ones in ~/.vite-plus.
for vp_env in $HOME/.vite-plus/env.fish $HOME/.config/vite-plus/env.fish
    test -f $vp_env; and source $vp_env; and break
end

status is-interactive; or exit

set fish_greeting

alias vi nvim
alias vim nvim

# Catppuccin Macchiato, matching the tmux popups.
set -gx FZF_DEFAULT_OPTS '--color=bg:#24273a,bg+:#363a4f,fg:#b8c0e0,fg+:#cad3f5,hl:#8aadf4,hl+:#8aadf4,pointer:#8aadf4,prompt:#8aadf4,info:#6e738d'
command -q fzf; and fzf --fish | source
command -q zoxide; and zoxide init fish | source
if command -q starship; and test "$TERM" != dumb
    starship init fish | source
end
