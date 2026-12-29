# xh-reader and xh-md-picker

The markdown docs reader.

- `cmd-shift-m` opens `xh-md-picker`: the `.md` files of the space's git repo, fuzzy filtered. No listing outside git.
- Path mode: a filter starting with `/` or `~/` is a full path (surrounding quotes from a paste are dropped). The picker shows one row and checks it on the space's machine with `sh` (its `$HOME` for `~`). It opens any `.md`/`.markdown` file, in git or not. No folder completion yet.
- Enter opens `xh-reader` split right: rendered markdown with live reload. If the tab already has a reader, the file opens there as a doc tab instead. The picker sets shared `xh-reader.open` {id, at, pane, tab, file}. Herdr gives a mod pane no `props().pane`, so the reader in that tab takes it (requests over 10 s old are dropped) on its next render, on a timer tick (ScrollHandles are made outside render), and clears it.
- The pane header (`xh-pane`) names the current doc and its folder, from shared `xh-reader.titles` ({[tab]: {file, on}}), so the reader's own header holds only buttons.
- Doc tabs: in the reader's header row once 2+ docs are open. They shrink like browser tabs (100-200px). When they can't fit, the row shows as many as fit (always the current one) and a "+N" chip that opens a list of every open doc in the panel slot. × or middle-click closes one. Closing the last doc closes the pane. Each doc keeps its link history, Rendered/Source mode and scroll spot (its own ScrollHandles). A link or back starts the new file at the top. Open docs live in the copy's localStorage (`xh-reader.docs`), so reloads keep them. No key forces a second reader for side-by-side yet: ask if needed.
- Text width (Rendered mode only): the header's width button opens a slider from 480 to 1400px in 20px detents. The rightmost detent is Fit window. One setting for all readers, in shared `xh-reader.width` (`{fit, px}`). A drag redraws only its own reader and saves on release.
- Rendered mode uses the review panel's `MarkdownView`, not gpui's `TextView`: `md/` is a verbatim copy of `review`'s `markdown.js`, `mdmodel.js`, `highlight.js` and `vendor/marked`. `TextView` has no styling hooks, and Anselm wanted review's look (colored headings, highlighted code, styled tables). Keep the copy identical so a sync is a plain `cp`. The cost: rendered text can't be selected, and images show as `▣ alt`.
- YAML frontmatter comes from the shared renderer (see `review`'s CLAUDE.md): a key/value box above the doc in Rendered mode. Source mode is unchanged.
- Long docs: Herdr kills a JS run that takes too long, with no error, and the reader then sat on "Loading…". Measured with `herdr-app check`: a render survives 40ms, not 80ms. So `load` parses in ~10ms runs (`parseSliced` over `parseSteps`), and the doc renders as several `MarkdownView` child views of ~3000 source characters each (`chunks`).
- `syncMd` feeds those views one per tick, outside render (a render can't update a child). Each file's views are cached with its text and released by `forget`. On a reload the old parts stay up until replaced, so the scroll spot holds. Parts overlap by `MD_JOIN` to hide their padding.
- Copy (header icon): the doc's raw markdown, or in Source mode the marked lines. The icon shows a check for 1.5 s.
- Terminal Cmd-click: `link.js` handles `.md`/`.markdown` file links (rule in `mod.json`, listed in the layout's root `link_handlers`). It opens the file like the picker does, but beside the clicked terminal (`source.pane`/`source.tab`), not the focused one. Herdr gives remote terminals no `link.path`, so the handler reads the path from `link.raw` (`rawMdPath` in `links.js`) and resolves `~` and relative paths on that machine against the terminal's folder. A file that isn't there returns `"pass"`, so the OS opener gets it. Line suffixes (`:12`, `#L5`) are dropped: the reader has no jump to line.
- `.md` links stay in the reader (back arrow). Web links open the browser. An nvim button splits nvim below.
- Pure helpers (`mods/xh-md-picker/rank.js`, `mods/xh-reader/links.js`) have Node tests in `tests/`. Run `node --test` from the repo root.

## Review comments

Comment on source lines and send the comments to an agent, one at a time or as a review (like a GitHub PR).

- The header button swaps Rendered and Source mode. Each reader keeps its own mode. A new reader opens in the last mode used (shared `xh-reader.mode`).
- Comments work in Source mode only. The rendered view cannot report what you selected, and source lines map to themselves.
- The source view draws in parts too (`SourcePart`, 10 lines each, more in very long files). Building 1,667 rows in one render took ~220ms, past Herdr's limit. `sourceParts` gives each part a key of everything its rows show (its text, comments, mark, box state). Render compares keys and `syncSource` redraws only the parts that changed, a few per tick. New state that changes a row must go into that key. `flushSource` redraws at once, for handlers that then focus the box.
- Jumping to a comment scrolls to its part, not its exact line (`ScrollHandle` only reaches direct children).
- Click a line number to mark it. Shift-click extends the range. Enter adds the comment to the review, shift-enter breaks the line, cmd-enter sends it now.
- Staged comments show as cards (Edit, Delete). `Review (n)` lists them, jumps to one, sends them all or discards them. They live in the copy's `localStorage`, so hot reloads keep them.
- Target: the first agent in the reader's tab, or one picked from the header chip. Sending uses `hc send`.
- Each comment re-anchors to its quoted lines when its file changes. Before sending, every file is re-read so quotes and context are current. A quote that is gone sends as "outdated".
- `review/review.js` is pure (anchoring, message format) with Node tests in `tests/xh-reader-review.test.mjs`. `review/review-ui.js` holds stateless builders and knows nothing about markdown. A diff viewer could copy `review/`, but its comments would need old/new line numbers.
- Geist Mono draws `###`, `->` and similar runs as ligatures that overlap nearby text, and mods cannot turn ligatures off. Source rows put a zero-width non-joiner between symbols (display only). Typed comments and cards use proportional Geist instead.
- `ScrollHandle.scroll_to_item` scrolls only as far as needed. To land a row near the top, scroll to the end, then back up on the next tick.
- Icons are Lucide (`icons/`, license included).
