# xh-servers

## What it does

A status bar block for the Hoist dev servers on the focused space's machine: one square per process (Rsbuild, Grails) showing stopped, starting, running, stopping or crashed. A click opens a popup to start, stop and restart the stack, open the app, and manage local library checkouts (`xh-checkouts`). A server started with `xh-server --lan` shows a "LAN" mark, and its URL for a phone in the popup (click to copy). It shares the status as `xh-servers`, so `xh-agents` can show servers under the agent that started them.

## Needs

- Mods: none. Optional: `xh-agents` reads its status.
- Shared keys: writes `xh-servers` (public API: `xh-agents` reads it, and a site's own port-forwarding mod can). It holds `xh-server status --all --json`, plus `machine` (null: this computer), `home` and `folder`.
- Block ids: none. Opens itself as an overlay by name: `xh-servers`.
- Programs, on the focused space's machine: `@xh/hoist-cli`, with `xh-server` and `xh-checkouts` on the login shell's `PATH` or in `~/.local/bin`, and `node` on the login shell's `PATH` (read once per machine through `$SHELL -ilc`, bash or zsh, so nvm works). On this computer, `open` (macOS), `xdg-open` (Linux) or `explorer.exe` (Windows) for the app's URL.

## Works on

macOS, Linux and the Windows app with a remote core. It shows and drives the stacks on the focused space's machine, for the folder of its focused terminal: a remote space's calls run there with `on:`. A local space in the Windows app shows no servers. The app URL opens at `localhost`, so a remote machine's port must be forwarded to this computer, or named in the `hosts` setting. A missing CLI shows "xh-server unavailable". Motion: a pulsing square while a server starts or stops. Checked on macOS, locally and for a Mac reached as an hc machine.

## Layout

A block of its own, in a status row:

```json
{ "id": "xh-servers", "type": "block", "content": { "mod": "xh-servers" }, "size": { "px": 360 } }
```

## Suggested keys

None.

## Settings

`~/.config/herdr-app/user/xh-servers/config.json`, optional:

- `hosts`: the host for each remote machine's app URLs, for example `{ "hosts": { "studio": "studio.example.ts.net" } }`. Default: `localhost`, for forwarded ports.

## Checked on

Herdr 0.1.21.
