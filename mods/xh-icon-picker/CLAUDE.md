# xh-icon-picker

Dialog that picks a space's icon. Opened from the space menu (Icon…, via `xh-menu`).

- Two sets: Lucide (outline, stored as `lucide:<name>`) and Font Awesome Free Solid (stored as the bare name).
- The picker only sets shared `xh.spaceIcons`. `xh-spaces` saves it to `user/xh-spaces/space-icons.json`. Do not save from the picker: closing an overlay cancels its tasks.
- `v_virtual_list` drew nothing in the dialog, even with a fixed height. The list is a plain scroll capped at 405 matches.
