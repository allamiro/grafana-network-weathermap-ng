// The Missing data shows as rules (#568), on their own. The panel-level
// behaviour is in WeathermapPanel.missingData.test.tsx.
import { colorManipulator, createTheme, GrafanaTheme2, toDataFrame } from '@grafana/data';
import {
  drawnMissingData,
  failedRefIds,
  isFailedFrame,
  isMissingDataMode,
  missingDataOverrideOptions,
  noDataText,
  panelMissingData,
  resolveMissingData,
  returnedNothing,
  unknownColor,
  unrecognizedText,
  UNKNOWN_DASH,
  DOWN_DASH,
} from './missingData';
import { nodeStatus, realSampleTimes } from './utils';
import { linkName, nodeName } from './a11y';

describe('the choice', () => {
  test('a map saved without the setting is Down; hand-edited junk is too', () => {
    expect(panelMissingData(undefined)).toBe('down');
    expect(panelMissingData('Unknown')).toBe('down');
    expect(panelMissingData(null)).toBe('down');
    expect(panelMissingData('unknown')).toBe('unknown');
    expect(panelMissingData('lowestThreshold')).toBe('lowestThreshold');
  });

  test("a link's or node's own choice wins; anything else follows the panel", () => {
    expect(resolveMissingData('down', 'unknown')).toBe('down');
    expect(resolveMissingData(undefined, 'unknown')).toBe('unknown');
    expect(resolveMissingData('panel-default', 'lowestThreshold')).toBe('lowestThreshold');
    expect(isMissingDataMode('constructor')).toBe(false);
  });

  test('the override select names what Panel default resolves to', () => {
    expect(missingDataOverrideOptions('down')[0].label).toBe('Panel default (Down)');
    expect(missingDataOverrideOptions('down')[0].description).toBe('Follow Panel Options → Missing Data Shows As');
    expect(missingDataOverrideOptions('lowestThreshold').map((o) => o.label)).toEqual([
      'Panel default (Lowest threshold)',
      'Unknown',
      'Down',
      'Lowest threshold',
    ]);
  });

  // A map saved before the option draws Down only while its queries return
  // data (#722): its Panel default says when it is Unknown instead.
  test('on a map saved before the option, Panel default says when it is Unknown', () => {
    [undefined, null, 'Down'].forEach((setting) => {
      const [panelDefault] = missingDataOverrideOptions(setting);
      expect(panelDefault.label).toBe('Panel default (Down)');
      expect(panelDefault.description).toBe(
        'Follow Panel Options → Missing Data Shows As: Down, or Unknown when the queries return no data'
      );
    });
    // Chosen, even as Down, it is what was chosen, whatever comes back.
    expect(missingDataOverrideOptions('down')[0].description).not.toMatch(/Unknown/);
    expect(missingDataOverrideOptions('unknown')[0].description).toBe('Follow Panel Options → Missing Data Shows As');
  });

  test('the unknown dash is visibly different from the down dash', () => {
    expect(UNKNOWN_DASH).toBe('4 4');
    expect(DOWN_DASH).toBe('8 4');
  });
});

describe('a map saved before the option, when its queries return nothing (#722)', () => {
  const frame = (fields: number, length: number) => ({ length, fields: Array.from({ length: fields }, () => ({})) });

  test('nothing came back: no frame, or only frames with no field or no row', () => {
    expect(returnedNothing([])).toBe(true);
    expect(returnedNothing([frame(0, 0)])).toBe(true);
    expect(returnedNothing([frame(2, 0)])).toBe(true);
    expect(returnedNothing([frame(0, 3)])).toBe(true);
    expect(returnedNothing([frame(2, 0), frame(0, 3)])).toBe(true);
  });

  test('a frame with fields and rows is data, whatever is in it, beside empty ones', () => {
    expect(returnedNothing([frame(2, 1)])).toBe(false);
    expect(returnedNothing([frame(0, 0), frame(2, 1)])).toBe(false);
  });

  test('then a missing reading is Unknown; a map that chose, and any data, keep their choice', () => {
    expect(drawnMissingData(undefined, true)).toBe('unknown');
    expect(drawnMissingData(undefined, false)).toBe('down');
    expect(drawnMissingData('Unknown', true)).toBe('unknown');
    expect(drawnMissingData('down', true)).toBe('down');
    expect(drawnMissingData('lowestThreshold', true)).toBe('lowestThreshold');
    expect(drawnMissingData('unknown', false)).toBe('unknown');
  });
});

