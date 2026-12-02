// New and full moon times, after Meeus, Astronomical Algorithms ch. 49.
// Main periodic terms only: good to a couple of minutes, plenty for a sidebar bar.
const RAD = Math.PI / 180;
const DAY = 864e5;
const DELTA_T = 70 / 86400; // TT - UT in days, close enough for this century

const NEW_TERMS = [-0.4072, 0.17241, 0.01608, 0.01039, 0.00739, -0.00514, 0.00208];
const FULL_TERMS = [-0.40614, 0.17302, 0.01614, 0.01043, 0.00734, -0.00515, 0.00209];

// k: lunation number since Jan 2000. Integer = new moon, +0.5 = full moon.
export function phaseTime(k) {
  const T = k / 1236.85;
  const T2 = T * T, T3 = T2 * T, T4 = T3 * T;
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
  const E = 1 - 0.002516 * T - 0.0000074 * T2;
  const M = RAD * (2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3);
  const Mp = RAD * (201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4);
  const F = RAD * (160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4);
  const Om = RAD * (124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3);
  const c = Number.isInteger(k) ? NEW_TERMS : FULL_TERMS;
  const sin = Math.sin;
  jde += c[0] * sin(Mp) + c[1] * E * sin(M) + c[2] * sin(2 * Mp) + c[3] * sin(2 * F)
    + c[4] * E * sin(Mp - M) + c[5] * E * sin(Mp + M) + c[6] * E * E * sin(2 * M)
    - 0.00111 * sin(Mp - 2 * F) - 0.00057 * sin(Mp + 2 * F) + 0.00056 * E * sin(2 * Mp + M)
    - 0.00042 * sin(3 * Mp) + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F)
    - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(Om) - 0.00007 * sin(Mp + 2 * M)
    + 0.00004 * sin(2 * Mp - 2 * F) + 0.00004 * sin(3 * M) + 0.00003 * sin(Mp + M - 2 * F)
    + 0.00003 * sin(2 * Mp + 2 * F) - 0.00003 * sin(Mp + M + 2 * F) + 0.00003 * sin(Mp - M + 2 * F)
    - 0.00002 * sin(Mp - M - 2 * F) - 0.00002 * sin(3 * Mp + M) + 0.00002 * sin(4 * Mp);
  return new Date((jde - DELTA_T - 2440587.5) * DAY);
}

// The half-lunation we're in now: waxing (new -> full) or waning (full -> new).
export function currentSpan(now) {
  const t = now.valueOf();
  let k = Math.floor((t / DAY + 2440587.5 - 2451550.09766) / 29.530588861 * 2) / 2 - 1;
  let from = phaseTime(k), to = phaseTime(k + 0.5);
  while (to.valueOf() <= t) {
    k += 0.5;
    from = to;
    to = phaseTime(k + 0.5);
  }
  return { waxing: Number.isInteger(k), from, to };
}
