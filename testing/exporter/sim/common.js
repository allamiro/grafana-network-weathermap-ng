'use strict';

// Shared timing helpers. Times are Unix milliseconds (Go's UnixMilli), and
// durations milliseconds; ratios of durations come out the same as Go's
// ratios of nanosecond counts, because both are exact in a float64. Where Go
// scales a duration by a fraction first, ns() gives its nanosecond count.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

// diurnal maps wall-clock time onto a compressed "day" so a full peak/trough
// cycle is visible within a dashboard hour: value in [0.6, 1.4].
// ns converts milliseconds to the nanosecond count of a Go time.Duration.
const ns = (ms) => ms * 1e6;

function diurnal(gm, nowMs) {
  const dayPeriod = 40 * MINUTE;
  const phase = (nowMs % dayPeriod) / dayPeriod;
  return 1 + 0.4 * gm.sin(2 * Math.PI * phase);
}

function inWindow(nowMs, period, width) {
  return nowMs % period < width;
}

// interpDay reads a 24-entry day profile at a fractional hour.
function interpDay(profile, h) {
  const i = Math.floor(h) % 24;
  const f = h - Math.floor(h);
  return profile[i] * (1 - f) + profile[(i + 1) % 24] * f;
}

module.exports = { SECOND, MINUTE, HOUR, ns, diurnal, inWindow, interpDay };