describe('failed queries', () => {
  test('errors name the failed queries by refId; one without a refId names none', () => {
    expect([...failedRefIds({ errors: [{ refId: 'A', message: 'x' }, { message: 'no ref' }] })]).toEqual(['A']);
    expect([...failedRefIds({ error: { refId: 'B', message: 'x' } })]).toEqual(['B']);
    expect([...failedRefIds({})]).toEqual([]);
  });

  test('a frame failed when its query did, or when it carries an error notice', () => {
    const failed = new Set(['A']);
    expect(isFailedFrame(toDataFrame({ refId: 'A', fields: [] }), failed)).toBe(true);
    expect(isFailedFrame(toDataFrame({ refId: 'B', fields: [] }), failed)).toBe(false);
    expect(
      isFailedFrame(
        toDataFrame({ refId: 'B', meta: { notices: [{ severity: 'error', text: 'partial' }] }, fields: [] }),
        failed
      )
    ).toBe(true);
    expect(
      isFailedFrame(
        toDataFrame({ refId: 'B', meta: { notices: [{ severity: 'warning', text: 'slow' }] }, fields: [] }),
        failed
      )
    ).toBe(false);
  });
});

describe('the unknown grey reads at 3:1 against the map', () => {
  const themes = { dark: createTheme({ colors: { mode: 'dark' } }), light: createTheme({ colors: { mode: 'light' } }) };
  const backgrounds = [
    '#111217', // the demo maps, Grafana's dark canvas
    '#181b1f', // Grafana's dark panel
    '#ffffff',
    '#f4f5f5', // Grafana's light canvas
    '#808080', // a mid grey: neither grey reads, the contrast text does
    'rgba(0, 0, 0, 0)', // see-through: the panel behind it
    'transparent',
    'image|#22252b|https://example.com/bg.png',
    'not a color',
  ];
  const opaque = (bg: string, mode: 'dark' | 'light') => {
    const panel = themes[mode].colors.background.primary;
    if (bg.startsWith('image')) {
      return bg.split('|')[1];
    }
    if (bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)' || bg === 'not a color') {
      return panel;
    }
    return bg;
  };

  test.each(['dark', 'light'] as const)('%s theme', (mode) => {
    // Listed by background, so a failure names the one that doesn't read.
    const tooLow = backgrounds.filter(
      (bg) => colorManipulator.getContrastRatio(unknownColor(themes[mode], bg), opaque(bg, mode)) < 3
    );
    expect(tooLow).toEqual([]);
  });

  // A saved background in any form the browser draws (#574): a named color,
  // hsl(), an image's color part. Each reads as the color it is, not as the
  // panel behind the map; `transparent` is the panel. In the dark theme a
  // `gray` map took the dark grey, about 1.1:1 against it.
  const sameAsHex = (theme: GrafanaTheme2, forms: Array<[string, string]>) => ({
    differ: forms.filter(([form, hex]) => unknownColor(theme, form) !== unknownColor(theme, hex)),
    tooLow: forms.filter(([form, hex]) => colorManipulator.getContrastRatio(unknownColor(theme, form), hex) < 3),
  });
  test.each(['dark', 'light'] as const)(
    '%s theme: a named or functional background reads as the color it is',
    (mode) => {
      const theme = themes[mode];
      expect(
        sameAsHex(theme, [
          ['gray', '#808080'],
          ['Gray', '#808080'],
          ['white', '#ffffff'],
          ['black', '#000000'],
          ['navy', '#000080'],
          ['hsl(0, 0%, 100%)', '#ffffff'],
          ['image|gray|https://example.com/bg.png', '#808080'],
          ['transparent', theme.colors.background.primary],
        ])
      ).toEqual({ differ: [], tooLow: [] });
    }
  );

  describe('CSS Color 4 syntax (spaces, a / alpha)', () => {
    // A browser's canvas reads it; the test canvas (moo-color) does not, so
    // stand in for the browser here, as utils.savedColors does.
    const proto = Object.getPrototypeOf(document.createElement('canvas').getContext('2d')!);
    const fillStyle = Object.getOwnPropertyDescriptor(proto, 'fillStyle')!;
    beforeAll(() => {
      Object.defineProperty(proto, 'fillStyle', {
        ...fillStyle,
        set(value: string) {
          const m = /^(rgb|hsl)\(([^,/)]+?)(?: \/ ([\d.]+)(%?))?\)$/.exec(String(value));
          const alpha = m?.[3] === undefined ? 1 : m[4] ? +m[3] / 100 : +m[3];
          const css = m ? `${m[1]}a(${m[2].trim().split(/\s+/).join(', ')}, ${alpha})` : value;
          fillStyle.set!.call(this, css);
        },
      });
    });
    afterAll(() => {
      Object.defineProperty(proto, 'fillStyle', fillStyle);
    });

    test.each(['dark', 'light'] as const)('%s theme', (mode) => {
      expect(
        sameAsHex(themes[mode], [
          ['rgb(128 128 128)', '#808080'],
          ['rgb(255 255 255 / 1)', '#ffffff'],
          ['rgb(0 0 0 / 100%)', '#000000'],
          ['hsl(0 0% 100%)', '#ffffff'],
          ['hsl(240 100% 25.1%)', '#000080'],
        ])
      ).toEqual({ differ: [], tooLow: [] });
    });
  });

  test("on the theme's own map background it is the theme's disabled text", () => {
    // rgba(204, 204, 220, 0.6) over #111217.
    expect(unknownColor(themes.dark, '#111217')).toBe('rgb(129, 130, 141)');
    // rgba(36, 41, 46, 0.64) over white.
    expect(unknownColor(themes.light, '#ffffff')).toBe('rgb(115, 118, 121)');
  });

  test('a dark map in the light theme takes the dark grey, not black', () => {
    expect(unknownColor(themes.light, '#111217')).toBe('rgb(129, 130, 141)');
    expect(unknownColor(themes.dark, '#ffffff')).toBe('rgb(115, 118, 121)');
  });
});

