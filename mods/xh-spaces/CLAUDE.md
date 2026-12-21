# xh-spaces

Clone of the shipped `spaces` mod. The spaces sidebar.

- A space's avatar can show an icon, drawn in the space's color, instead of its letter tile.
- Right-click a space > Icon… opens `xh-icon-picker`. That menu item comes from `xh-menu`, a clone of `menu` used only for the space menu.
- Personal files live in `user/xh-spaces/`: `space-icons.json` and `space-groups.json`. Paths and the save come from `paths.js`. xh-spaces loads each file at start (the file wins over shared state) and writes changes back. A missing file reads as empty. The first save makes the folder. An unreadable file turns saving off for that key.
- Pickers only set shared state (`xh.spaceIcons`, `xh.spaceGroups`). xh-spaces is the long-lived copy that saves it: closing an overlay cancels its tasks.
- Space colors live in shared `space.colors`. xh-tabs, xh-pane and xh-agents read them too, with the same `MARK` color table. Keep the tables in step.
- A new space takes the least-used color, counted over every space on every machine, so neighbors can match. The space menu's Next color (`xh-menu`) cycles a space through the same order. Keep `COLORS` there in step with `palette` here.
- Git checks for another machine's spaces run a few at a time (`REMOTE_CHECKS`). A core runs at most 16 execs at once and refuses the rest, so a burst for ~20 remote spaces lost most of them. A refused check keeps what the row showed and is asked again after `UNSURE_RETRY` (10s).
- Shares each space's repo as `xh.spaceRepos` ({[space id]: {repo, main, linked}}), from the git checks it already runs. `main` is the main checkout's space for a worktree. xh-agents reads it to tell same-named worktrees of different repos apart.
- A worktree space takes its main checkout's color in `space.colors`, so one repo reads as one color everywhere (avatar, tab underline, agents list).
- Another machine's group reads as "away": its header is a cyan band and a thin cyan line runs down the left edge of its rows (one bar per row, full height, so they join). The cyan (`REMOTE`) matches `xh-pane`'s remote pane header. Keep the two in step. The bar keeps the cue when the header has scrolled off.
- Groups: right-click a space > Group… (`xh-group-picker`) files it under a named group, kept by repo name (else space name). Shared as `xh.spaceGroups`; synced like the icons file (`loadSynced`/`saveSynced`). `groups` sets the order. Ungrouped spaces come first in each machine band, with no header.
- Groups and a repo's worktrees fold (chevron on the group header, or at the end of the main checkout's row). Folds are per window in localStorage `spaces.folds`. A fold never hides the active space, and shows a blocked/done mark from what it hides. The rail ignores folds and draws a line between groups.
- `ordered()` also sorts by group (`groups.js` `byGroup`), so `space.move` keeps Herdr's order, and `space.next`/`prev`, in step with the sidebar. It only reorders this computer's own spaces: two windows that both wrote another core's order swapped spaces forever.
- Unpacks `xh-icon-picker`'s icon bundles at start (`unpackIcons`, `icon-cache.js`), since this copy stays alive and the picker's tasks die when it closes. Skipped under `checking()`: hpull runs `herdr-app check` on every deploy. The copy that starts unpacking last wins (`xh.iconUnpack` token), so a reload or a second window doesn't race. No resume: without the `.done` marker the next start rewrites every file. Old versions are deleted a minute after the switch. `icon-path.js` is a shared copy (see `xh-icon-picker/CLAUDE.md`).
- Pure helpers: `groups.js` (tested in `tests/xh-spaces-groups.test.mjs`) `paths.js` (`tests/xh-spaces-paths.test.mjs`) and `icon-cache.js` (`tests/xh-icon-bundle.test.mjs`).
