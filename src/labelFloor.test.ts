// Minimum Label Size (#545): the scale math, without a panel.
import { FLOOR_STEP, flooredFont, labelFloor, mapScale, MIN_LABEL_SIZE_MAX, minLabelSize } from './labelFloor';

describe('minLabelSize: the saved setting as screen pixels, 0 when off', () => {
  test.each([
    [undefined, 0],
    [null, 0],
    [0, 0],
    [-3, 0],
    [NaN, 0],
    [Infinity, 0],
    ['9', 0],
    [{}, 0],
    [9, 9],
    [10.5, 10.5],
    [MIN_LABEL_SIZE_MAX, MIN_LABEL_SIZE_MAX],
    [200, MIN_LABEL_SIZE_MAX],
  ])('%p reads as %p', (setting, px) => {
    expect(minLabelSize(setting)).toBe(px);
  });
});

describe('mapScale: screen pixels per map unit, as the svg fits its viewBox', () => {
  test('the #720 case: a 600 x 600 map in a default 12 x 8 panel is drawn at 0.4', () => {
    // 238 px is the default panel's map height on Grafana 12.4 (#720).
    expect(mapScale({ width: 600, height: 600 }, 1, { width: 532, height: 238 })).toBeCloseTo(238 / 600, 9);
  });

  test('the narrower side of the fit wins', () => {
    expect(mapScale({ width: 600, height: 600 }, 1, { width: 400, height: 1000 })).toBeCloseTo(400 / 600, 9);
    expect(mapScale({ width: 600, height: 300 }, 1, { width: 1200, height: 300 })).toBe(1);
  });

  test('zooming out (a zoom above 1 shows more map) shrinks it, zooming in grows it', () => {
    expect(mapScale({ width: 500, height: 500 }, 2, { width: 500, height: 500 })).toBe(0.5);
    expect(mapScale({ width: 500, height: 500 }, 0.5, { width: 500, height: 500 })).toBe(2);
  });

  test.each([
    [{ width: 0, height: 600 }, 1, { width: 400, height: 400 }],
    [{ width: 600, height: 600 }, 0, { width: 400, height: 400 }],
    [{ width: 600, height: 600 }, 1, { width: 0, height: 400 }],
    [{ width: 600, height: 600 }, 1, { width: 400, height: 0 }],
    [{ width: NaN, height: 600 }, 1, { width: 400, height: 400 }],
  ])('a size that is not positive gives 0 (unknown): view %p zoom %p panel %p', (view, zoom, panel) => {
    expect(mapScale(view, zoom, panel)).toBe(0);
  });
});

describe('labelFloor: the smallest font, in map units, a label is drawn in', () => {
  test('off, or with no known scale, there is no floor', () => {
    expect(labelFloor(0, 0.4)).toBe(0);
    expect(labelFloor(9, 0)).toBe(0);
    expect(labelFloor(9, NaN)).toBe(0);
    expect(labelFloor(9, Infinity)).toBe(0);
  });

  test('the font drawn the minimum on screen, rounded up to a step', () => {
    // 9 px at 0.4 is 22.5 units exactly: on a step, kept.
    expect(labelFloor(9, 0.4)).toBe(22.5);
    // 9 / 0.397 = 22.67: up to 22.75.
    expect(labelFloor(9, 0.397)).toBe(22.75);
    expect(labelFloor(10, 1)).toBe(10);
  });

  test.each([0.13, 0.21, 0.333, 0.4, 0.52, 0.77, 0.9, 1, 1.082, 1.4, 2.7])(
    'at scale %p a floored label is on screen at least the minimum, and less than one step above it',
    (scale) => {
      for (const px of [6, 8, 9, 10, 12, 16]) {
        const font = labelFloor(px, scale);
        expect(font * scale).toBeGreaterThanOrEqual(px - 1e-9);
        expect(font * scale).toBeLessThan(px + FLOOR_STEP * scale);
        // Whole steps, so a resize changes it only every few percent.
        expect(Number.isInteger(font / FLOOR_STEP)).toBe(true);
      }
    }
  );

  test('a quotient one rounding error off a step stays on that step', () => {
    // 9 / 0.3 is 30.000000000000004 in floating point.
    expect(labelFloor(9, 0.3)).toBe(30);
  });
});

describe('flooredFont: a label is drawn at its own size or the floor, whichever is larger', () => {
  test('a floor below or at the font changes nothing', () => {
    expect(flooredFont(10, 0)).toBe(10);
    expect(flooredFont(10, 9.75)).toBe(10);
    expect(flooredFont(10, 10)).toBe(10);
  });

  test('a floor above the font is used', () => {
    expect(flooredFont(10, 22.5)).toBe(22.5);
    expect(flooredFont(7, 8.5)).toBe(8.5);
  });

  test('a font that is not a number is left for the renderer, as before', () => {
    expect(flooredFont(undefined as unknown as number, 22.5)).toBeUndefined();
    expect(flooredFont('12' as unknown as number, 22.5)).toBe('12');
  });

  test('no change at any scale where the labels already meet the minimum', () => {
    // Node labels 10, link labels 7, minimum 9: node labels meet it from
    // scale 0.9 up, link labels from 9 / 7 up.
    for (let scale = 0.9; scale <= 3; scale += 0.01) {
      expect(flooredFont(10, labelFloor(9, scale))).toBe(10);
    }
    for (let scale = 9 / 7; scale <= 3; scale += 0.01) {
      expect(flooredFont(7, labelFloor(9, scale))).toBe(7);
    }
    // And just below, they grow.
    expect(flooredFont(10, labelFloor(9, 0.89))).toBeGreaterThan(10);
    expect(flooredFont(7, labelFloor(9, 9 / 7 - 0.01))).toBeGreaterThan(7);
  });
});