describe('the tooltip status row', () => {
  const fmt = (ms: number) => `t${ms}`;
  test('since the last real sample, before the first one, or none in the range', () => {
    expect(noDataText(5, undefined, fmt)).toBe('No data since t5');
    expect(noDataText(undefined, 9, fmt)).toBe('No data before t9');
    expect(noDataText(undefined, undefined, fmt)).toBe('No data in the selected range');
  });

  test('real sample times skip nulls and non-finite samples, and keep the first series of a name', () => {
    const frames = [
      toDataFrame({
        fields: [
          { name: 'Time', type: 'time', values: [10, 20, 30, 40] },
          { name: 'a', type: 'number', values: [1, NaN, 3, null] },
        ],
      }),
      toDataFrame({
        fields: [
          { name: 'Time', type: 'time', values: [10, 20] },
          { name: 'a', type: 'number', values: [7, 7] },
        ],
      }),
    ];
    expect(realSampleTimes(frames, 25).get('a')).toEqual({ last: 10, next: 30 });
    expect(realSampleTimes(frames, 100).get('a')).toEqual({ last: 30 });
  });

  test('a series with no time axis has no sample times, whatever its values look like (#665, #676, #707)', () => {
    const at = Date.UTC(2026, 11, 11, 14, 0);
    const frames = [
      // A Reduce transformation's output.
      toDataFrame({ fields: [{ name: 'reduced', type: 'number', values: [1] }] }),
      // A table keyed by ifIndex, with no time column.
      toDataFrame({
        fields: [
          { name: 'ifIndex', type: 'number', values: [1, 2, 3] },
          { name: 'oper', type: 'number', values: [1, 1, 1] },
        ],
      }),
      // A single value field whose values read as epoch milliseconds: they
      // are its values, not its times.
      toDataFrame({ fields: [{ name: 'epochs', type: 'number', values: [at, at + 60_000] }] }),
    ];
    const times = realSampleTimes(frames, at + 3_600_000);
    expect(times.get('reduced')).toEqual({});
    expect(times.get('oper')).toEqual({});
    expect(times.get('epochs')).toEqual({});
  });

  test('a series that came back with samples, none a reading by then, gives the last of them', () => {
    const series = (values: unknown[], name = 's') =>
      toDataFrame({
        fields: [
          { name: 'Time', type: 'time', values: values.map((_, i) => (i + 1) * 10) },
          { name, values },
        ],
      });
    expect(realSampleTimes([series(['weird', 'odd'])], 100).get('s')).toEqual({ other: 'odd' });
    // Blanks and nulls are empty buckets, not something to report.
    expect(realSampleTimes([series(['weird', null, ' '])], 100).get('s')).toEqual({ other: 'weird' });
    expect(realSampleTimes([series([null, ''])], 100).get('s')).toEqual({});
    expect(realSampleTimes([series([NaN])], 100).get('s')).toEqual({ other: NaN });
    // A reading by then: the series has data, nothing to report.
    expect(realSampleTimes([series(['weird', 1])], 100).get('s')).toEqual({ last: 20 });
    expect(realSampleTimes([series([1, 'weird'])], 100).get('s')).toEqual({ last: 10 });
    // Only what had come in by then counts.
    expect(realSampleTimes([series(['weird', 1])], 15).get('s')).toEqual({ other: 'weird', next: 20 });
    expect(realSampleTimes([series([1, 'weird'])], 5).get('s')).toEqual({ next: 10 });
    // With no time axis every sample is there at every moment.
    const timeless = toDataFrame({
      fields: [
        { name: 'host', type: 'string', values: ['core-1'] },
        { name: 'word', type: 'string', values: ['weird'] },
      ],
    });
    expect(realSampleTimes([timeless], 0).get('word')).toEqual({ other: 'weird' });
  });

  test('a sample that is no reading is named as it came back, cut short when long', () => {
    expect(unrecognizedText('weird')).toBe('unrecognized value "weird"');
    expect(unrecognizedText('  Weird\n thing ')).toBe('unrecognized value "Weird thing"');
    expect(unrecognizedText('x'.repeat(41))).toBe(`unrecognized value "${'x'.repeat(39)}…"`);
    expect(unrecognizedText('x'.repeat(40))).toBe(`unrecognized value "${'x'.repeat(40)}"`);
    expect(unrecognizedText(NaN)).toBe('unrecognized value NaN');
    expect(unrecognizedText(-Infinity)).toBe('unrecognized value -Infinity');
  });
});

