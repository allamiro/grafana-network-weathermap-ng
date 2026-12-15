import { timeTicks } from './timeTicks';

// #450: the link tooltip graph draws its own time axis under Grafana's time
// series panel (TooltipTimeAxis). These are its ticks.
describe('timeTicks', () => {
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const START = Date.UTC(2026, 0, 1);
  const labels = (from: number, to: number, timeZone = 'utc', max?: number) =>
    timeTicks(from, to, timeZone, max).map((t) => t.label);

  test.each([
    ['an hour ending on the hour', START, START + HOUR, ['00:00', '00:30', '01:00']],
    ['an hour starting off the hour', START + 37 * 60_000, START + 97 * 60_000, ['01:00', '01:30']],
    // 5-minute ticks would be four; the next step, 10 minutes, gives two.
    ['fifteen minutes', START, START + 15 * 60_000, ['00:00', '00:10']],
    ['six hours', START, START + 6 * HOUR, ['00:00', '03:00', '06:00']],
    ['a day', START, START + DAY, ['01/01 00:00', '01/01 12:00', '01/02 00:00']],
    ['two days', START - 2 * DAY, START, ['12/30', '12/31', '01/01']],
    // Steps of several days count from 1970, not from the range's start.
    ['a week', START, START + 7 * DAY, ['01/03', '01/07']],
    ['a minute', START, START + 60_000, ['00:00:00', '00:00:30', '00:01:00']],
    ['a second', START + 1000, START + 2000, ['00:00:01.000', '00:00:01.500', '00:00:02.000']],
  ])('%s', (_name, from, to, expected) => {
    expect(labels(from, to)).toEqual(expected);
  });

  test('every tick is inside the range, in order, and no more than asked for', () => {
    for (const span of [1, 7, 999, 1000, 61_000, 3 * HOUR + 1, 5 * DAY, 6.5 * DAY, 40 * DAY, 800 * DAY]) {
      for (const from of [START, START + 123_456, START - 7 * HOUR]) {
        for (const max of [2, 3, 5]) {
          const times = timeTicks(from, from + span, 'utc', max).map((t) => t.time);
          expect(times.length).toBeLessThanOrEqual(max);
          expect(times).toEqual([...times].sort((a, b) => a - b));
          times.forEach((t) => {
            expect(t).toBeGreaterThanOrEqual(from);
            expect(t).toBeLessThanOrEqual(from + span);
          });
        }
      }
    }
  });

  test('a range of an hour or more always has a tick', () => {
    for (const span of [HOUR, 5 * HOUR, DAY, 3 * DAY, 6.5 * DAY, 13 * DAY, 40 * DAY, 800 * DAY]) {
      for (const from of [START, START + 123_456, START - 7 * HOUR]) {
        expect(timeTicks(from, from + span, 'utc').length).toBeGreaterThan(0);
      }
    }
  });

  test("ticks are round on the panel's clock, whatever its offset from UTC", () => {
    // 09:00 to 10:00 in Tokyo; 05:30 to 06:30 in Kolkata, whose hours start
    // on UTC half hours.
    expect(labels(START, START + HOUR, 'Asia/Tokyo')).toEqual(['09:00', '09:30', '10:00']);
    expect(labels(START, START + HOUR, 'Asia/Kolkata')).toEqual(['05:30', '06:00', '06:30']);
    expect(labels(START, START + 6 * HOUR, 'Asia/Kolkata')).toEqual(['06:00', '08:00', '10:00']);
    // Days start at the panel's midnight: 2025-12-31 19:00 in New York.
    expect(labels(START, START + 2 * DAY, 'America/New_York')).toEqual(['01/01', '01/02']);
  });

  test('a range with no length, or backwards, has no ticks', () => {
    expect(timeTicks(START, START, 'utc')).toEqual([]);
    expect(timeTicks(START + 1, START, 'utc')).toEqual([]);
    expect(timeTicks(NaN, START, 'utc')).toEqual([]);
  });
});
