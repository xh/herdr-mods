import { test } from "node:test";
import assert from "node:assert/strict";
import { phaseTime, currentSpan } from "../mods/xh-moon/phases.js";

const near = (got, iso, min = 5) =>
  assert.ok(Math.abs(got - new Date(iso)) < min * 60e3, `${got.toISOString()} vs ${iso}`);

test("known new and full moons", () => {
  near(phaseTime(0), "2000-01-06T18:14Z");
  near(phaseTime(309.5), "2025-01-13T22:27Z");
  near(phaseTime(310), "2025-01-29T12:36Z");
  near(phaseTime(311.5), "2025-03-14T06:55Z"); // lunar eclipse
  near(phaseTime(329), "2026-08-12T17:37Z"); // solar eclipse
});

test("currentSpan brackets now", () => {
  const now = new Date("2025-01-20T00:00Z");
  const s = currentSpan(now);
  assert.equal(s.waxing, false);
  near(s.from, "2025-01-13T22:27Z");
  near(s.to, "2025-01-29T12:36Z");
  for (let d = 0; d < 400; d += 0.37) {
    const t = new Date(Date.UTC(2026, 0, 1) + d * 864e5);
    const sp = currentSpan(t);
    assert.ok(sp.from <= t && t < sp.to);
  }
});
