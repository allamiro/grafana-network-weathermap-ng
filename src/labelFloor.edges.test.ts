// Minimum Label Size (#545), at its edges: a map or panel with a side that is
// not positive, and a floor of 0 (off). Written from the survivors of mutation
// testing (stryker.config.mjs): each case is one a changed > let through.
import { flooredFont, mapScale } from './labelFloor';

describe('mapScale: a map with no height, or a panel of negative size, has no scale', () => {
  test.each([
    // A viewBox 0 high fits any panel's height infinitely often: not a scale.
    [{ width: 600, height: 0 }, 1, { width: 400, height: 400 }],
    [{ width: 600, height: -600 }, 1, { width: 400, height: 400 }],
    // A panel measured as negative (a hand-edited or collapsed layout).
    [{ width: 600, height: 600 }, 1, { width: -400, height: 400 }],
    [{ width: 600, height: 600 }, 1, { width: 400, height: -400 }],
  ])('view %p zoom %p panel %p gives 0', (view, zoom, panel) => {
    expect(mapScale(view, zoom, panel)).toBe(0);
  });
});

describe('flooredFont with no floor (0): every size is left exactly as it is', () => {
  test('a negative size from a hand-edited map too: off means off', () => {
    expect(flooredFont(-5, 0)).toBe(-5);
    expect(flooredFont(0, 0)).toBe(0);
  });
});
