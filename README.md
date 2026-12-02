# herdr-mods

Herdr mods that XH devs share and improve together: a tab bar, an agents tree, a spaces sidebar, a code review panel, a docs reader and more. Pick the mods you want. Your own settings live outside the repo, in `~/.config/herdr-app/user/<mod>/`, so updating a mod never touches them. See `AGENTS.md` before changing a mod, and `docs/design.md` for the why.

## Install

- **Link (macOS, Linux):** clone the repo, list the mods you want, and `bin/herdr-mods link` links each into `~/.config/herdr-app/mods/`.
- **Copy (Windows app, or anywhere links don't suit):** copy whole mod folders into the app's `mods/`. Never copy or overwrite `user/`. A downstream repo can vendor this repo as a submodule pinned to a commit and copy chosen mods in its own deploy step. It also installs the helpers of mods that run them remotely into `~/.local/share/herdr-mods/<mod>/` on each remote machine.

## Mods

| Mod | What it does | Works on |
|---|---|---|
