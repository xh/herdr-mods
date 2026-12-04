# xh-new-menu

This mod is part of the spaces bundle: `xh-spaces`, `xh-menu`, `xh-icon-picker`, `xh-group-picker`, `xh-space-folder` and `xh-new-menu` go together. Install all six.

## What it does

The + menu, cloned from Herdr's `new-menu` mod: a terminal, an agent from the installed list, a new space, or a worktree or stack (via `xh-worktree`).

## Needs

- Mods: `xh-spaces` (New space). Optional: `xh-worktree` (Worktree and Stack items, hidden when `xh-spaces` finds it missing: shared `xh-spaces.worktreeMod`). Herdr's shipped `workspace-chrome` for icons. `xh-tabs` opens it from its + button.
- Shared keys: sets `xh-spaces.newSpace`. Keeps the last agent list per machine in `new-menu.agents`.
- Block ids: none. Opened by name as an overlay: `xh-new-menu` (public API).
- Programs: none.

## Works on

macOS, Linux, Windows app with remote core. No programs run. From a code audit; only macOS has been run so far.

## Checked on

Herdr 0.1.18.

## Layout

Not a block. `xh-tabs` opens it as a popup.

## Suggested keys

None. It shows the keys bound to `tab.new` and `xh-spaces.new`.

## Settings

None. Personal data is saved by `xh-spaces` in `user/xh-spaces/`.
