# xh-icon-picker

Dialog that picks a space's icon. Opened from the space menu (Icon…, via `xh-menu`).

- Two sets: Lucide (outline, stored as `lucide:<name>`) and Font Awesome Free Solid (stored as the bare name).
- The picker only sets shared `xh.spaceIcons`. `xh-spaces` saves it to `user/xh-spaces/space-icons.json`. Do not save from the picker: closing an overlay cancels its tasks.
- `v_virtual_list` drew nothing in the dialog, even with a fixed height. The list is a plain scroll capped at 405 matches.
- The SVGs ship as bundles, not files: `icons.json` (hash, chunk names, each set's `<svg>` head) and `<set>-svg-<n>.json`. hpull's per-file cost on Windows made 4,357 files slow to deploy. Sources live in `assets/icons/{lucide,solid}/`. After changing them, run `node bin/build-icons.mjs`. `tests/xh-icon-bundle.test.mjs` fails while the bundles are stale.
- Each bundle stays under 1 MiB, the most `readTextFile` reads. The build splits a set into chunks of at most 900 KB and fails at 1 MiB.
- `xh-spaces` unpacks the bundles into `user/xh-icon-picker/<hash>/` (`icon-cache.js`) and shares that folder as `xh.iconDir`. Never write the cache under `mods/`: hpush would resend the folder and every write would reload the mod.
- `icon-path.js` builds an icon's path from `xh.iconDir`. Copies live in xh-spaces, xh-agents, xh-picker and here; a test checks they match. Null until unpacked: callers draw the letter tile and the picker shows "Unpacking icons…".
