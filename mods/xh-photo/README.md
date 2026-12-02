# xh-photo

## What it does

A sidebar block that shows one photo a day, scaled to fill. Every image in a folder joins the rotation, in name order, so machines that share the folder show the same photo. Drop an image on the block to add it and show it today. Double-click to show the next one today. Right-click to delete the shown photo from the folder.

## Needs

- Mods: none.
- Shared keys: none.
- Block ids: none.
- Programs: `sips` (macOS), `ls`, `cp`, `mkdir` and `rm`, all local.

## Works on

macOS only (`sips` resizes the photo). Local-only by design: the photos are on this computer, so no call uses `on:`. Motion: none.

## Layout

A block of its own. Set the folder in the block's props:

```json
{ "id": "photo", "type": "block", "content": { "mod": "xh-photo", "props": { "folder": "~/Pictures/Herdr" } }, "size": { "px": 150 }, "min": 60, "max": 400 }
```

## Suggested keys

None.

## Settings

`props.folder` in the layout block. Default: `~/Pictures/Herdr`. The day's photo is resized into `~/.config/herdr-app/user/xh-photo/cache/`. Keep that folder out of any repo you sync `user/` with.

## Checked on

Herdr 0.1.18.
