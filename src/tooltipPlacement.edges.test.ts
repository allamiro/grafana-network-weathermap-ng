// #572, at its edges: where a tooltip flips, a tooltip that fits exactly, a
// panel or tooltip not measured on one side only, and the CSS transform the
// panel draws it with. Written from the survivors of mutation testing
// (stryker.config.mjs): each case is one a changed < or && let through.
import { tooltipFlips, tooltipNudge, tooltipTransform } from './tooltipPlacement';

const W = 600;
const H = 400;

describe('where the tooltip flips, at the line itself', () => {
  test('it opens left only past 65% of the panel width: at 65% it still opens right', () => {
    expect(W * 0.65).toBe(390);
    expect(tooltipFlips(390, 50, W).left).toBe(false);
    expect(tooltipFlips(390.5, 50, W).left).toBe(true);
  });

  test('it opens up from 120 px down: at 120 px it already opens up', () => {
    expect(tooltipFlips(100, 119.5, W).up).toBe(false);
    expect(tooltipFlips(100, 120, W).up).toBe(true);
  });
});

describe('a tooltip that fits exactly is not moved', () => {
  test('flush with the top of the panel, opening up, it stays above the cursor', () => {
    // y = 160 opens up: 160 - 10 - 150 = 0, flush with the top. Below the
    // cursor (150 .. 300) would fit too, but it already fits where it is.
    expect(tooltipNudge({ x: 100, y: 160, width: 200, height: 150, boundsWidth: W, boundsHeight: H })).toEqual({
      dx: 0,
      dy: 0,
    });
  });

  test('flush with the right edge, opening right, it stays right of the cursor', () => {
    // x = 336 opens right: 350 .. 600, flush with the edge. Left of the
    // cursor (72 .. 322) would fit too.
    expect(tooltipNudge({ x: 336, y: 50, width: 250, height: 100, boundsWidth: W, boundsHeight: H })).toEqual({
      dx: 0,
      dy: 0,
    });
  });

  test('flush with the bottom of the panel, opening down, it stays below the cursor', () => {
    // y = 100 opens down: 90 .. 150, flush with the bottom of a 150 px
    // panel. Above the cursor (30 .. 90) would fit too.
    expect(tooltipNudge({ x: 100, y: 100, width: 200, height: 60, boundsWidth: W, boundsHeight: 150 })).toEqual({
      dx: 0,
      dy: 0,
    });
  });
});

describe('opening below does not fit: it opens above the cursor when that fits', () => {
  test('a short panel: above, not clamped to the bottom edge', () => {
    // y = 100 opens down: 90 .. 170 > 150. Above: 10 .. 90 fits.
    expect(tooltipNudge({ x: 100, y: 100, width: 200, height: 80, boundsWidth: W, boundsHeight: 150 })).toEqual({
      dx: 0,
      dy: -80,
    });
  });
});

describe('a size not measured on one side alone still leaves the placement alone', () => {
  // The cursor 5 px from the top: opening down, a measured tooltip starts
  // 5 px above the panel and is nudged 5 px down. Each case below is nudged
  // so too if its 0 is taken as a size. It is down and not along, for all
  // four: with no width, the tooltip's or the panel's, none of the tooltip
  // shows wherever it goes, so the first place tried, beside the cursor
  // where it opens, is kept.
  const near = { x: 100, y: 5, width: 200, height: 100, boundsWidth: W, boundsHeight: H };
  test.each([
    ['tooltip width 0', { ...near, width: 0 }],
    ['tooltip height 0', { ...near, height: 0 }],
    ['panel width 0', { ...near, boundsWidth: 0 }],
    ['panel height 0', { ...near, boundsHeight: 0 }],
  ])('%s', (_, box) => {
    expect(tooltipNudge(box)).toEqual({ dx: 0, dy: 0 });
  });

  test('the same cursor with every size measured is nudged (so the cases above are not vacuous)', () => {
    expect(tooltipNudge(near)).toEqual({ dx: 0, dy: 5 });
    expect(tooltipNudge({ ...near, width: 1 })).toEqual({ dx: 0, dy: 5 });
    expect(tooltipNudge({ ...near, height: 1 })).toEqual({ dx: 0, dy: 5 });
  });
});

describe('tooltipTransform: the flip, then the nudge only when there is one', () => {
  test('a tooltip that fits keeps exactly the flip it always had', () => {
    expect(tooltipTransform(100, 50, W, { dx: 0, dy: 0 })).toBe('translate(0%, 0%)');
    expect(tooltipTransform(500, 300, W, { dx: 0, dy: 0 })).toBe('translate(-100%, -100%)');
    expect(tooltipTransform(500, 50, W, { dx: 0, dy: 0 })).toBe('translate(-100%, 0%)');
    expect(tooltipTransform(100, 300, W, { dx: 0, dy: 0 })).toBe('translate(0%, -100%)');
  });

  test('a nudge on either axis alone, or both, is added after the flip', () => {
    expect(tooltipTransform(100, 150, W, { dx: 0, dy: 250 })).toBe('translate(0%, -100%) translate(0px, 250px)');
    expect(tooltipTransform(400, 50, W, { dx: 86, dy: 0 })).toBe('translate(-100%, 0%) translate(86px, 0px)');
    expect(tooltipTransform(400, 150, W, { dx: -4, dy: 12.5 })).toBe('translate(-100%, -100%) translate(-4px, 12.5px)');
  });
});
