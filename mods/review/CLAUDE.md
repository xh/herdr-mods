# review

Code review panel. John Haynes wrote it (`haynesjm42/herdr-mods`, `review/mods/review`, commit `e43c459`). It is developed here now: changes land in this repo, not upstream.

## Changes from upstream

- `main.js`: the key hints say `cmd-shift-r` (upstream `alt-shift-r`), to match the suggested keys.
- Files mode on big repos: upstream stalled on "Loading…" in a repo of 4,500 files (mostly icon SVGs). Herdr kills a JS run past ~50-70ms (measured with `herdr-app check`), which skips `refresh`'s finally. The main culprit was `this.tabPick()` called inside `files.find`/`findIndex`: it reads `spaces()` from Herdr, once per file. `refresh` now reads the pick once. The sort, list compare and tree also got cheaper: `filelist.js` (pure, tested) holds them, `refresh` pauses (`cx.timer.after(0)`) between steps, `treeOf` reuses the built tree and only walks open folders, and `countWidths` runs once per list.
- Rule for this mod: never call a Herdr data function (`spaces()`, `panes()`, `shared()`, `tabPick()`, `activeTab()`) inside a per-file loop.
- Folder watch filter: on macOS the watch also reports git-ignored files, and Herdr writes its state files into its own home repo, so upstream refreshed about once a second there. `watch` now runs `worthRefresh`: `watchfilter.js` (pure, tested) skips `.git/objects`, `.git/logs` and lock files, and asks `git check-ignore` about the rest. A refresh happens only if some path isn't ignored. The 10s timer still refreshes regardless.
- File and folder order ignores case. Upstream used `localeCompare`, which in Herdr's QuickJS is plain code point order, so capitalized names came first.
- Tree keys: the cursor moves over folders too (`cursorDir`), so `j`/`k` reach closed folders. `l`/right opens a folder or steps into it, `h`/left closes it or goes to the parent, space/enter toggles it. Logic in `filelist.js` `treeMove` (tested). The list scrolls to keep the cursor in view. Upstream moved only between visible files and had no key to close a folder.
- Show ignored files (Files mode, `i` or the Files header menu, shared `review.ignored`): `git ls-files --others --ignored --exclude-standard --directory` lists an ignored folder as one entry without descending (a mid-size app repo: 56 entries, ~30ms). Opening an ignored folder lists one level with `ls -1ApL`, capped at 500 entries plus a "… N more" row (`parseListing`), kept in `ignoredKids` until the repo changes. Ignored rows are dimmed. Changes inside ignored folders don't wake the watch; the 10s timer picks them up.
- Long file lists: building ~1000 plain rows hits Herdr's time limit (measured: 500 rows ~20-30ms, 1000 ~45-50ms, 2500 killed). Past `PLAIN_FILES` (300) visible rows the list is a `v_virtual_list`, which builds only the rows on screen. Its rows can't hold handlers, so clicks go through `on_item_click` (`listClick`), there is no row hover, and the comment-count button only works in the plain list.
- Open in Neovim: `e` or the pencil icon in the diff header runs `terminal.open` with `nvim +<line> <file>`, in a split right of the focused pane, starting in the repo root. The line is the hovered diff line, else the first change.
- Unpushed scope (`p`): committed changes only, from `merge-base @{u} HEAD` to HEAD's hash. With no upstream it counts from `base()`, as Branch does, and the status bar shows "vs" that ref. With `to` set, uncommitted edits and untracked files stay out. A repo with no remote shows a message instead. Per-commit diffs (click a commit row) were discussed and left for later.
- Buttons: Send and Delete (diff header and comment dialog) use the XH tinted wash, not upstream's white fill. Send is accent, Delete is red (`ansi1`), since the XH theme's `blocked` is orange.
- Comment box (`note.js`): upstream gave the textarea no row count, so the state thought it was one row tall while the layout drew it at `min_h(52)`, and the typed line was clipped. It now auto-grows 3 to 8 rows, with padding and border on a wrapper div so the textarea's bounds are just its rows. The popup fits its content: `compose` passes height 340 as room for 8 rows. `xh-reader`'s comment box uses the same wrapper.
- Markdown frontmatter: marked has no support for it and read it as text under a setext heading (large colored text). `mdmodel.js` `parse` splits it off (`splitFrontmatter`, tested) and puts a `frontmatter` token first, which `markdown.js` draws as a small key/value box. Top-level keys only, not a YAML parser. `xh-reader/md/` copies these files: `cp` them after a change.
- Long markdown docs: Herdr kills a JS run that takes too long, with no error (a render survives 40ms, not 80ms), so an 82KB README never rendered. Three parts to the fix, shared with `xh-reader`:
  - `mdmodel.js` makes marked's block rules sticky, because Herdr's JS engine retries a failed `^` pattern at every later position. `parseSteps` is `parse` as a generator. It cuts the text before headings and asks marked whether each cut fell inside a fence or HTML block. Output matched stock marked on 12,000 local `.md` files.
  - `parseInRuns` (`markdown.js`) runs it in ~10ms runs. `chunks` groups the tokens into parts of ~3000 source characters, and cuts longer lists and tables between items or rows.
  - `MarkdownParts` draws one `MarkdownView` per part, fed one per tick outside render. Parts overlap to hide their padding. Code blocks over 100 lines draw without highlighting.
- A reload of the same markdown file keeps the rendered doc up until the new text is parsed (`mdKey`), and an unchanged text isn't parsed again.
- `mod.json`: `place` is `none` (upstream `right`), so Herdr does not auto-dock a second copy. The block is placed by hand in the layout (see `examples/layouts/xh.json`): id `review`, last child of `work-body`, 900px, hidden by default.

## Notes

- Open or closed is remembered per space by `xh-tabs` (`syncPerSpace`, localStorage `reviews`). A space never seen opens it closed. When the user opens it, `xh-tabs` also runs `review.focus`, so its keys work at once.
- Suggested keys: `cmd-r` toggles the `review` block, `cmd-shift-r` sends comments to the tab's agent. The toggle and the `q` key need the block id `review`.
- Folder icons use the font "Symbols Nerd Font", which a machine may not have.
- With no projects mod, `~/.local/state/herdr-project` is absent and the panel follows the space folder.
- Tests: upstream wrote most of them for `bun:test`. `testing.js` gives them the same `describe`/`test`/`expect` on `node:test`, so `node --test` from the repo root runs them all. Add matchers there as tests need them.