describe('node status with no reading', () => {
  const node = {
    statusQuery: 'status',
    colors: { statusDown: '#ff0000', font: '', background: '', border: '' },
  };
  const errorFrame = toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', type: 'time', values: [1] },
      { name: 'status', type: 'number', values: [1] },
    ],
  });

  test('each choice, and Down when there is no panel (the default before the option)', () => {
    expect(nodeStatus(node, []).state).toBe('down');
    expect(nodeStatus(node, [], null, { missingData: 'down', failedRefIds: new Set() }).state).toBe('down');
    expect(nodeStatus(node, [], null, { missingData: 'unknown', failedRefIds: new Set() })).toEqual({
      state: 'unknown',
      color: null,
    });
    expect(nodeStatus(node, [], null, { missingData: 'lowestThreshold', failedRefIds: new Set() })).toEqual({
      state: 'up',
      color: null,
    });
  });

  test("a failed query's frame is no reading, except on Down, which reads it as before", () => {
    const failed = new Set(['A']);
    expect(nodeStatus(node, [errorFrame], null, { missingData: 'unknown', failedRefIds: failed }).state).toBe(
      'unknown'
    );
    expect(nodeStatus(node, [errorFrame], null, { missingData: 'down', failedRefIds: failed }).state).toBe('up');
  });

  test('a reported value is never missing data', () => {
    const down = toDataFrame({
      fields: [
        { name: 'Time', type: 'time', values: [1] },
        { name: 'status', type: 'number', values: [0] },
      ],
    });
    expect(nodeStatus(node, [down], null, { missingData: 'unknown', failedRefIds: new Set() }).state).toBe('down');
  });

  test('NaN, Infinity and text are no reading under Unknown and Lowest threshold; Down reads them as before', () => {
    const series = (values: unknown[]) =>
      toDataFrame({
        fields: [
          { name: 'Time', type: 'time', values: values.map((_, i) => i + 1) },
          { name: 'status', type: 'number', values },
        ],
      });
    const opts = (missingData: 'unknown' | 'down' | 'lowestThreshold') => ({
      missingData,
      failedRefIds: new Set<string>(),
    });
    for (const junk of [NaN, Infinity, -Infinity, 'n/a']) {
      expect(nodeStatus(node, [series([junk, junk])], null, opts('unknown')).state).toBe('unknown');
      expect(nodeStatus(node, [series([junk])], null, opts('lowestThreshold'))).toEqual({ state: 'up', color: null });
      // Down is what a map saved before the option gets: unchanged.
      expect(nodeStatus(node, [series([junk])], null, opts('down'))).toEqual(nodeStatus(node, [series([junk])]));
    }
    // The last sample that is a reading, as a link value reads it.
    expect(nodeStatus(node, [series([0, NaN])], null, opts('unknown')).state).toBe('down');
    expect(nodeStatus(node, [series([1, Infinity, 'n/a'])], null, opts('unknown')).state).toBe('up');
    // Numeric strings and booleans are readings (#554).
    expect(nodeStatus(node, [series(['0'])], null, opts('unknown')).state).toBe('down');
    expect(nodeStatus(node, [series([true])], null, opts('unknown')).state).toBe('up');
  });

  test("the first series of a name is the binding: a failed one is no reading, not a later one's value", () => {
    const named = (refId: string, value: number) =>
      toDataFrame({
        refId,
        fields: [
          { name: 'Time', type: 'time', values: [1] },
          { name: 'status', type: 'number', values: [value] },
        ],
      });
    const failedA = (missingData: 'unknown' | 'lowestThreshold') => ({ missingData, failedRefIds: new Set(['A']) });
    expect(nodeStatus(node, [named('A', 1), named('B', 0)], null, failedA('unknown')).state).toBe('unknown');
    expect(nodeStatus(node, [named('A', 1), named('B', 0)], null, failedA('lowestThreshold'))).toEqual({
      state: 'up',
      color: null,
    });
    // A later failed series of the name changes nothing: the first is read.
    expect(nodeStatus(node, [named('B', 0), named('A', 1)], null, failedA('unknown')).state).toBe('down');
  });

  test('empty buckets are not a reading, and trailing ones do not hide the last real sample (#539)', () => {
    // Live status reads the last sample that is not an empty bucket (null,
    // undefined, ''). Unknown is exactly "no such sample": a series that ends
    // with empty buckets reads its last real sample; one with nothing but
    // empty buckets has no reading.
    const series = (values: unknown[]) =>
      toDataFrame({
        fields: [
          { name: 'Time', type: 'time', values: values.map((_, i) => i + 1) },
          { name: 'status', type: 'number', values },
        ],
      });
    const opts = (missingData: 'unknown' | 'down' | 'lowestThreshold') => ({
      missingData,
      failedRefIds: new Set<string>(),
    });
    expect(nodeStatus(node, [series([1, null, ''])], null, opts('unknown')).state).toBe('up');
    expect(nodeStatus(node, [series([0, null])], null, opts('unknown')).state).toBe('down');
    expect(nodeStatus(node, [series([null, '', undefined])], null, opts('unknown')).state).toBe('unknown');
    expect(nodeStatus(node, [series([null, null])], null, opts('down')).state).toBe('down');
    expect(nodeStatus(node, [series([null, null])], null, opts('lowestThreshold'))).toEqual({
      state: 'up',
      color: null,
    });
  });
});

