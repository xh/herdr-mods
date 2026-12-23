# xh-servers

A status bar block: the current space's Hoist server stack. Data and actions go through `@xh/hoist-cli`'s `xh-server` and `xh-checkouts`, which `cli.js` runs from `~/.local/bin`.

- `cli.js` runs them. Herdr's PATH has no nvm, so one login shell gives the PATH and node, kept on the view. Each call then runs `/usr/bin/env PATH=… node ~/.local/bin/<cmd>`: no shell per poll, and xh-server's runner still finds pnpm.
- It polls `xh-server status --all --json --dir <space folder>` (2s with the popup open or anything starting, else 6s) into shared `xh-servers`. xh-agents reads it too. A failed call, or the old Python script's output, sets `error`, and the bar says "xh-server unavailable".
- Processes are `rsbuild` and `grails`, the CLI's names. No process name means both.
- Squares: dim ring stopped, red after a crash (stopped, a failing exit code, no stop asked for), pulsing starting, green running, pulsing dim stopping.
- Inline: a process that started with any local checkout (status `checkouts`: hoist-react, hoist-core or a companion package) gets a split square, the lower-right half darker (`inline-<size>.svg`, cut to the square's 2px corners). The square's tooltip lists them.
- Checkouts are per app, not per process, and can mix hoist-react, hoist-core and companion packages. So each card has one Checkouts chip ("N checkouts", red if a path is broken), not a per-process toggle. It closes the popup and opens a dialog (`props.checkouts` = the stack's root) that lists the app's `xh-checkouts.local.json` (status `record`):
  - Each checkout has Remove (`xh-checkouts remove`). A checkout a running process didn't start with is marked "at restart".
  - Add hoist-react / Add hoist-core when missing, at the path `defaults` gives (a bare `xh-checkouts set`). Disabled with the reason when there is none. Agents add companion packages: they need a path.
  - When a running process's checkouts differ from the file, the dialog offers Restart, and the popup's Restart becomes the primary button.
  - The dialog polls `status --json --dir <root>` into its own state, not shared, so it keeps the stack when nothing in it runs.
- Pure helpers are in `servers.js`, tested by `tests/xh-servers.test.mjs`.
- LAN: Rsbuild started with `--lan` (status `lanUrls`) gets a "LAN" mark in the bar and a tag with its URL in the popup, for opening the app on a phone. A click copies the URL, and the tooltip lists the machine's other addresses. `lanUrls` in `servers.js` puts Tailscale and self-hosted networks (VM bridges) last. A bare URL redirects to `/app/`. The popup can't turn it on: use `xh-server restart rsbuild --lan`.
- An "Agent login" chip marks Grails started with `--agent-login`. Its tooltip gives the login. The popup can't start one: agents do that.
- An orphan stack (its folder is gone) shows "(folder gone)" and only Stop.
- `square.js` and `servers.js` are master copies. xh-agents holds copies (mods can't import across folders): after editing, copy them to `mods/xh-agents/` and keep `square.js`'s `mods/xh-agents/inline-` path there. A test checks that `servers.js` matches.
- The bar block is 360px wide in the example layout, so "Toolbox ▢ Rsbuild ▢ Grails" plus one other stack fits. A LAN mark plus two others needs about 460px. When they don't fit, the others are cut off, never the current space's stack.
