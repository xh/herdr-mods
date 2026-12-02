# xh-group-picker

This mod is part of the spaces bundle: `xh-spaces`, `xh-menu`, `xh-icon-picker`, `xh-group-picker`, `xh-space-folder` and `xh-new-menu` go together. Install all six.

## What it does

A dialog that files a space under a named group. A group is kept by repo name (else space name), so a repo's worktrees and its spaces on every machine follow one pick. Type to filter or to name a new group. Arrows move, Enter sets, Esc closes.

## Needs

- Mods: `xh-menu` opens it, `xh-spaces` draws and saves the groups.
- Shared keys: reads and writes `xh.spaceGroups`. Reads `xh.spaceRepos`.
- Block ids: none. Opened by name as an overlay: `xh-group-picker` (public API).
- Programs: none.

## Works on

macOS, Linux, Windows app with remote core. No programs run. From a code audit; only macOS has been run so far.

## Checked on

Herdr 0.1.18.

## Layout

Not a block. `xh-menu` opens it as a dialog.

## Suggested keys

None.

## Settings

None. Personal data is saved by `xh-spaces` in `user/xh-spaces/`.
