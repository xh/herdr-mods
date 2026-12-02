# xh-servers

## What it does

A status bar block for the current space's Hoist dev servers: one square per process (Rsbuild, Grails) showing stopped, starting, running, stopping or crashed. A click opens a popup to start, stop and restart the stack, open the app, and manage local library checkouts (`xh-checkouts`). It shares the status as `xh-servers`, so `xh-agents` can show servers under the agent that started them.

## Needs

- Mods: none. Optional: `xh-agents` reads its status.
- Shared keys: writes `xh-servers` (public API: `xh-agents` reads it).
- Block ids: none. Opens itself as an overlay by name: `xh-servers`.
- Programs: `@xh/hoist-cli`, with `xh-server` and `xh-checkouts` linked into `~/.local/bin`. `zsh` with `node` on its login shell's `PATH` (read once, so nvm works). `open` for the app's URL.

## Works on

macOS and Linux. Local-only by design: Hoist dev servers run on the computer that runs the app, so every call runs here without `on:`. It needs `zsh`, and the app's URL button uses `open` (macOS; elsewhere the click does nothing). A missing CLI shows "xh-server unavailable". Motion: a pulsing square while a server starts or stops. From a code audit; only macOS has been run so far.

## Layout

A block of its own, in a status row:

```json
{ "id": "xh-servers", "type": "block", "content": { "mod": "xh-servers" }, "size": { "px": 360 } }
```

## Suggested keys

None.

## Settings

None.

## Checked on

Herdr 0.1.18.
