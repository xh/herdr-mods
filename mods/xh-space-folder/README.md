# xh-space-folder

This mod is part of the spaces bundle: `xh-spaces`, `xh-menu`, `xh-icon-picker`, `xh-group-picker`, `xh-space-folder` and `xh-new-menu` go together. Install all six.

## What it does

A small dialog that asks for a folder when you start a space on another machine, since the system folder picker only browses this computer. A leading `~` is expanded on that machine. Enter opens the space, Esc cancels.

## Needs

- Mods: `xh-spaces` opens it.
- Shared keys: none.
- Block ids: none. Opened by name as an overlay: `xh-space-folder` (public API).
- Programs: `sh` on the remote machine, to check the folder.

## Works on

macOS, Linux, Windows app with remote core. It only runs for another machine's spaces, and calls `sh` there. From a code audit; only macOS has been run so far.

## Checked on

Herdr 0.1.18.

## Layout

Not a block. `xh-spaces` opens it as a dialog.

## Suggested keys

None.

## Settings

None. Personal data is saved by `xh-spaces` in `user/xh-spaces/`.
