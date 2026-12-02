import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { SIGNS, READINGS, DO, DONT } from "./lines.js";

// A small oracle. It shows the moon's sign and phase, computed locally, and one reading.
// The reading changes twice a day (6am and 6pm) and follows the element of the moon's sign.
// Click to turn it over: a short Do / Don't list for the same reading.
const DIR = "mods/xh-oracle";
const SERIF = "Cochin";
const PHASES = [
  "New", "Waxing crescent", "First quarter", "Waxing gibbous",
  "Full", "Waning gibbous", "Last quarter", "Waning crescent",
];
const RAD = Math.PI / 180, DAY = 864e5;
// XH: New, quarters and Full name only the day of the event (about 12 hours either side),
// as almanacs and Co-Star do. Every other day is a crescent or gibbous.
const EXACT = 6; // degrees of moon age, about 12 hours
const norm = (deg) => ((deg % 360) + 360) % 360;

// Low-precision sun and moon longitudes (tropical, degrees). Good to about half a degree.
function moon(date) {
  const d = date.valueOf() / DAY - 10957.5; // days since J2000
  const Ms = RAD * (357.5291 + 0.98560028 * d);
  const sun = 280.4662 + 0.98564736 * d
    + 1.9148 * Math.sin(Ms) + 0.02 * Math.sin(2 * Ms);
  const Mm = RAD * (134.963 + 13.064993 * d);
  const D = RAD * (297.85 + 12.190749 * d);
  const lon = 218.316 + 13.176396 * d
    + 6.289 * Math.sin(Mm) + 1.274 * Math.sin(2 * D - Mm)
    + 0.658 * Math.sin(2 * D) - 0.186 * Math.sin(Ms);
  const age = norm(lon - sun); // 0 new, 180 full
  const q = Math.round(age / 90);
  const phase = Math.abs(age - q * 90) < EXACT ? (q % 4) * 2 : Math.floor(age / 90) * 2 + 1;
  return {
    sign: Math.floor(norm(lon) / 30),
    phase,
    lit: Math.round((1 - Math.cos(RAD * age)) * 50),
  };
}

// Seeded shuffle (mulberry32), so a reading is stable for its period.
function shuffled(list, seed) {
  let a = (seed * 2654435761) >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function reading(now) {
  const m = moon(now);
  // Period: two per local day, turning over at 6am and 6pm.
  const local = now.valueOf() - now.getTimezoneOffset() * 60e3;
  const period = Math.floor((local - DAY / 4) / (DAY / 2));
  const pool = READINGS[m.sign % 4];
  // Walk a fresh shuffle of the pool each cycle, so nothing repeats inside a cycle.
  const text = shuffled(pool, Math.floor(period / pool.length))[period % pool.length];
  return {
    ...m, period, text,
    dos: shuffled(DO, period).slice(0, 3),
    donts: shuffled(DONT, period + 7919).slice(0, 3),
  };
}

export default class XhOracle extends View {
  init(_props, cx) {
    this.size = null;
    this.flipped = false;
    this.now = reading(new Date());
    cx.timer.every(60e3, (cx) => {
      const next = reading(new Date());
      const a = this.now;
      if (next.period === a.period && next.sign === a.sign && next.phase === a.phase && next.lit === a.lit) return;
      if (next.period !== a.period) this.flipped = false;
      this.now = next;
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const r = this.now, flipped = this.flipped;
    const root = div().id("root").size_full().relative().overflow_hidden()
      .border_t(1).border_color(t.border).cursor_pointer()
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .on_click((_e, cx) => { this.flipped = !this.flipped; cx.notify(); });
    const moonIcon = (px) => svg(`${DIR}/moon-${r.phase}.svg`).size(px).flex_none().text_color(t.muted);

    // Folded sidebar: just the moon.
    if (this.size && this.size.width < 160) {
      return root.flex().items_center().justify_center().child(moonIcon(16));
    }

    const label = (text) => div().text_size(10).text_color(t.dim).child(text.toUpperCase());
    const header = h_flex().gap(6).items_center().justify_center()
      .child(moonIcon(11))
      .child(label(`Moon in ${SIGNS[r.sign]} · ${PHASES[r.phase]}`));
    // Both faces stay in the tree so the opacity change can cross-fade.
    const face = (id, shown, body, link) => v_flex().id(id).absolute().top(0).left(0).size_full()
      .px(12).pt(8).pb(7).items_center().justify_between()
      .opacity(shown ? 1 : 0).transition("opacity", { duration: 320, easing: "ease-in-out" })
      .child(body)
      .child(div().text_size(9).text_color(t.dim).underline().child(link));

    // Front: the moon line, then the reading (two lines at most).
    const glance = v_flex().w_full().flex_1().items_center()
      .child(header)
      .child(v_flex().w_full().flex_1().justify_center()
        .child(div().w_full().text_center().font_family(SERIF).text_size(18).line_height("22px")
          .text_color(t.foreground).child(r.text)));

    // Back: two short lists.
    const column = (title, items) => v_flex().flex_1().items_center()
      .child(div().text_size(10).text_color(t.dim).pb(3).child(title.toUpperCase()))
      .children(items.map((item) =>
        div().font_family(SERIF).text_size(14).line_height("17px").text_color(t.foreground).child(item)));
    const lists = h_flex().w_full().flex_1().items_start()
      .child(column("Do", r.dos)).child(column("Don't", r.donts));

    return root
      .child(face("glance", !flipped, glance, "DO / DON'T"))
      .child(face("lists", flipped, lists, "THE READING"));
  }
}
