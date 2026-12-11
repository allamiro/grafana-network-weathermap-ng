// Saved colours (#574, #615): the plugin's own colour maths must read every
// colour a saved map can hold, and never throw. Grafana's picker saves
// translucent colours as 8-digit hex (#rrggbbaa); hand-edited or provisioned
// JSON can hold named colours (white, transparent) and CSS functions. Every
// colour that drew before is drawn exactly as before.
import { createTheme } from '@grafana/data';
import { contrastTextOn, getSolidFromAlphaColor, normalizeColor } from './utils';

describe('normalizeColor (#574)', () => {
  test.each([
    ['white', '#ffffff'],
    ['Black', '#000000'],
    ['transparent', 'rgba(0, 0, 0, 0)'],
    ['#abc', '#aabbcc'],
    ['#AABBCC', '#aabbcc'],
    ['#00000080', 'rgba(0, 0, 0, 0.5)'],
    ['rgb(1, 2, 3)', '#010203'],
    ['rgba(1, 2, 3, 0.5)', 'rgba(1, 2, 3, 0.5)'],
    ['hsl(0, 0%, 50%)', '#808080'],
  ])('%s reads as %s', (saved, normalized) => {
    expect(normalizeColor(saved)).toBe(normalized);
  });

  test.each(['not-a-color', '', '   ', 'rgb(', '#12', 'url(x.png)'])('%j is not a colour', (saved) => {
    expect(normalizeColor(saved)).toBeUndefined();
  });

  test.each([undefined, null, 42, {}, ['#fff']])('a non-string (%j) is not a colour', (saved) => {
    expect(normalizeColor(saved)).toBeUndefined();
  });
});

describe('getSolidFromAlphaColor draws every saved colour (#574, #615)', () => {
  // Expected values are what this function returned before #574 for these
  // colours. The colour picker saves translucent colours as 8-digit hex, which
  // was always drawn as saved; only rgb()/rgba() with an alpha was blended
  // over an opaque panel background. Every one of these must stay identical.
  test.each([
    ['#ffffff', '#ffffff', '#ffffff'],
    ['#F00', '#000000', '#F00'],
    ['#FF0000', '#FFFFFF', '#FF0000'],
    ['rgb(10, 20, 30)', '#ffffff', 'rgb(10, 20, 30)'],
    ['rgba(0, 0, 0, 0.5)', '#ffffff', 'rgb(127.5,127.5,127.5)'],
    ['rgba(255, 255, 255, 0.5)', '#000', 'rgb(127.5,127.5,127.5)'],
    ['rgba(255,0,0,0.25)', 'rgb(0, 0, 255)', 'rgb(63.75,0,191.25)'],
    ['rgba(255, 0, 0, 0.5)', 'rgba(0, 0, 0, 1)', 'rgb(127.5,0,0)'],
    ['rgba(0, 0, 0, 0.5)', 'image|#ffffff|bg.png', 'rgb(127.5,127.5,127.5)'],
    ['rgba(51, 102, 153, 0.8)', '#1f1f20', 'rgb(47,87.80000000000001,128.8)'],
    ['#00000080', '#ffffff', '#00000080'],
    ['#ffffff80', '#000000', '#ffffff80'],
    ['#0008', '#ffffff', '#0008'],
    ['#00000080', 'transparent', '#00000080'],
    ['rgb(255 0 0 / 50%)', '#ffffff', 'rgb(255 0 0 / 50%)'],
  ])('%s over %s is drawn as before: %s', (fg, bg, drawn) => {
    expect(getSolidFromAlphaColor(fg, bg)).toBe(drawn);
  });

  // #615: blending over a background's rgb while ignoring its alpha counted a
  // see-through panel as black (or NaN, or threw). There is no solid colour to
  // blend over, so the colour is drawn as saved and the browser blends it over
  // what really shows through the panel.
  test.each([
    'transparent',
    '#00000000',
    '#0000',
    'rgba(0, 0, 0, 0)',
    'rgba(0, 0, 0, 0.5)',
    '#ffffff80',
    'image|transparent|bg.png',
  ])('a translucent colour over a %s panel is drawn as saved (#615)', (bg) => {
    expect(getSolidFromAlphaColor('rgba(255, 0, 0, 0.5)', bg)).toBe('rgba(255, 0, 0, 0.5)');
    expect(getSolidFromAlphaColor('rgba(255, 255, 255, 0.5)', bg)).toBe('rgba(255, 255, 255, 0.5)');
  });

  test.each(['white', 'WHITE', '#ffffffff', '#ffff', 'hsl(0, 0%, 100%)', 'image|white|bg.png'])(
    'an opaque %s background is read, and blended over like #ffffff',
    (bg) => {
      expect(getSolidFromAlphaColor('rgba(0, 0, 0, 0.5)', bg)).toBe('rgb(127.5,127.5,127.5)');
    }
  );

  test('a colour that was never blended is drawn as saved, and nothing throws', () => {
    expect(getSolidFromAlphaColor('white', '#000000')).toBe('white');
    expect(getSolidFromAlphaColor('transparent', '#ffffff')).toBe('transparent');
    expect(getSolidFromAlphaColor('hsla(0, 0%, 0%, 0.5)', '#ffffff')).toBe('hsla(0, 0%, 0%, 0.5)');
    expect(getSolidFromAlphaColor('rgba(255, 0, 0, 50%)', '#ffffff')).toBe('rgba(255, 0, 0, 50%)');
    expect(getSolidFromAlphaColor('not-a-color', '#000000')).toBe('not-a-color');
    // Over a background that isn't a colour there is nothing to blend over.
    expect(getSolidFromAlphaColor('rgba(0, 0, 0, 0.5)', 'not-a-color')).toBe('rgba(0, 0, 0, 0.5)');
    expect(getSolidFromAlphaColor('rgba(0, 0, 0, 0.5)', '')).toBe('rgba(0, 0, 0, 0.5)');
  });
});