describe('node status scrubbed to before its series starts', () => {
  const node = {
    statusQuery: 'status',
    colors: { statusDown: '#ff0000', font: '', background: '', border: '' },
  };
  const late = toDataFrame({
    fields: [
      { name: 'Time', type: 'time', values: [20, 30] },
      { name: 'status', type: 'number', values: [0, 1] },
    ],
  });
  const opts = (missingData: 'unknown' | 'down' | 'lowestThreshold') => ({
    missingData,
    failedRefIds: new Set<string>(),
  });

  test('Unknown has no reading there; Down and Lowest threshold read the first sample, as always', () => {
    expect(nodeStatus(node, [late], 10, opts('unknown')).state).toBe('unknown');
    expect(nodeStatus(node, [late], 10, opts('down')).state).toBe('down');
    expect(nodeStatus(node, [late], 10, opts('lowestThreshold')).state).toBe('down');
    expect(nodeStatus(node, [late], 10).state).toBe('down');
    // A node's own choice wins.
    expect(nodeStatus({ ...node, missingData: 'down' }, [late], 10, opts('unknown')).state).toBe('down');
    expect(nodeStatus({ ...node, missingData: 'unknown' }, [late], 10, opts('down')).state).toBe('unknown');
    // From the first sample on, every choice reads the series.
    for (const choice of ['unknown', 'down', 'lowestThreshold'] as const) {
      expect(nodeStatus(node, [late], 20, opts(choice)).state).toBe('down');
      expect(nodeStatus(node, [late], 35, opts(choice)).state).toBe('up');
    }
  });

  // A first sample of 0 reads down whether or not a choice reads it, so a
  // series that starts up is what tells reading it from having no reading.
  test('a series that starts up: Down and Lowest threshold read it as up there, Unknown has no reading', () => {
    const lateUp = toDataFrame({
      fields: [
        { name: 'Time', type: 'time', values: [20, 30] },
        { name: 'status', type: 'number', values: [1, 0] },
      ],
    });
    expect(nodeStatus(node, [lateUp], 10, opts('unknown')).state).toBe('unknown');
    expect(nodeStatus(node, [lateUp], 10, opts('down')).state).toBe('up');
    expect(nodeStatus(node, [lateUp], 10, opts('lowestThreshold')).state).toBe('up');
    expect(nodeStatus(node, [lateUp], 10).state).toBe('up');
  });
});

