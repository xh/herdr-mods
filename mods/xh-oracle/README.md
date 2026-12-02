# xh-oracle

## What it does

A low-key oracle in the sidebar: the moon's sign and phase, computed locally, and one short reading that changes at 6am and 6pm. Click to turn it over to a Do and Don't list. Monochrome on purpose.

## Needs

- Mods: none.
- Shared keys: none.
- Block ids: none.
- Programs: none. Reads best with the Cochin font (macOS).

## Works on

macOS, Linux, Windows app with remote core. No programs or network. The Cochin serif is a macOS font; elsewhere the default font shows. Motion: a short fade when you click it. From a code audit; only macOS has been run so far.

## Layout

A block of its own, fixed at 98px: `{ "id": "oracle", "type": "block", "content": { "mod": "xh-oracle" }, "size": { "px": 98 }, "min": 98, "max": 98 }`.

## Suggested keys

None.

## Settings

None.

## Checked on

Herdr 0.1.18.
