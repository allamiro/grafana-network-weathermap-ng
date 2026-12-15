import { dateTimeFormat, dateTimeForTimeZone } from '@grafana/data';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// The steps a time axis counts in. No step is more than 2.5 times the one
// before, so a range too crowded at one step still has a tick at the next.
const STEPS = [
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500],
  ...[1, 2, 5, 10, 15, 30].map((n) => n * SECOND),
  ...[1, 2, 5, 10, 15, 30].map((n) => n * MINUTE),
  ...[1, 2, 3, 6, 12].map((n) => n * HOUR),
  ...[1, 2, 4, 7, 14, 28].map((n) => n * DAY),
];

// How far the panel's clock is ahead of UTC at an instant, in ms.
const offsetAt = (timeZone: string | undefined, time: number) => {
  const minutes = dateTimeForTimeZone(timeZone, time).utcOffset();
  return Number.isFinite(minutes) ? minutes * MINUTE : 0;
};

// The instant the panel's clock shows `wall` (a time written as if it were
// UTC). The clock's offset is looked up at the instant itself: daylight
// saving may have changed it since `guess`, the offset somewhere nearby.
const instantOf = (wall: number, timeZone: string | undefined, guess: number) =>
  wall - offsetAt(timeZone, wall - offsetAt(timeZone, wall - guess));

export interface TimeTick {
  time: number;
  label: string;
}

/**
 * The ticks of the link tooltip graph's time axis (#450): at most `max` round
 * times inside the range, in the panel's time zone, at the finest step that
 * gives no more. An hour ending on the hour gets 00:00, 00:30 and 01:00, as
 * Grafana's own axis would. Each label says as much as its step needs:
 * milliseconds under a second, seconds under a minute, the date once the
 * range is a day or longer. A range with no length has no ticks. Across a
 * daylight saving change a day's tick is still its midnight.
 */
export function timeTicks(from: number, to: number, timeZone: string | undefined, max = 3): TimeTick[] {
  const span = to - from;
  if (!Number.isFinite(span) || span <= 0) {
    return [];
  }
  // Round times are round on the panel's clock, not in UTC: 05:30 zones too.
  const offset = offsetAt(timeZone, from);
  let step = 0;
  let times: number[] = [];
  for (let i = 0; ; i++) {
    step = i < STEPS.length ? STEPS[i] : STEPS[STEPS.length - 1] * 2 ** (i - STEPS.length + 1);
    // More than max ticks whatever the range starts on: not worth listing.
    if (span / step >= max + 1) {
      continue;
    }
    times = [];
    // Ticks more than an hour apart are counted on the panel's clock, so
    // each stays on its round hour or its midnight when daylight saving
    // changes the clock inside the range. Closer ticks are evenly spaced:
    // the clock moves by an hour, so they stay round as well.
    const onTheClock = step > HOUR;
    for (let wall = Math.ceil((from + offset) / step) * step; ; wall += step) {
      const t = onTheClock ? instantOf(wall, timeZone, offset) : wall - offset;
      // Also ends on a time that is not a number.
      if (!(t <= to)) {
        break;
      }
      if (t >= from && (times.length === 0 || t > times[times.length - 1])) {
        times.push(t);
      }
    }
    if (times.length <= max) {
      break;
    }
  }
  const format =
    step < SECOND
      ? 'HH:mm:ss.SSS'
      : step < MINUTE
        ? 'HH:mm:ss'
        : step >= DAY
          ? 'MM/DD'
          : span >= DAY
            ? 'MM/DD HH:mm'
            : 'HH:mm';
  return times.map((time) => ({ time, label: dateTimeFormat(time, { timeZone, format }) }));
}