describe('accessible names', () => {
  test('an unknown node reads "unknown", not "down"', () => {
    expect(nodeName('Edge', { state: 'unknown', color: null })).toBe('Edge, unknown');
  });

  test('a link whose status is unknown says so; sides with no data read "no data"', () => {
    expect(
      linkName({
        from: 'Core',
        to: 'Edge',
        aText: 'no data',
        zText: 'no data',
        twoWay: true,
        down: false,
        unknown: true,
      })
    ).toBe('Core to Edge, status unknown, no data; Edge to Core, no data');
    // DOWN wins.
    expect(
      linkName({ from: 'Core', to: 'Edge', aText: 'DOWN', zText: 'DOWN', twoWay: true, down: true, unknown: true })
    ).toBe('Core to Edge, DOWN');
  });
});

describe('real sample times count what value resolution counts (#554)', () => {
  test('numeric strings, booleans and status words are samples; blanks and other text are not', () => {
    const frames = [
      toDataFrame({
        fields: [
          { name: 'Time', type: 'time', values: [10, 20, 30, 40, 50] },
          // Untyped: bound through the second-field fallback. "down" reads
          // as 0 (#669); "degraded" is no reading.
          { name: 'legacy', values: ['1', true, 'down', '', 'degraded'] },
        ],
      }),
    ];
    expect(realSampleTimes(frames, 100).get('legacy')).toEqual({ last: 30 });
  });
});
