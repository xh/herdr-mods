# xh-md-picker

## What it does

A dialog that lists the `.md` files of the space's git repo, fuzzy filtered, and opens the pick in `xh-reader`. A filter starting with `/` or `~/` is a full path, checked on the space's machine, so it also opens files outside git.

## Needs

- Mods: `xh-reader`.
- Shared keys: sets `xh-reader.open`.
- Block ids: none. Opens as an overlay: `mod.open:xh-md-picker`.
- Programs: `git` and `sh` on the space's machine.

## Works on

macOS, Linux, Windows app with remote core. `git` and `sh` run on the space's machine. Path mode needs `sh`, so it fails softly in a local Windows space. From a code audit; only macOS has been run so far.

## Layout

Not a block. It opens as a dialog (see `mod.json`).

## Suggested keys

`"cmd-shift-m": "mod.open:xh-md-picker"`

The command palette also lists it as "Open a Markdown doc…".

## Settings

None.

## Checked on

Herdr 0.1.20.
