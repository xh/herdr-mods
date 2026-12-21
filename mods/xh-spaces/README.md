# xh-spaces

This mod is part of the spaces bundle: `xh-spaces`, `xh-menu`, `xh-icon-picker`, `xh-group-picker`, `xh-space-folder` and `xh-new-menu` go together. Install all six.

## What it does

The spaces sidebar, cloned from Herdr's `spaces` mod. It adds:

- Stable space colors, and an optional icon per space in place of the letter tile.
- Worktrees listed under their main checkout, wearing its color.
- Named groups of spaces (right-click > Group…), folding groups and worktrees.
- Spaces grouped by machine, with another machine's spaces marked in cyan.
- The repo's branch and ahead/behind, only where unusual.
- New spaces ask for a folder first (a typed path on another machine).

## Needs

- Mods: the rest of the spaces bundle. Herdr's shipped `workspace-chrome` for icons. Optional: `xh-worktree` (the + menu's Worktree and Stack items). It checks for `mods/xh-worktree/mod.json` every minute and writes the answer to shared `xh-spaces.worktreeMod`, which the menus read to hide worktree items. It also moves the window to a space `xh-worktree`'s helper opened, when this window asked for it (shared `xh-worktree.focus`, see `focus.js`).
- Shared keys (public API):
  - `space.colors`: space id to a theme color name or `#rrggbb`. Written here, read by `xh-tabs`, `xh-pane`, `xh-agents`, `xh-picker` and `xh-menu`.
  - `xh.spaceIcons`: space name to icon. Set by `xh-icon-picker`, saved here.
  - `xh.iconDir`: the folder of unpacked icons, `user/xh-icon-picker/<hash>`. Set here once `xh-icon-picker`'s bundles are unpacked. Read by `xh-agents`, `xh-picker` and `xh-icon-picker`. `xh.iconUnpack` marks which copy is unpacking.
  - `xh.spaceGroups`: `{ groups, repos }`. Set by `xh-group-picker`, saved here.
  - `xh.spaceRepos`: space id to `{ repo, main, linked }`. Read by `xh-agents` and `xh-group-picker`.
  - `xh-spaces.newSpace`: `xh-new-menu` sets it to ask for a new space.
  - `sidebar.width` and `sidebar.collapsed`: set by the sidebar's collapse toggle (`xh-chrome`, `xh-agents`). xh-spaces draws a narrow rail when the `sidebar` block is under 160px wide.
- Block ids: `sidebar` (optional, for the rail).
- Programs: `git` on each machine with spaces, run with `on:` the space's machine.
- Mod command: `xh-spaces.new` starts a new space (public API).

## Works on

macOS, Linux, Windows app with remote core. Git runs on each space's machine (`on:`), and only system `git` is called there. From a code audit; only macOS has been run so far.

## Checked on

Herdr 0.1.20.

## Layout

Drop-in for the shipped `spaces` mod: `{ "mod": "xh-spaces" }` in the sidebar.

## Suggested keys

`"cmd-n": "xh-spaces.new"`

The command palette lists New space…, Worktree… and Stack… (mod commands `xh-spaces.new`, `xh-spaces.worktree`, `xh-spaces.stack`). Worktree and Stack need `xh-worktree`.

## Settings

Personal files in `~/.config/herdr-app/user/xh-spaces/`. Both are optional. The folder is made on the first save.

- `space-icons.json`: space name to icon, `"lucide:<name>"` or a bare Font Awesome name. Default: none.
- `space-groups.json`: `{ "groups": ["Name", ...], "repos": { "<repo or space name>": "Name" } }`. `groups` sets the order. Default: no groups.
