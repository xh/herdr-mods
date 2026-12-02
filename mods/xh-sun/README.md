# xh-sun

## What it does

A thin sidebar bar for the current stretch of day or night, filled to now. By day it runs from sunrise to sunset, by night from sunset to the next sunrise. Sun times are computed locally (after SunCalc).

## Needs

- Mods: none.
- Shared keys: none.
- Block ids: none.
- Programs: none. Without a location file it looks up your location by IP at `https://ipinfo.io/json`, at most every 6 hours.

## Works on

macOS, Linux, Windows app with remote core. The IP lookup uses `fetch`. If it fails (offline, or TLS interception on a locked-down desktop) the bar keeps the last known spot, or says "Locating…": set `user/xh-sun/location.json` there. From a code audit; only macOS has been run so far.

## Layout

A block of its own, 28px high: `{ "id": "sun", "type": "block", "content": { "mod": "xh-sun" }, "size": { "px": 28 }, "min": 28, "max": 28 }`.

## Suggested keys

None.

## Settings

`~/.config/herdr-app/user/xh-sun/location.json`, optional: `{ "lat": 40.7, "lon": -74.0 }`. Default: the IP lookup above, kept in the mod's localStorage. Until a location is known the bar says "Locating…".

## Checked on

Herdr 0.1.18.
