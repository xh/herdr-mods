# xh-moon

## What it does

A thin sidebar bar for the current half of the lunar cycle, filled to now. Waxing shows new moon on the left and full moon on the right; waning is the reverse. Computed locally: no location, no network. Companion to `xh-sun`.

## Needs

- Mods: none.
- Shared keys: none.
- Block ids: none.
- Programs: none.

## Works on

macOS, Linux, Windows app with remote core. No programs or network. From a code audit; only macOS has been run so far.

## Layout

A block of its own, 28px high: `{ "id": "moon", "type": "block", "content": { "mod": "xh-moon" }, "size": { "px": 28 }, "min": 28, "max": 28 }`.

## Suggested keys

None.

## Settings

None.

## Checked on

Herdr 0.1.18.
