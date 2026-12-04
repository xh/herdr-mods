# xh-photo

A sidebar block that shows one photo a day, cover-filled (scaled to fill, centered, edges cropped).

## Where photos come from

- The folder is the block's `props.folder` in the layout. `~` expands to home. Without it: `~/Pictures/Herdr`.
- A synced folder (iCloud Drive, Dropbox) lets several machines share one set. Photos are never in this repo.
- Any image (`jpg`, `jpeg`, `png`, `webp`, `gif`, `heic`) in the folder joins the rotation. Hidden files are skipped.
- Dropping an image on the block copies it into the folder and shows it for the rest of today (`localStorage` pin, per window).
- Double-click pins the next photo in name order for the rest of today (same pin).
- Right-click opens a bar over the photo: Delete removes the file from the folder (`rm`, no Trash), Cancel or a click closes it.

## How it picks

- Files sorted by name, index = local day number mod count. Machines that share a folder show the same photo.
- A 10-minute timer only checks whether the date rolled over. `watchFolder` reloads when the folder changes.
- If listing the folder or reading the resized photo fails, it tries again in 30 seconds. An exec can fail at app start, when many mods exec at once. Before this, one failure left the block empty for the day.

## Gotchas

- `image()` only loads paths under the app home. The day's photo is resized (`sips -Z 1600`, JPEG) into `user/xh-photo/cache/` and shown from there. It holds only the current pick. Not the mod folder: a linked mod folder resolves outside the app home, and `fs` refuses it.
- `fs.readdir` can't read outside the app home. The folder is listed with `exec("ls")`.
- `sips` makes this macOS only.
