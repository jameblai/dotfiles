# Dotfiles

My personal development environment for macOS and Debian.

## Quick start

```bash
git clone https://git.blair.nz/jamesblair/dotfiles.git ~/dotfiles
~/dotfiles/scripts/install.sh
```

## Every day

```bash
dot update                  # pull this repo, then update everything
dot doctor                  # check everything, change nothing
dot init --only skills      # install or repair one part
dot package add ripgrep     # install a package and add it to the list
```

## Credits

- [Dillon Mulroy's dotfiles](https://github.com/dmmulroy/.dotfiles): the design of `dot`, and parts of
  some Pi extensions and agent skills
- [mattpocock/skills](https://github.com/mattpocock/skills) (MIT): `diagnosing-bugs`, `grilling`, `handoff` and
  `writing-for-agents`
- [t3dotgg/tstack](https://github.com/t3dotgg/tstack) (MIT): parts of `file-pr` and `leaving-pr-comments`
- [humanlayer/skills](https://github.com/humanlayer/skills) (MIT): `show-me`
- [modem-dev/skills](https://github.com/modem-dev/skills) (MIT): `write-discoverable-code`
- [mpl](https://github.com/ivarvong/mpl) (ISC): the charts in Pi, and parts of the extension that draws them
- [Catppuccin](https://github.com/catppuccin) (MIT): the Macchiato and Latte themes
- [catppuccin-claude-code](https://github.com/vishwajitsarnobat/catppuccin-claude-code) (MIT): the Claude Code theme

## License

My own work is under the [MIT License](LICENSE). It does not cover the projects credited above.
