# xh-menu

This mod is part of the spaces bundle: `xh-spaces`, `xh-menu`, `xh-icon-picker`, `xh-group-picker`, `xh-space-folder` and `xh-new-menu` go together. Install all six.

## What it does

Context menus, cloned from Herdr's `menu` mod. The space menu adds Icon… (opens `xh-icon-picker`), Next color, Group… (opens `xh-group-picker`) and worktree items (open `xh-worktree`). The stack menu, opened from a stack in `xh-agents`, adds a repo to the stack or tears it down.

## Needs

- Mods: `xh-spaces` opens it. `xh-icon-picker`, `xh-group-picker`. Optional: `xh-worktree`. Its items hide when `xh-spaces` finds it missing (shared `xh-spaces.worktreeMod`). Draws its own `icons.svg`, `palette.svg` and `folder.svg`, and icons from Herdr's shipped `workspace-chrome`.
- Shared keys: reads and writes `space.colors` (Next color).
- Block ids: none. Opened by name as an overlay: `xh-menu` (public API).
- Programs: `git`, run on the space's machine, to tell a worktree from a main checkout.

## Works on

macOS, Linux, Windows app with remote core. Git runs on the space's machine. From a code audit; only macOS has been run so far.

## Checked on

Herdr 0.1.18.

## Layout

Not a block. `xh-spaces` opens it as a popup.

## Suggested keys

None.

## Settings

None. Personal data is saved by `xh-spaces` in `user/xh-spaces/`.
