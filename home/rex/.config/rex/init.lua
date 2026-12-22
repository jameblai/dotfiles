-- Migrated from ~/.config/tmux/tmux.conf (prefix ctrl+a).

rex.bind("ctrl+a>ctrl+a", "pane.send_key", { key = "ctrl+a" })

-- Splits and tabs
rex.bind("ctrl+a>\\", "pane.split", { direction = "right" })
rex.bind("ctrl+a>enter", "pane.split", { direction = "down" })
rex.bind("ctrl+a>c", "client.tab.new")

-- Pane focus without the prefix
rex.bind("alt+h", "pane.focus", { direction = "left" })
rex.bind("alt+j", "pane.focus", { direction = "down" })
rex.bind("alt+k", "pane.focus", { direction = "up" })
rex.bind("alt+l", "pane.focus", { direction = "right" })

-- Pane focus with the prefix
rex.bind("ctrl+a>h", "pane.focus", { direction = "left" })
rex.bind("ctrl+a>j", "pane.focus", { direction = "down" })
rex.bind("ctrl+a>k", "pane.focus", { direction = "up" })
rex.bind("ctrl+a>l", "pane.focus", { direction = "right" })

-- Resize
rex.bind("alt+shift+h", "pane.resize", { amount = 5, direction = "left" })
rex.bind("alt+shift+j", "pane.resize", { amount = 5, direction = "down" })
rex.bind("alt+shift+k", "pane.resize", { amount = 5, direction = "up" })
rex.bind("alt+shift+l", "pane.resize", { amount = 5, direction = "right" })

-- Tabs
rex.bind("alt+1", "client.tab.goto", { index = 1 })
rex.bind("alt+2", "client.tab.goto", { index = 2 })
rex.bind("alt+3", "client.tab.goto", { index = 3 })
rex.bind("alt+4", "client.tab.goto", { index = 4 })
rex.bind("alt+5", "client.tab.goto", { index = 5 })
rex.bind("alt+6", "client.tab.goto", { index = 6 })
rex.bind("alt+7", "client.tab.goto", { index = 7 })
rex.bind("alt+8", "client.tab.goto", { index = 8 })
rex.bind("alt+9", "client.tab.goto", { index = 9 })
rex.bind("alt+n", "client.tab.next")
rex.bind("alt+p", "client.tab.previous")

-- Close and zoom
rex.bind("ctrl+a>x", "pane.close")
rex.bind("ctrl+a>shift+x", "client.tab.close")
rex.bind("ctrl+a>z", "pane.zoom")

-- Reload
rex.bind("ctrl+a>r", "client.config.reload")

-- Neovim Program Resume (OSC 7577): -S executes the session file, so only
-- trust sessions under the private state directory used by nvim-osc7577.
local state_home = os.getenv("XDG_STATE_HOME")
if not state_home or state_home == "" then
  state_home = "~/.local/state"
end
rex.set("resume.trust.nvim", {
  command = { "nvim", "-S", rex.match.under(state_home .. "/nvim/osc7577") },
})

-- Themes live in the app's settings, so dot runs this action to import
-- the tracked theme when the app lacks it.
rex.action({
  name = "import_catppuccin_macchiato",
  title = "Import Catppuccin Macchiato Theme",
  category = "Appearance",
  run = function()
    rex.client.queue("client.theme.import", {
      path = os.getenv("HOME") .. "/.config/rex/themes/catppuccin-macchiato",
    })
  end,
})
