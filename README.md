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

`mods.txt` takes one mod name per line. `#` comments and blank lines are ignored. `link` never replaces a real folder or a link to somewhere else: it prints `skip <name>` and goes on. The one exception is an old copy that holds only app-written files (`jsconfig.json`, `*.d.ts`, `.cache/`), which is what git leaves behind when a settings repo stops tracking a copied mod. It also links each mod into `~/.local/share/herdr-mods/`, where mods find helpers they run on a machine. Set `HERDR_APP_HOME` to use another app home.

Herdr does not notice edits inside a linked folder. `link` touches the link of each mod that changed, which makes Herdr reload it, so run it after every pull. After you edit a mod in the clone, `touch -h ~/.config/herdr-app/mods/<name>` reloads it.

## Mods

Windows* means the Windows app with a remote core. Only macOS has been run so far: the rest comes from a code audit. Each mod's README has the details.

| Mod | What it does | Works on |
|---|---|---|
| `xh-tabs` | Tab bar with space colors, recent-tab history and a Review button | macOS, Linux, Windows* |
| `xh-picker` | Go to any tab, most recent first | macOS, Linux, Windows* |
| `xh-pane` | Pane header with space color bar and a remote-machine badge | macOS, Linux, Windows* |
| `xh-spaces` | Spaces sidebar with colors, icons, groups and worktrees under their checkout | macOS, Linux, Windows* |
| `xh-menu` | Context menus with Icon, Next color, Group and worktree items (spaces bundle) | macOS, Linux, Windows* |
| `xh-icon-picker` | Pick a space's icon (spaces bundle) | macOS, Linux, Windows* |
| `xh-group-picker` | File a space under a group (spaces bundle) | macOS, Linux, Windows* |
| `xh-space-folder` | Ask for a folder for a new space on another machine (spaces bundle) | macOS, Linux, Windows* |
| `xh-new-menu` | The + menu: terminal, agent, space, worktree (spaces bundle) | macOS, Linux, Windows* |
| `xh-reader` | Markdown reader pane with doc tabs and line comments for agents | macOS, Linux, Windows* |
| `xh-md-picker` | Pick a repo's markdown file and open it in `xh-reader` | macOS, Linux, Windows* |
| `review` | Code review panel: changed files, diffs, comments sent to the agent | macOS, Linux, Windows* |
| `xh-agents` | Agents tree with branches, sub-terminals and Hoist servers under their agent | macOS, Linux, Windows* |
| `xh-servers` | Status bar block for the space's Hoist dev servers | macOS, Linux |
| `xh-worktree` | Worktree and stack dialog, set up by Hoist's setup-worktree | macOS, Linux |
| `xh-chrome` | Sidebar brand row with search and the collapse toggle | macOS, Linux, Windows* |
| `xh-moon` | Lunar cycle bar for the sidebar (extra) | macOS, Linux, Windows* |
| `xh-oracle` | A small daily oracle for the sidebar (extra) | macOS, Linux, Windows* |
| `xh-sun` | Day and night bar for the sidebar (extra) | macOS, Linux, Windows* |
| `xh-photo` | A photo a day from a folder (extra) | macOS only |
