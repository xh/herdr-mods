import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme } from "herdr";
import { currentSpan } from "./phases.js";

// Companion to xh-sun: the current half of the lunar cycle with a bar filled to now.
// Waxing: new moon on the left, full moon on the right. Waning: the reverse.
// Phases are global moments, so no location is needed.
const DIR = "mods/xh-moon";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmt(date) {
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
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

export default class XhMoon extends View {
  init(_props, cx) {
    // XH: the bar moves a pixel every hour or two, so redraw every 10 minutes,
    // or sooner when the date label turns over at midnight.
    this.shown = fmt(new Date());
    this.at = Date.now();
    cx.timer.every(60e3, (cx) => {
      const label = fmt(new Date());
      if (label === this.shown && Date.now() - this.at < 10 * 60e3) return;
      this.shown = label;
      this.at = Date.now();
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const span = currentSpan(new Date());
    const now = Date.now();
    const frac = Math.min(1, Math.max(0, (now - span.from) / (span.to - span.from)));
    const pct = `${(frac * 100).toFixed(1)}%`;
    const icon = (name) => svg(`${DIR}/${name}.svg`).size(13).flex_none().text_color(span.waxing ? t.ansi4 : t.dim);
    const bar = nowBar(t, pct, span.waxing ? t.ansi4 : t.muted, fmt(new Date()));
    const [start, end] = span.waxing ? ["new-moon", "full-moon"] : ["full-moon", "new-moon"];

    return h_flex().id("root").size_full().px(12).gap(8).items_center()
      .border_t(1).border_color(t.border).text_size(11).text_color(t.muted)
      .child(h_flex().gap(5).items_center().child(icon(start)).child(fmt(span.from)))
      .child(bar)
      .child(h_flex().gap(5).items_center().child(fmt(span.to)).child(icon(end)));
  }
}
