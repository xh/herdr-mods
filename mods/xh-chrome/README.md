# xh-chrome

## What it does

The brand row at the top of the sidebar, cloned from Herdr's `workspace-chrome` mod: the XH mark, "Herdr", a search button (opens Herdr's `picker`) and the sidebar collapse toggle. Ships the icon set the other XH mods' look follows.

## Needs

- Mods: none.
- Shared keys: writes `sidebar.width` and `sidebar.collapsed` (the collapse toggle). The keys are shared with Herdr's own sidebar mods.
- Block ids: `sidebar` (resized by the toggle).
- Programs: none.

## Works on

macOS, Linux, Windows app with remote core. No programs run. From a code audit; only macOS has been run so far.

## Layout

Drop-in for the shipped `workspace-chrome` mod in the sidebar's brand row: `{ "mod": "xh-chrome" }`, 40px high, with `window_drag`.

## Suggested keys

None.

## Settings

None.

## Checked on

Herdr 0.1.18.
