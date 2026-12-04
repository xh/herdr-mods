# xh-worktree

## What it does

A worktree dialog, cloned from Herdr's `worktree` mod. One list opens a checkout, makes a worktree for an existing branch, or creates a new one. New worktrees go through hoist-ai's setup-worktree script, so they are ready to run, and can start Claude. Delete a worktree with checks for unsaved work. The Stack view makes one worktree name across several repos, with a named, briefed Claude in each, and tears a stack down again.

## Needs

- Mods: none required. `xh-menu`, `xh-new-menu` and `xh-spaces` open it. Herdr's shipped `workspace-chrome` for icons.
- Shared keys: reads `xh.spaceRepos` (from `xh-spaces`) and `xh-tabs.recent`. Writes `xh-worktree.claude`. The overlay name `xh-worktree` and its props (`space`, `action`, `folder`, `branch`, `name`, `tick`, `teardown`) are public API.
- Block ids: none.
- Programs, on the space's machine: `git`, `bash`, `python3`, and `node` 22.7 or later on its login shell's `PATH` (`$SHELL -ilc`, bash or zsh), Hoist's setup-worktree script (the `xh@hoist-ai` Claude Code plugin, user scope), `claude` and `hc`. Optional: `xh-server` from `@xh/hoist-cli`, so deleting a Hoist app worktree stops its dev servers first. `sh` and `test` for remote checks.
- The new space opens through that machine's own core (`hc run` with Herdr's space and tab labels), so the machine never has to reach the app's computer. `xh-spaces` moves the window to it; without `xh-spaces`, it opens without focus.
- Helpers: `xh-worktree` (bash) and `xh-stack.mjs` (node) in this folder. On another machine they must sit in `~/.local/share/herdr-mods/xh-worktree/` there: clone this repo on that machine and run `bin/herdr-mods link` with `xh-worktree` listed, or copy the two files (and `stack-model.js`) there. Without them, the dialog falls back to a plain `git worktree add`.

## Works on

macOS, Linux and the Windows app with a remote core. Remote spaces work when the space's machine has the programs above and the helpers in its helper folder, filled by `bin/herdr-mods link` there or a downstream installer. A local space in the Windows app (no bash) gets the plain `git worktree add`. Remove needs only `git`. Motion: a text spinner while busy. Checked on macOS, locally and for a Mac reached as an hc machine.

## Layout

Not a block. It opens as a dialog by name.

## Suggested keys

None.

## Settings

`~/.config/herdr-app/user/xh-worktree/config.json`, optional:

- `remoteDir`: the helper folder on other machines. A leading `~` is that machine's home. Default: `~/.local/share/herdr-mods/xh-worktree`.
- `node`: the node that runs `xh-stack.mjs` on another machine, for a `PATH` without it. Default: `node`.

## Checked on

Herdr 0.1.18.
