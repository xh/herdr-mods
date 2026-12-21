# xh-icon-picker

This mod is part of the spaces bundle: `xh-spaces`, `xh-menu`, `xh-icon-picker`, `xh-group-picker`, `xh-space-folder` and `xh-new-menu` go together. Install all six.

## What it does

A dialog that picks a space's icon from Lucide (outline) or Font Awesome Free Solid. Opened from the space menu (Icon…). Ships the icon sets as a few JSON bundles, with their licenses (`LUCIDE-LICENSE.txt`, `FA-LICENSE.txt`). `xh-spaces` unpacks them into `user/xh-icon-picker/<hash>/` once per version. Until then the dialog shows "Unpacking icons…".

## Needs

- Mods: `xh-menu` opens it. `xh-spaces` unpacks the icons, then draws and saves them.
- Shared keys: reads and writes `xh.spaceIcons`. Reads `xh.iconDir` (set by `xh-spaces`).
- Block ids: none. Opened by name as an overlay: `xh-icon-picker` (public API).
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