describe('space-separated rgb() backgrounds are read like any other colour (#574)', () => {
  // A browser's canvas reads CSS Color 4 rgb() (spaces, an optional / alpha);
  // the test canvas (moo-color) does not, so stand in for the browser here.
  const proto = Object.getPrototypeOf(document.createElement('canvas').getContext('2d')!);
  const fillStyle = Object.getOwnPropertyDescriptor(proto, 'fillStyle')!;
  beforeAll(() => {
    Object.defineProperty(proto, 'fillStyle', {
      ...fillStyle,
      set(value: string) {
        const m = /^rgb\((\d+) (\d+) (\d+)(?: \/ (\d+)%)?\)$/.exec(String(value));
        const css = m ? `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${m[4] === undefined ? 1 : +m[4] / 100})` : value;
        fillStyle.set!.call(this, css);
      },
    });
  });
  afterAll(() => {
    Object.defineProperty(proto, 'fillStyle', fillStyle);
  });

  test('an opaque one is blended over', () => {
    expect(getSolidFromAlphaColor('rgba(0, 0, 0, 0.5)', 'rgb(255 255 255)')).toBe('rgb(127.5,127.5,127.5)');
  });

  test('a translucent one leaves the colour as saved (#615)', () => {
    // Opaque first: proves the stand-in reads this syntax, so the translucent
    // case below is not passing only because the background went unread.
    expect(getSolidFromAlphaColor('rgba(255, 0, 0, 0.5)', 'rgb(0 0 0 / 100%)')).toBe('rgb(127.5,0,0)');
    expect(getSolidFromAlphaColor('rgba(255, 0, 0, 0.5)', 'rgb(0 0 0 / 50%)')).toBe('rgba(255, 0, 0, 0.5)');
  });
});

describe('contrastTextOn: text colour for a saved background (#574)', () => {
  const theme = createTheme({ colors: { mode: 'dark' } });
  const dark = theme.colors.getContrastText('#ffffff');
  const light = theme.colors.getContrastText('#000000');

  test('ordinary colours give what Grafana gives for them', () => {
    expect(contrastTextOn('#ffffff', theme)).toBe(dark);
    expect(contrastTextOn('#000000', theme)).toBe(light);
    expect(contrastTextOn('rgb(255, 255, 255)', theme)).toBe(dark);
  });

  test('named colours, transparent, image backgrounds and junk never throw', () => {
    expect(contrastTextOn('white', theme)).toBe(dark);
    expect(contrastTextOn('black', theme)).toBe(light);
    expect(contrastTextOn('image|white|bg.png', theme)).toBe(dark);
    // Transparent and unreadable backgrounds show the panel colour, which the
    // map sits on.
    const onPanel = theme.colors.getContrastText(theme.colors.background.primary);
    expect(contrastTextOn('transparent', theme)).toBe(onPanel);
    expect(contrastTextOn('image|transparent|bg.png', theme)).toBe(onPanel);
    expect(contrastTextOn('not-a-color', theme)).toBe(onPanel);
    expect(contrastTextOn(undefined, theme)).toBe(onPanel);
  });

  // Before #574 the saved background went straight to Grafana's
  // getContrastText, which reads a translucent colour over the panel colour
  // (background.primary). Every colour it could read must keep its text
  // colour: 8 hues at every alpha, in both themes. Read over the dashboard
  // canvas instead, narrow alpha bands flipped black text to white
  // (#00000068 and #80008080 on light, #ffffff8a on dark).
  test.each(['light', 'dark'] as const)(
    'a translucent background gives the text colour Grafana gives for it (%s)',
    (mode) => {
      const t = createTheme({ colors: { mode } });
      const answers = new Set<string>();
      const changed: string[] = [];
      for (const hue of ['000000', 'ffffff', 'ff0000', '00ff00', '0000ff', '800080', '808080', 'ffff00']) {
        for (let alpha = 0; alpha < 256; alpha++) {
          const saved = `#${hue}${alpha.toString(16).padStart(2, '0')}`;
          const expected = t.colors.getContrastText(saved);
          answers.add(expected);
          if (contrastTextOn(saved, t) !== expected) {
            changed.push(saved);
          }
        }
      }
      // Both text colours occur, so the sweep crosses the threshold.
      expect(answers.size).toBe(2);
      expect(changed).toEqual([]);
    }
  );

  test('rgba() and transparent backgrounds give what Grafana gives for them', () => {
    const light = createTheme({ colors: { mode: 'light' } });
    for (const saved of ['rgba(0, 0, 0, 0.4)', 'rgba(128, 0, 128, 0.5)', 'rgba(0, 0, 0, 0)', '#00000000']) {
      expect(contrastTextOn(saved, light)).toBe(light.colors.getContrastText(saved));
    }
  });
});
