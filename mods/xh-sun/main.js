import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, readTextFile, appHome } from "herdr";

// The current stretch of day or night with a bar filled to now. By day: sunrise on the
// left, sunset on the right. By night: sunset on the left, the next sunrise on the right.
// Location: user/xh-sun/location.json ({"lat": 40.7, "lon": -74.0}) if present,
// else an IP lookup, cached for a few hours.
const DIR = "mods/xh-sun";
const LOCATION = "user/xh-sun/location.json";
const IP_URL = "https://ipinfo.io/json";
const LOC_TTL = 6 * 3600e3;

// Sun times, after the SunCalc formulas (Vladimir Agafonkin, BSD).
const RAD = Math.PI / 180, DAY = 864e5, J1970 = 2440588, J2000 = 2451545, J0 = 0.0009;
const OBLIQ = RAD * 23.4397;

function sunTimes(date, lat, lon) {
  const lw = RAD * -lon, phi = RAD * lat;
  const d = date.valueOf() / DAY - 0.5 + J1970 - J2000;
  const n = Math.round(d - J0 - lw / (2 * Math.PI));
  const ds = J0 + lw / (2 * Math.PI) + n;
  const M = RAD * (357.5291 + 0.98560028 * ds);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  const dec = Math.asin(Math.sin(OBLIQ) * Math.sin(L));
  const transit = (a) => J2000 + a + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const cosW = (Math.sin(RAD * -0.833) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
  if (cosW < -1 || cosW > 1) return null; // the sun never sets or never rises
  const w = Math.acos(cosW);
  const noon = transit(ds);
  const set = transit(J0 + (w + lw) / (2 * Math.PI) + n);
  const toDate = (j) => new Date((j + 0.5 - J1970) * DAY);
  return { rise: toDate(noon - (set - noon)), set: toDate(set) };
}

// The stretch of day or night we're in now.
function currentSpan(now, lat, lon) {
  const at = (offset) => {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    d.setHours(12, 0, 0, 0);
    return sunTimes(d, lat, lon);
  };
  const today = at(0);
  if (!today) return null;
  if (now < today.rise) {
    const prev = at(-1);
    return prev && { day: false, rise: today.rise, set: prev.set, from: prev.set, to: today.rise };
  }
  if (now < today.set) return { day: true, rise: today.rise, set: today.set, from: today.rise, to: today.set };
  const next = at(1);
  return next && { day: false, rise: next.rise, set: today.set, from: today.set, to: next.rise };
}

function fmt(date) {
  const h = date.getHours(), m = date.getMinutes();
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h < 12 ? "a" : "p"}`;
}

// The progress bar with a "now" label centered on it. The label's chrome background
// masks the bar behind it, so the label sits on the line.
function nowBar(t, pct, fill, label) {
  return div().relative().flex_1().h_full()
    .child(h_flex().size_full().items_center()
      .child(div().relative().flex_1().h(3).rounded(2).bg(t.border)
        .child(div().absolute().top(0).left(0).h_full().rounded(2).bg(fill).w(pct))))
    .child(h_flex().absolute().top(0).left(0).size_full().justify_center().items_center()
      .child(div().px(5).bg(t.chrome).text_color(t.foreground).child(label)));
}

export default class XhSun extends View {
  init(_props, cx) {
    this.loc = null;
    try { this.loc = JSON.parse(localStorage.getItem("loc") ?? "null"); } catch {}
    this.locate(cx);
    // XH: tick often but redraw only when the clock label changes, so it turns with the minute.
    this.shown = fmt(new Date());
    cx.timer.every(5e3, (cx) => {
      const label = fmt(new Date());
      if (label === this.shown) return;
      this.shown = label;
      if (!this.loc || Date.now() - (this.loc.at ?? 0) > LOC_TTL) this.locate(cx);
      cx.notify();
    });
  }

  locate(cx) {
    cx.spawn(async (cx) => {
      let loc = null;
      try {
        const o = JSON.parse(await readTextFile(`${appHome()}/${LOCATION}`));
        if (Number.isFinite(o.lat) && Number.isFinite(o.lon)) loc = { lat: o.lat, lon: o.lon, fixed: true };
      } catch {}
      if (!loc) {
        try {
          const r = await fetch(IP_URL, { headers: { Accept: "application/json" } });
          const [lat, lon] = String((await r.json())?.loc ?? "").split(",").map(Number);
          if (Number.isFinite(lat) && Number.isFinite(lon)) loc = { lat, lon };
        } catch {}
      }
      if (!loc) return; // keep the last known spot
      this.loc = { ...loc, at: Date.now() };
      try { localStorage.setItem("loc", JSON.stringify(this.loc)); } catch {}
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const root = h_flex().id("root").size_full().px(12).gap(8).items_center()
      .border_t(1).border_color(t.border).text_size(11).text_color(t.muted);
    const span = this.loc && currentSpan(new Date(), this.loc.lat, this.loc.lon);
    if (!span) return root.text_color(t.dim).child(this.loc ? "No sunrise or sunset today" : "Locating…");

    const now = Date.now();
    const frac = Math.min(1, Math.max(0, (now - span.from) / (span.to - span.from)));
    const pct = `${(frac * 100).toFixed(1)}%`;
    const icon = (name, lit) => svg(`${DIR}/${name}.svg`).size(13).flex_none().text_color(lit ? t.accent : t.dim);
    const bar = nowBar(t, pct, span.day ? t.accent : t.muted, fmt(new Date()));
    const [start, end] = span.day ? ["sunrise", "sunset"] : ["sunset", "sunrise"];

    return root
      .child(h_flex().gap(5).items_center().child(icon(start, span.day)).child(fmt(span.from)))
      .child(bar)
      .child(h_flex().gap(5).items_center().child(fmt(span.to)).child(icon(end, span.day)));
  }
}
