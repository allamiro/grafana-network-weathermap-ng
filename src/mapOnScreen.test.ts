import { mapOnScreen } from 'mapOnScreen';

// A map point on screen, and back.
const toScreen = (m: NonNullable<ReturnType<typeof mapOnScreen>>, p: { x: number; y: number }) => ({
  x: m.e + m.a * p.x,
  y: m.f + m.d * p.y,
});

describe('mapOnScreen', () => {
  const none = { x: 0, y: 0 };

  test('a map the shape of the svg fills it, one CSS pixel per map unit', () => {
    const m = mapOnScreen(
      { left: 40, top: 30, width: 600, height: 400 },
      { width: 600, height: 400 },
      { width: 600, height: 400 },
      none
    );
    expect(m).toEqual({ a: 1, d: 1, e: 40, f: 30 });
  });

  test('a map taller than the svg is fitted by its height and centred across', () => {
    // 600 × 600 in a 600 × 400 svg: 2/3 px per unit, 100 px left free each side.
    const m = mapOnScreen(
      { left: 40, top: 30, width: 600, height: 400 },
      { width: 600, height: 400 },
      { width: 600, height: 600 },
      none
    )!;
    expect(m.a).toBeCloseTo(2 / 3, 10);
    expect(m.d).toBeCloseTo(2 / 3, 10);
    expect(toScreen(m, { x: 0, y: 0 })).toEqual({ x: 140, y: 30 });
    expect(toScreen(m, { x: 600, y: 600 }).x).toBeCloseTo(540, 10);
    expect(toScreen(m, { x: 600, y: 600 }).y).toBeCloseTo(430, 10);
  });

  test('a map wider than the svg is fitted by its width and centred down', () => {
    // 900 × 300 in a 600 × 400 svg: 2/3 px per unit, 100 px left free above and below.
    const m = mapOnScreen(
      { left: 40, top: 30, width: 600, height: 400 },
      { width: 600, height: 400 },
      { width: 900, height: 300 },
      none
    )!;
    expect(toScreen(m, { x: 0, y: 0 })).toEqual({ x: 40, y: 130 });
    expect(toScreen(m, { x: 900, y: 300 }).x).toBeCloseTo(640, 10);
    expect(toScreen(m, { x: 900, y: 300 }).y).toBeCloseTo(330, 10);
  });

  test("the group's shift moves the map by that many map units", () => {
    const m = mapOnScreen(
      { left: 40, top: 30, width: 600, height: 400 },
      { width: 600, height: 400 },
      { width: 900, height: 300 },
      { x: 30, y: -15 }
    )!;
    const p = toScreen(m, { x: 0, y: 0 });
    expect(p.x).toBeCloseTo(40 + 30 * (2 / 3), 10);
    expect(p.y).toBeCloseTo(130 - 15 * (2 / 3), 10);
  });

  test('a scale on screen, different across and down, scales everything with it', () => {
    // The same svg drawn 0.5 across and 0.8 down: every distance from the
    // svg's corner shrinks by as much, margins and shift included.
    const css = { width: 600, height: 400 };
    const view = { width: 900, height: 300 };
    const shift = { x: 30, y: -15 };
    const flat = mapOnScreen({ left: 0, top: 0, width: 600, height: 400 }, css, view, shift)!;
    const m = mapOnScreen({ left: 40, top: 30, width: 300, height: 320 }, css, view, shift)!;
    for (const p of [
      { x: 0, y: 0 },
      { x: 450, y: 120 },
      { x: 900, y: 300 },
    ]) {
      expect(toScreen(m, p).x).toBeCloseTo(40 + 0.5 * toScreen(flat, p).x, 10);
      expect(toScreen(m, p).y).toBeCloseTo(30 + 0.8 * toScreen(flat, p).y, 10);
    }
  });

  test.each([
    [
      'the svg has no box (hidden, or jsdom)',
      { left: 0, top: 0, width: 0, height: 0 },
      { width: 600, height: 400 },
      { width: 600, height: 600 },
    ],
    [
      'the svg has no width on screen',
      { left: 0, top: 0, width: 0, height: 400 },
      { width: 600, height: 400 },
      { width: 600, height: 600 },
    ],
    [
      'the svg has no height on screen',
      { left: 0, top: 0, width: 600, height: 0 },
      { width: 600, height: 400 },
      { width: 600, height: 600 },
    ],
    [
      'the svg has no CSS width',
      { left: 0, top: 0, width: 600, height: 400 },
      { width: 0, height: 400 },
      { width: 600, height: 600 },
    ],
    [
      'the svg has no CSS height',
      { left: 0, top: 0, width: 600, height: 400 },
      { width: 600, height: 0 },
      { width: 600, height: 600 },
    ],
    [
      'the map has no width',
      { left: 0, top: 0, width: 600, height: 400 },
      { width: 600, height: 400 },
      { width: 0, height: 600 },
    ],
    [
      'the map has no height',
      { left: 0, top: 0, width: 600, height: 400 },
      { width: 600, height: 400 },
      { width: 600, height: 0 },
    ],
  ])('nothing when %s', (_label, box, css, view) => {
    expect(mapOnScreen(box, css, view, none)).toBeNull();
  });
});
