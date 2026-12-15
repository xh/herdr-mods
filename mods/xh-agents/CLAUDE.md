# xh-agents

Clone of the shipped `agents` mod. The agents list in the sidebar.

## What it does

- Header buttons, left to right:
  - Expand/collapse all. If any group is open, folds every group. If all are folded, opens everything, sub-trees too.
  - Activity (pulse line): hides idle agents (shared `xh-agents.activeOnly`). Pinned agents stay.
  - Monitor: shows only this computer's agents (shared `xh-agents.localOnly`). An agent whose address has a machine prefix (`laptop/t4`) is remote. Pinned remote agents hide too.
  - Sort: each click moves to the next of three sorts: Priority, Grouped by space, Grouped by stack (shared `agents.sort`: `priority`, `grouped`, `stacks`).
- No program icons: built for Claude Code, where an icon per row adds nothing.
- Tree lines: rows hang from their group header, and sub-terminals hang from their row. `treeCol` draws one column per depth. Tees and pass-throughs span the full row so lines join across rows.
- Space headers (grouped view) show the space's icon in its color, else its letter on a tile of that color. Small, and the label stays dim. Colors come from shared `space.colors` (set by xh-spaces), icons from shared `xh.spaceIcons`.
- Agent rows have two lines (`ROW2_H` 44) in every sort, built by shared `topLine`/`secondLine` helpers. The branch is always visible, on its own line, so a long auto-generated session name can't push it out.
  - Top: a 13px lead icon, the label, then fold, time and status. Second line: 11.5px and dim, indented to the label (`pl(19)`).
  - Priority and pinned rows: the lead is the space's mark and the label is the space as breadcrumbs (`repo › worktree` for a worktree space, repo muted, name in foreground). Second line: the session, then the branch, kept up to 150px while the session truncates. When the two read the same, one label carries both icons.
  - Grouped rows: the space is the header above. The lead is the session icon (dim) and the label is the session in foreground. Second line: the branch.
  - A grouped row with no branch (not in a git repo) stays one line (`ROW_H` 27).
  - Sub-terminals hang from the lead icon by a stub line drawn under it.
- Worktree spaces wear their repo's mark: icon by the main checkout's space name (else the repo folder name), color from `space.colors`, where xh-spaces gives a worktree its main checkout's color. Repo facts come from xh-spaces' shared `xh.spaceRepos`. Grouped headers use the same mark and breadcrumbs.
- The session is the same string in every sort: a named tab or the agent's title, else the program's name. Its icon is `session.svg` (Claude Code mark, copied from Herdr's `icons/claude.svg`). The branch's is `branch.svg` (Lucide).
- The branch always shows, even when it matches the space's name.
- Secondary labels clip (`overflow_x_hidden`), so a label squeezed to nothing hides its icon too.
- Row labels truncate. In breadcrumbs the repo part is capped at 120px with a tiny shrink weight, so past that cap the worktree name gives way first.
- Row heights: `ROW2_H` (44) for agents, `ROW_H` (27) for a one-line grouped row, `SUB_H` (23) for sub-terminals.

## Grouped by stack

- Why: a stack is often one work item. This sort answers "what is cooking on each stack". Priority stays the inbox.
- A stack is a set of spaces on one machine (`stacks.js`, pure, tested by `tests/xh-agents-stacks.test.mjs`). Its name and lead come from the `xh.stack*` labels on live terminals, which `xh-worktree`'s stack driver sets. Its spaces are the tagged terminals' spaces, plus any linked worktree space there on the branch named for the stack. So an agent started by hand in a member worktree counts as working on the stack.
- When the last tagged tab closes, the stack goes and its worktrees' agents move to Unstacked.
- Order: the lead's space first, then by repo name. In a space, the tagged agent comes first. No space level under a stack: it adds nothing, since a member space is one repo.
- Rows: the space's mark and repo, a star on the lead, and the session below. No branch: it is the stack's name.
- "Unstacked" is a foldable section over the other spaces' groups, which look as in Grouped by space. With no stacks, the section header is left out.
- "Active only" applies here too, so a quiet stack shows in part or not at all.
- Right-click a stack header for `xh-menu`'s `stack` menu: add a repo, tear down. It is a menu on purpose: opening the teardown dialog straight from a right-click felt wrong.

## Sub-terminal rows

- A status square instead of a program icon: green running, red failed, dim ended.
- Names are 11.5px Geist Mono in the dim color, matching the session and branch line. The focused one is in foreground.
- `square.js` and `servers.js` are copies of the xh-servers files. Herdr blocks imports from outside a mod's folder, even via symlink. Edit the xh-servers files, then copy them over. `square.js` differs in one line: it draws `inline-<size>.svg` from this folder, so xh-agents works without xh-servers installed.

## Hoist server rows

- Hoist dev servers hang under the agent that started them, after its sub-terminals. They come from xh-servers' shared `xh-servers` status: each server's `owner` is that agent's hc terminal (`XH_SERVER_OWNER`, which the shell sets from `HC_TERMINAL_ID`: see the README). An owner that is not in the tree (ended, or another machine's) shows nothing here. The status bar still shows the server.
- A row shows only while the server is up, or after a crash (red square, `exit N`). Name: `<app>-<rsbuild|grails>-<port>`, and `(inline)` when it runs against any local checkout.
- A click opens the server's live log in a peek: a hidden hc terminal named `xh-log-<name>` that runs `xh-server logs <proc> -f`. A second click reuses it. It follows the log across restarts.
- Servers never raise the agent's urgency.
