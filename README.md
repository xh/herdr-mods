# herdr-mods

Herdr mods that XH devs share and improve together: a tab bar, an agents tree, a spaces sidebar, a code review panel, a docs reader and more. Pick the mods you want. Your own settings live outside the repo, in `~/.config/herdr-app/user/<mod>/`, so updating a mod never touches them. See `AGENTS.md` before changing a mod, and `docs/design.md` for the why.

## Install

- **Link (macOS, Linux):** clone the repo, list the mods you want, and `bin/herdr-mods link` links each into `~/.config/herdr-app/mods/`.
- **Copy (Windows app, or anywhere links don't suit):** copy whole mod folders into the app's `mods/`. Never copy or overwrite `user/`. A downstream repo can vendor this repo as a submodule pinned to a commit and copy chosen mods in its own deploy step. It also installs the helpers of mods that run them remotely into `~/.local/share/herdr-mods/<mod>/` on each remote machine.

### Link

```sh
git clone <this repo> ~/dev/herdr-mods
mkdir -p ~/.config/herdr-app/user/herdr-mods
printf 'xh-tabs\nxh-picker\n' >> ~/.config/herdr-app/user/herdr-mods/mods.txt
~/dev/herdr-mods/bin/herdr-mods link     # link listed mods, remove links the list dropped
~/dev/herdr-mods/bin/herdr-mods status   # every mod here: linked, listed, blocked or available
~/dev/herdr-mods/bin/herdr-mods unlink xh-picker
```

`mods.txt` takes one mod name per line. `#` comments and blank lines are ignored. `link` never replaces a real folder or a link to somewhere else: it prints `skip <name>` and goes on. It also links each mod into `~/.local/share/herdr-mods/`, where mods find helpers they run on a machine. Set `HERDR_APP_HOME` to use another app home.

## Mods

| Mod | What it does | Works on |
|---|---|---|
| `xh-tabs` | Tab bar with space colors, recent-tab history and a Review button | macOS |
| `xh-picker` | Go to any tab, most recent first | macOS |
| `xh-pane` | Pane header with space color bar and a remote-machine badge | macOS |
| `xh-spaces` | Spaces sidebar with colors, icons, groups and worktrees under their checkout | macOS |
| `xh-menu` | Context menus with Icon, Next color, Group and worktree items (spaces bundle) | macOS |
| `xh-icon-picker` | Pick a space's icon (spaces bundle) | macOS |
| `xh-group-picker` | File a space under a group (spaces bundle) | macOS |
| `xh-space-folder` | Ask for a folder for a new space on another machine (spaces bundle) | macOS |
| `xh-new-menu` | The + menu: terminal, agent, space, worktree (spaces bundle) | macOS |
| `xh-reader` | Markdown reader pane with doc tabs and line comments for agents | macOS |
| `xh-md-picker` | Pick a repo's markdown file and open it in `xh-reader` | macOS |
| `review` | Code review panel: changed files, diffs, comments sent to the agent | macOS |
| `xh-agents` | Agents tree with branches, sub-terminals and Hoist servers under their agent | macOS |
| `xh-servers` | Status bar block for the space's Hoist dev servers | macOS |
| `xh-worktree` | Worktree and stack dialog, set up by Hoist's setup-worktree | macOS, Linux |
| `xh-chrome` | Sidebar brand row with search and the collapse toggle | macOS |
| `xh-moon` | Lunar cycle bar for the sidebar (extra) | macOS |
| `xh-oracle` | A small daily oracle for the sidebar (extra) | macOS |
| `xh-sun` | Day and night bar for the sidebar (extra) | macOS |
| `xh-photo` | A photo a day from a folder (extra) | macOS only |
