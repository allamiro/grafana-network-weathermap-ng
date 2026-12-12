// The canvas in tests reads a 4-digit hex colour (#rgba) as a browser does
// (#623). jest-canvas-mock read its alpha digit as a two-digit value, so
// #0008 came back with alpha 0.03 instead of 0.533, and code that reads a
// colour through the canvas saw a wrong colour. The expected values here are
// worked out from the hex digits, not read off the canvas.
import { createTheme } from '@grafana/data';
import { resolveTooltipTextColor } from '../utils';

// What CSS reads #rgba as: each digit doubled; the alpha out of 255.
const fromShortHex = (hex: string) => {
  const [r, g, b, a] = hex
    .slice(1)
    .split('')
    .map((digit) => parseInt(digit + digit, 16));
  return { rgb: [r, g, b], alpha: a / 255 };
};

// What the canvas hands back: #rrggbb when opaque, otherwise rgba(r, g, b, a).
const readBack = (css: string) => {
  const hex = /^#([0-9a-f]{6})$/i.exec(css)?.[1];
  if (hex) {
    return { rgb: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)), alpha: 1 };
  }
  const [r, g, b, alpha] = /^rgba\((.*)\)$/.exec(css)![1].split(',').map(Number);
  return { rgb: [r, g, b], alpha };
};

describe.each(['fillStyle', 'strokeStyle', 'shadowColor'] as const)('the canvas %s (#623)', (property) => {
  test.each(['#0008', '#f008', '#FFF8', '#1234', '#fffc', '#000f', '#0000'])('reads %s as a browser does', (hex) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx[property] = hex;
    const { rgb, alpha } = readBack(String(ctx[property]));
    const expected = fromShortHex(hex);
    expect(rgb).toEqual(expected.rgb);
    // The mock rounds alpha to two places, a browser to three.
    expect(alpha).toBeCloseTo(expected.alpha, 2);
  });
});

test('a translucent #rgba tooltip background picks the text colour for its real alpha (#623)', () => {
  const dark = createTheme({ colors: { mode: 'dark' } });
  // White at 0xcc / 255 = 80% over the dark dashboard canvas reads as light grey.
  const canvas = readBack(dark.colors.background.canvas).rgb;
  const { alpha } = fromShortHex('#fffc');
  const blended = canvas.map((c) => c + (255 - c) * alpha);
  const expected = dark.colors.getContrastText(`rgb(${blended.join(', ')})`);
  // Dark text, as on white: with alpha misread as 0.05 it was white text, as on the canvas.
  expect(expected).toBe(dark.colors.getContrastText('#ffffff'));
  expect(resolveTooltipTextColor({ backgroundColor: '#fffc' }, dark)).toBe(expected);
});
