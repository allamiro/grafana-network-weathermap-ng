// Where a link's line turns (turnsOf, #722), at its edges: a line away from
// the room's top-left corner, a point given twice below the top edge, and a
// line that doubles back straight up or down. Written from the survivors of
// mutation testing (stryker.config.mjs): each case is one a changed - or *
// let through.
import { turnsOf } from './legendContent';

describe('turnsOf away from the top-left corner of the room', () => {
  test('a line that runs straight through a waypoint turns nowhere', () => {
    expect(
      turnsOf([
        { x: 100, y: 100 },
        { x: 150, y: 125 },
        { x: 200, y: 150 },
      ])
    ).toEqual([]);
  });

  test('a point given twice below the top edge is one turn', () => {
    expect(
      turnsOf([
        { x: 200, y: 100 },
        { x: 300, y: 100 },
        { x: 300, y: 100 },
        { x: 300, y: 160 },
      ])
    ).toEqual([{ x: 300, y: 100 }]);
  });
});

test('a line that doubles back straight up or down turns there', () => {
  expect(
    turnsOf([
      { x: 0, y: 0 },
      { x: 0, y: 100 },
      { x: 0, y: 40 },
    ])
  ).toEqual([{ x: 0, y: 100 }]);
  expect(
    turnsOf([
      { x: 60, y: 200 },
      { x: 60, y: 50 },
      { x: 60, y: 120 },
    ])
  ).toEqual([{ x: 60, y: 50 }]);
});
