// The compact legend (#545), at its edges: weights that are not usable,
// a blank unit, labels exactly the gap apart or alone, and where a stack is
// cut short. Written from the survivors of mutation testing
// (stryker.config.mjs): each case is one a changed < or && let through.
import { bandWidths, dockLegend, edgeTexts, placeTicks } from './compactLegend';

const t = (...percents: number[]) => percents.map((percent) => ({ percent, color: '#000000' }));

describe('bandWidths: a weight that is not a positive number counts as 0', () => {
  test('negative, NaN and infinite weights are widths as a weight of 0 gives', () => {
    expect(bandWidths([-5, 1, 1], 100, 10)).toEqual(bandWidths([0, 1, 1], 100, 10));
    expect(bandWidths([NaN, 2, 1], 100, 10)).toEqual(bandWidths([0, 2, 1], 100, 10));
    expect(bandWidths([Infinity, 2, 1], 100, 10)).toEqual(bandWidths([0, 2, 1], 100, 10));
    expect(bandWidths([0, 1, 1], 100, 10)).toEqual([10, 45, 45]);
  });

  test('every weight unusable: equal widths', () => {
    expect(bandWidths([-1, NaN, -Infinity], 90, 10)).toEqual([30, 30, 30]);
  });
});

describe('edgeTexts: only a real unit is written once, on the last label', () => {
  test('a blank unit (whitespace) is no unit: each label keeps what the formatter wrote', () => {
    const texts = edgeTexts(t(-28, -8), 'value', (v) => ({ text: String(v), suffix: ' ' }));
    expect(texts).toEqual(['-28 ', '-8 ']);
  });

  test('a lone label writes its unit', () => {
    expect(edgeTexts(t(5), 'value', (v) => ({ text: String(v), suffix: ' dBm' }))).toEqual(['5 dBm']);
  });
});

describe('placeTicks: labels exactly the gap apart both show, and a lone label shows', () => {
  const measure = (text: string) => text.length * 10;

  test('two labels that keep exactly the gap between them', () => {
    // "aa" is 20 wide at 0; "bb" starts at 24, 4 px on: the gap.
    const ticks = placeTicks(['aa', 'bb', 'cc'], [0, 24, 80], 100, measure, 4);
    expect(ticks.map((tick) => tick.text)).toEqual(['aa', 'bb', 'cc']);
    // Now one pixel nearer: the middle one is left out.
    expect(placeTicks(['aa', 'bb', 'cc'], [0, 23, 80], 100, measure, 4).map((tick) => tick.text)).toEqual(['aa', 'cc']);
  });

  test('the last label exactly the gap from the first shows too', () => {
    expect(placeTicks(['aa', 'bb'], [0, 24], 44, measure, 4).map((tick) => tick.left)).toEqual([0, 24]);
  });

  test('a middle label that ends exactly the gap before the last shows', () => {
    // "bb" at 36 ends at 56; "cc" at the bar end starts at 60.
    expect(placeTicks(['aa', 'bb', 'cc'], [0, 36, 60], 80, measure, 4).map((tick) => tick.text)).toEqual([
      'aa',
      'bb',
      'cc',
    ]);
  });

  test('a single label (one band of a value scale) is shown', () => {
    expect(placeTicks(['5 dBm'], [0], 120, measure, 4)).toEqual([{ text: '5 dBm', left: 0, width: 50 }]);
  });
});

describe('dockLegend: the map comes after the overlays, and a stack is cut only when it must be', () => {
  const margin = 4;

  test('the map drawn in the left half: the nearest spot clear of it, though a corner over it is nearer', () => {
    // Placed top-left, over the map. The spots on the right cover none of it.
    const map = { left: 0, top: 0, width: 300, height: 400 };
    const d = dockLegend({
      panel: { width: 600, height: 400 },
      size: { width: 216, height: 60 },
      prefer: { x: 0, y: 0 },
      nodes: [],
      map,
      margin,
      bottomReserve: 0,
    });
    expect(d).toEqual({ dock: 'top-right', left: 600 - margin - 216, top: margin, width: 216, height: 60 });
  });

  const panel = { width: 600, height: 400 };
  // Taller than the panel: every spot runs from top to bottom.
  const tall = { width: 216, height: 900 };

  test('a stack with a spot clear of every overlay keeps its height, though a cut one would cover less of the map', () => {
    // An overlay low on the right: the spots on the right and in the middle
    // cover it, those on the left do not.
    const overlay = { left: 380, top: 300, width: 216, height: 40 };
    const d = dockLegend({
      panel,
      size: tall,
      prefer: { x: 300, y: 0 },
      nodes: [],
      avoid: [overlay],
      map: { left: 0, top: 0, width: 600, height: 400 },
      margin,
      bottomReserve: 0,
      minHeight: 60,
    });
    expect(d).toEqual({ dock: 'top-left', left: 4, top: 4, width: 216, height: 392 });
  });

  test('a stack is cut where that leaves exactly its first block', () => {
    // A band across the panel 68 px down: cut, a spot ends at 68 - 4 - 4 = 60.
    const band = { left: 0, top: 68, width: 600, height: 20 };
    const d = dockLegend({
      panel,
      size: tall,
      prefer: { x: 0, y: 0 },
      nodes: [],
      avoid: [band],
      margin,
      bottomReserve: 0,
      minHeight: 60,
    });
    expect(d).toEqual({ dock: 'top-left', left: 4, top: 4, width: 216, height: 60 });
  });
});
