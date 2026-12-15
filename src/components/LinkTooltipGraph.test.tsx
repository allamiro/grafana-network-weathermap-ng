import React from 'react';
import {
  createTheme,
  dateTime,
  FieldType,
  getTimeZone,
  getValueFormat,
  GrafanaTheme2,
  LoadingState,
  outerJoinDataFrames,
  PanelData,
  ThemeContext,
  toDataFrame,
} from '@grafana/data';
import * as runtime from '@grafana/runtime';
import { useTheme2 } from '@grafana/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { LinkTooltipGraph } from './LinkTooltipGraph';
import { getUnitFormatter } from '../utils';

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  PanelRenderer: jest.fn(() => null),
}));

describe('LinkTooltipGraph', () => {
  test('repeated mount and unmount cycles preserve series matching and render graph without field state corruption', () => {
    const frame = toDataFrame({
      name: 'Traffic',
      refId: 'Traffic',
      fields: [
        { name: 'time', type: FieldType.time, values: [1000, 2000] },
        { name: 'value', type: FieldType.number, values: [10, 20], labels: { metric: 'router-a: 10104' } },
        { name: 'value', type: FieldType.number, values: [30, 40], labels: { metric: 'router-a: 10105' } },
      ],
    });

    const otherFrame = toDataFrame({
      name: 'Link Status',
      refId: 'Link Status',
      fields: [
        { name: 'time', type: FieldType.time, values: [1000, 2000] },
        { name: 'value', type: FieldType.number, values: [1, 1], labels: { metric: 'status' } },
      ],
    });

    const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
    const data: PanelData = {
      state: LoadingState.Done,
      series: [frame, otherFrame],
      timeRange,
    };

    const defaultProps = {
      data,
      queryA: 'Traffic value router-a: 10105',
      queryZ: 'Traffic value router-a: 10104',
      timeRange,
      timeZone: getTimeZone(),
      settings: {
        inboundColor: '#00ff00',
        outboundColor: '#0000ff',
        fontSize: 12,
        scaleToBandwidth: false,
      } as any,
      bandwidth: 1000000000,
      units: 'bps',
      inboundLabel: 'Inbound',
      outboundLabel: 'Outbound',
    };

    const expectedFrameStates = [
      undefined,
      { displayName: 'Traffic value router-a: 10104', multipleFrames: true },
      { displayName: 'Traffic value router-a: 10105', multipleFrames: true },
    ];
    const expectedOtherFrameStates = [undefined, { displayName: 'Link Status value status', multipleFrames: true }];

    const renderer = jest.mocked(runtime.PanelRenderer);

    try {
      for (let cycle = 1; cycle <= 5; cycle++) {
        const { unmount } = render(<LinkTooltipGraph {...defaultProps} />);

        expect(renderer).toHaveBeenCalledTimes(cycle);
        const props = renderer.mock.calls[cycle - 1][0];
        expect(props).toMatchObject({
          pluginId: 'timeseries',
          options: { legend: { showLegend: false }, tooltip: { mode: 'multi' } },
        });
        const frames = props.data!.series;
        for (const field of frames.flatMap((frame) => frame.fields)) {
          expect(field.state).toBeUndefined();
          field.state = { displayName: 'renderer-owned' };
        }
        expect(frames).toHaveLength(2);

        const inboundFrame = frames.find((f) => f.fields.some((field) => field.labels?.metric === 'router-a: 10104'));
        expect(inboundFrame).toBeDefined();
        const inboundValueField = inboundFrame?.fields.find((field) => field.name === 'value');
        expect(inboundValueField?.config?.color?.fixedColor).toBe(defaultProps.settings.inboundColor);

        const outboundFrame = frames.find((f) => f.fields.some((field) => field.labels?.metric === 'router-a: 10105'));
        expect(outboundFrame).toBeDefined();
        const outboundValueField = outboundFrame?.fields.find((field) => field.name === 'value');
        expect(outboundValueField?.config?.color?.fixedColor).toBe(defaultProps.settings.outboundColor);

        expect(outboundValueField?.config.custom.lineStyle).toEqual({ fill: 'dash', dash: [6, 3] });
        expect(inboundValueField?.config.custom.lineStyle).toEqual({ fill: 'solid' });

        // Verify that source fields in data.series remain unmodified without TimeSeries state corruption.
        expect(frame.fields.map((f) => f.state)).toEqual(expectedFrameStates);
        expect(otherFrame.fields.map((f) => f.state)).toEqual(expectedOtherFrameStates);

        unmount();
      }
    } finally {
      renderer.mockClear();
    }
  });
  describe('saved In and Out colours that are CSS names still draw their lines', () => {
    const renderGraph = (inboundColor: string, outboundColor: string) => {
      const frame = toDataFrame({
        name: 'Traffic',
        refId: 'Traffic',
        fields: [
          { name: 'time', type: FieldType.time, values: [1000, 2000] },
          { name: 'value', type: FieldType.number, values: [10, 20], labels: { metric: 'in' } },
          { name: 'value', type: FieldType.number, values: [30, 40], labels: { metric: 'out' } },
        ],
      });
      const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
      const data: PanelData = { state: LoadingState.Done, series: [frame], timeRange };
      render(
        <LinkTooltipGraph
          data={data}
          queryA="value out"
          queryZ="value in"
          timeRange={timeRange}
          timeZone={getTimeZone()}
          settings={{ inboundColor, outboundColor, fontSize: 10, scaleToBandwidth: false } as any}
          bandwidth={1000}
          units="bps"
          inboundLabel="In"
          outboundLabel="Out"
        />
      );
      const calls = jest.mocked(runtime.PanelRenderer).mock.calls;
      const strokes = calls[calls.length - 1][0].data!.series.map((frame) => frame.fields[1].config.color?.fixedColor);
      const key = (label: string) => screen.getByText(label).previousElementSibling as HTMLElement;
      // A colour as the browser spells it in a style, so the two keys compare
      // alike: rgb(r, g, b).
      const asStyled = (color: string) => {
        const probe = document.createElement('div');
        probe.style.color = color;
        return probe.style.color;
      };
      // The Out key is dashed (#685): its colour is the dash's, inside the gradient.
      const outDash = /^repeating-linear-gradient\(90deg,\s*(.+?)\s+0(?:px)?\s+4px/.exec(
        key('Out').style.backgroundImage
      );
      return { strokes, inKey: key('In').style.background, outKey: outDash ? asStyled(outDash[1]) : '' };
    };

    test.each([
      ['orange', '#ffa500', 'rgb(255, 165, 0)'],
      ['white', '#ffffff', 'rgb(255, 255, 255)'],
      ['rebeccapurple', '#663399', 'rgb(102, 51, 153)'],
      ['Orange', '#ffa500', 'rgb(255, 165, 0)'],
    ])('%s draws as %s, and the key shows the same colour', (saved, drawn, key) => {
      const inbound = renderGraph(saved, '#fade2a');
      expect(inbound.strokes).toEqual(expect.arrayContaining([drawn, '#fade2a']));
      expect(inbound.inKey).toBe(key);
      cleanup();
      const outbound = renderGraph('#00cf00', saved);
      expect(outbound.strokes).toEqual(expect.arrayContaining(['#00cf00', drawn]));
      expect(outbound.outKey).toBe(key);
    });

    test('transparent draws an invisible line, and nothing throws', () => {
      const { strokes } = renderGraph('transparent', '#fade2a');
      expect(strokes).toEqual(expect.arrayContaining(['rgba(0, 0, 0, 0)', '#fade2a']));
    });

    test('a value that is not a colour draws in the default colour, in the line and the key', () => {
      const { strokes, inKey, outKey } = renderGraph('not-a-colour', 'nope');
      expect(strokes).toEqual(expect.arrayContaining(['#00cf00', '#fade2a']));
      expect([inKey, outKey]).toEqual(['rgb(0, 207, 0)', 'rgb(250, 222, 42)']);
    });

    test('hex colours are drawn exactly as saved, as before', () => {
      const { strokes, inKey, outKey } = renderGraph('#00CF00', '#fade2a');
      expect(strokes).toEqual(expect.arrayContaining(['#00CF00', '#fade2a']));
      expect([inKey, outKey]).toEqual(['rgb(0, 207, 0)', 'rgb(250, 222, 42)']);
    });
  });

  // What the chart is given, for the tests below: the props of the last
  // render of Grafana's panel renderer, which is mocked in this file.
  const chartProps = () => {
    const calls = jest.mocked(runtime.PanelRenderer).mock.calls;
    return calls[calls.length - 1][0];
  };
  const HOUR = 3_600_000;
  const START = Date.UTC(2026, 0, 1);
  const twoSeries = (from = START, to = START + HOUR) => {
    const frame = toDataFrame({
      name: 'Traffic',
      refId: 'Traffic',
      fields: [
        { name: 'time', type: FieldType.time, values: [from, to] },
        { name: 'value', type: FieldType.number, values: [10, 20], labels: { metric: 'a' } },
        { name: 'value', type: FieldType.number, values: [30, 40], labels: { metric: 'z' } },
      ],
    });
    const timeRange = { from: dateTime(from), to: dateTime(to), raw: { from: 'now-1h', to: 'now' } };
    return { data: { state: LoadingState.Done, series: [frame], timeRange } as PanelData, timeRange };
  };
  const renderChart = (
    props: Partial<React.ComponentProps<typeof LinkTooltipGraph>> = {},
    settings: Record<string, unknown> = {},
    theme?: GrafanaTheme2
  ) => {
    const { data, timeRange } = twoSeries();
    const graph = (
      <LinkTooltipGraph
        data={data}
        queryA="value a"
        queryZ="value z"
        timeRange={timeRange}
        timeZone="utc"
        settings={
          {
            inboundColor: '#00ff00',
            outboundColor: '#0000ff',
            fontSize: 12,
            scaleToBandwidth: false,
            ...settings,
          } as any
        }
        bandwidth={1000}
        units="bps"
        inboundLabel="at Z-END"
        outboundLabel="at A-END"
        {...props}
      />
    );
    return render(theme ? <ThemeContext.Provider value={theme}>{graph}</ThemeContext.Provider> : graph);
  };
  const valueField = (metric: string) =>
    chartProps()
      .data!.series.flatMap((frame) => frame.fields)
      .find((field) => field.labels?.metric === metric)!;

  // #707: the graph's time axis is getTimeField's. A number column of epoch-ms
  // timestamps sorted newest first is one (#364): the chart is given it as a
  // time field, in the order it came, and Grafana's join (the one its time
  // series panel plots from) sorts the frame by time, so each value stays
  // with its own timestamp. A number column of IDs first is not a time axis:
  // nothing is graphed.
  describe('a number first column (#707)', () => {
    const T = 1_784_835_810_000;
    const graph = (first: number[]) => {
      const frame = toDataFrame({
        name: 'Traffic',
        fields: [
          { name: 'first', type: FieldType.number, values: first },
          { name: 'in', type: FieldType.number, values: [30, 20, 10] },
          { name: 'out', type: FieldType.number, values: [3, 2, 1] },
        ],
      });
      const timeRange = { from: dateTime(T), to: dateTime(T + 2000), raw: { from: 'now-1h', to: 'now' } };
      const renderer = jest.mocked(runtime.PanelRenderer);
      renderer.mockClear();
      const { container } = renderChart({
        data: { state: LoadingState.Done, series: [frame], timeRange },
        queryA: 'out',
        queryZ: 'in',
        timeRange,
      });
      return { drawn: renderer.mock.calls.length > 0, container };
    };

    test('timestamps sorted newest first are plotted in time order', () => {
      expect(graph([T + 2000, T + 1000, T]).drawn).toBe(true);
      const frames = chartProps().data!.series;
      expect(frames).toHaveLength(2);
      for (const frame of frames) {
        expect(frame.fields[0].type).toBe(FieldType.time);
        expect(frame.fields[0].values).toEqual([T + 2000, T + 1000, T]);
      }
      const joined = outerJoinDataFrames({ frames })!;
      expect(joined.fields[0].type).toBe(FieldType.time);
      expect(joined.fields[0].values).toEqual([T, T + 1000, T + 2000]);
      const values = (name: string) => joined.fields.find((f) => f.name === name)?.values;
      expect(values('in')).toEqual([10, 20, 30]);
      expect(values('out')).toEqual([1, 2, 3]);
    });

    test('an ID column is not a time axis: nothing is graphed', () => {
      const { drawn, container } = graph([1, 2, 3]);
      expect(drawn).toBe(false);
      expect(container).toBeEmptyDOMElement();
    });
  });

  // #492: the tooltip draws its own background (settings.backgroundColor,
  // black by default), but Grafana paints a chart's axis labels in the
  // theme's text colour and picks its grid from the theme's light or dark
  // mode. In the light theme that was dark grey on black, and the axis looked
  // empty. The chart is drawn in a copy of the theme whose text colour is the
  // tooltip's, and whose mode follows the tooltip's background.
  describe('the chart is drawn in the tooltip colours (#492)', () => {
    const lightTheme = createTheme({ colors: { mode: 'light' } });
    const darkTheme = createTheme({ colors: { mode: 'dark' } });

    const chartTheme = (textColor: string | undefined, theme = lightTheme, backgroundColor = 'black') => {
      let seen: GrafanaTheme2 | undefined;
      // A function component in place of the renderer, to read the theme the
      // chart is drawn in.
      const renderer = runtime.PanelRenderer as unknown as jest.Mock<null>;
      renderer.mockImplementation(() => {
        seen = useTheme2();
        return null;
      });
      try {
        renderChart({}, { textColor, backgroundColor }, theme);
      } finally {
        renderer.mockImplementation(() => null);
      }
      expect(seen).toBeDefined();
      return seen!;
    };

    test('axis labels use the tooltip text colour, not the theme text colour', () => {
      expect(lightTheme.colors.text.primary).not.toBe('white');
      expect(chartTheme('white').colors.text.primary).toBe('white');
    });

    test.each([
      ['light', 'black', true],
      ['dark', 'white', false],
      ['light', '#101010', true],
      ['dark', '#f4f4f4', false],
    ])('in the %s theme, a %s tooltip background draws a chart that is dark: %s', (mode, background, isDark) => {
      const theme = mode === 'light' ? lightTheme : darkTheme;
      const chart = chartTheme('#ff00ff', theme, background);
      expect(chart.isDark).toBe(isDark);
      expect(chart.colors.text.primary).toBe('#ff00ff');
      // The dashboard's own theme is not changed.
      expect(theme.isDark).toBe(mode === 'dark');
    });

    test.each(['oklch(0.98 0 0)', 'color(display-p3 0 0 0 / 0)'])(
      'modern CSS background %s is composited to sRGB before choosing light or dark',
      (background) => {
        const pixel = jest.fn().mockReturnValue({ data: new Uint8ClampedArray([250, 250, 250, 255]) });
        // A canvas that keeps a colour as written, as a browser does for these.
        const ctx = { fillStyle: '', fillRect: jest.fn(), getImageData: pixel };
        const element = document.createElement('canvas');
        element.getContext = (() => ctx) as never;
        const createElement = document.createElement.bind(document);
        let used = false;
        const canvas = jest.spyOn(document, 'createElement').mockImplementation((tag, options) => {
          if (tag === 'canvas' && !used) {
            used = true;
            return element;
          }
          return createElement(tag, options);
        });
        try {
          expect(chartTheme('black', darkTheme, background).isDark).toBe(false);
          expect(pixel).toHaveBeenCalledWith(0, 0, 1, 1);
        } finally {
          canvas.mockRestore();
        }
      }
    );

    test('a custom tooltip text colour is used as is', () => {
      expect(chartTheme('#ff00ff', darkTheme).colors.text.primary).toBe('#ff00ff');
    });

    test('without a tooltip text colour the axes keep the theme text colour', () => {
      expect(chartTheme(undefined).colors.text.primary).toBe(lightTheme.colors.text.primary);
    });
  });

  // #571 lists the A side first in the legend. Each swatch must have its own
  // side's line colour: the A side's line (queryA) is drawn in outboundColor
  // and the Z side's (queryZ) in inboundColor, and the editor names those
  // colours "A Side Graph Color" and "Z Side Graph Color".
  test("each legend swatch has its side's line colour, A first", () => {
    const { getByText } = renderChart();
    const lineColour = (metric: string) => valueField(metric).config.color!.fixedColor!;
    // jsdom reads colours back as rgb(); normalise both sides the same way.
    const css = (colour: string) => {
      const el = document.createElement('div');
      el.style.background = colour;
      return el.style.background;
    };
    // The A side's key is dashed, as its line is (#685): its colour is the
    // dash's.
    const swatchBeside = (label: string) => {
      const key = getByText(label).previousElementSibling as HTMLElement;
      const dash = /^repeating-linear-gradient\(90deg,\s*(.+?)\s+0(?:px)?\s+4px/.exec(key.style.backgroundImage);
      return dash ? css(dash[1]) : key.style.background;
    };

    expect(lineColour('a')).toBe('#0000ff');
    expect(lineColour('z')).toBe('#00ff00');
    expect(swatchBeside('at A-END')).toBe(css(lineColour('a')));
    expect(swatchBeside('at Z-END')).toBe(css(lineColour('z')));
    expect(
      getByText('at A-END').compareDocumentPosition(getByText('at Z-END')) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  // #450: the chart is Grafana's time series panel. These are the choices
  // the tooltip makes for it.
  describe("what Grafana's time series panel is asked to draw (#450)", () => {
    test('a 250 by 83 px chart with no title or legend, reading every series under the cursor', () => {
      renderChart();
      expect(chartProps()).toMatchObject({
        pluginId: 'timeseries',
        title: '',
        width: 250,
        height: 83,
        timeZone: 'utc',
        options: { legend: { showLegend: false }, tooltip: { mode: 'multi' } },
      });
    });

    test("the chart covers the tooltip's time range, not the data's", () => {
      const { data } = twoSeries();
      const timeRange = { from: dateTime(START - HOUR), to: dateTime(START + 2 * HOUR), raw: { from: '', to: '' } };
      renderChart({ data, timeRange });
      expect(chartProps().data!.timeRange).toBe(timeRange);
    });

    // The range's start and end are written under the chart instead.
    test("the chart's own time axis is hidden", () => {
      renderChart();
      for (const frame of chartProps().data!.series) {
        expect(frame.fields[0].type).toBe(FieldType.time);
        expect(frame.fields[0].config.custom).toMatchObject({ axisPlacement: 'hidden' });
        expect(frame.fields[1].config.custom.axisPlacement).toBeUndefined();
      }
    });

    test('the value axis starts at zero unless the data goes below it', () => {
      renderChart();
      for (const metric of ['a', 'z']) {
        expect(valueField(metric).config.custom).toMatchObject({ axisSoftMin: 0, fillOpacity: 10 });
        // A line with no sample marks, as the graph has always been drawn.
        expect(valueField(metric).config.custom.showPoints).toBe('never');
        expect(valueField(metric).config.min).toBeUndefined();
      }
    });

    test.each([
      [true, 1000, 1000],
      [true, 0, undefined],
      [false, 1000, undefined],
    ])('scale to bandwidth %s with bandwidth %s gives the axis a soft maximum of %s', (scale, bandwidth, softMax) => {
      renderChart({ bandwidth }, { scaleToBandwidth: scale });
      expect(valueField('a').config.custom.axisSoftMax).toBe(softMax);
      expect(valueField('z').config.custom.axisSoftMax).toBe(softMax);
    });

    test.each(['bps', 'none', 'currencyUSD', 'percent'])("unit %s is Grafana's own, passed as it is", (units) => {
      renderChart({ units });
      expect(valueField('a').config.unit).toBe(units);
      expect(valueField('z').config.unit).toBe(units);
    });

    // #466: Grafana's dBm unit SI-scales, so a -0.5 dBm tick read "-500 mdBm".
    // The chart formats its own ticks and readout from the unit it is given:
    // that unit must write what the panel writes for dBm everywhere else.
    test.each([
      [-0.5, 1],
      [-1200, 0],
      [-23.456, 2],
    ])('%s dBm is not SI-scaled on the axis or in the readout', (value, decimals) => {
      renderChart({ units: 'dBm' });
      const unit = valueField('a').config.unit!;
      expect(getValueFormat(unit)(value, decimals)).toEqual(getUnitFormatter('dBm')(value, decimals));
      expect(getValueFormat(unit)(value, decimals).suffix).toBe(' dBm');
    });

    test("the query data's own field config is left as it was", () => {
      const { data, timeRange } = twoSeries();
      const before = structuredClone(data.series[0].fields.map(({ config, type }) => ({ config, type })));
      renderChart({ data, timeRange, units: 'dBm' }, { scaleToBandwidth: true });
      expect(data.series[0].fields.map(({ config, type }) => ({ config, type }))).toEqual(before);
    });
  });

  // #450: Grafana's time axis is hidden (it cuts its last label), and the
  // tooltip draws the ticks itself (TooltipTimeAxis, timeTicks).
  describe('the time axis is drawn under the chart', () => {
    const ticks = (from: number, to: number, timeZone = 'utc') => {
      const { data, timeRange } = twoSeries(from, to);
      renderChart({ data, timeRange, timeZone });
      return Array.from(screen.getByTestId('tooltip-graph-times').children).map((el) => el.textContent);
    };

    test.each([
      ['an hour', START, START + HOUR, ['00:00', '00:30', '01:00']],
      ['two days', START - 48 * HOUR, START, ['12/30', '12/31', '01/01']],
      ['a second', START + 1000, START + 2000, ['00:00:01.000', '00:00:01.500', '00:00:02.000']],
    ])('%s', (_name, from, to, expected) => {
      expect(ticks(from, to)).toEqual(expected);
    });

    test("the times are the panel's time zone's", () => {
      expect(ticks(START, START + HOUR, 'Asia/Tokyo')).toEqual(['09:00', '09:30', '10:00']);
      cleanup();
      expect(ticks(START, START + HOUR, 'America/New_York')).toEqual(['19:00', '19:30', '20:00']);
    });

    test('the axis is as wide as the chart, and belongs to it', () => {
      renderChart();
      const axis = screen.getByTestId('tooltip-graph-times');
      expect(axis.parentElement!.style.width).toBe('250px');
      expect(axis.parentElement!.style.position).toBe('relative');
    });

    // The grid lines stand on the tooltip's background, which is not always
    // the dashboard's: a black tooltip in the light theme needs the light
    // lines of a dark chart. jsdom has no layout, so the plot is given a size.
    test.each([
      ['light', 'black', 'rgba(240, 250, 255, 0.09)'],
      ['dark', 'white', 'rgba(0, 10, 23, 0.09)'],
      ['dark', 'black', 'rgba(240, 250, 255, 0.09)'],
    ])('in the %s theme, on a %s tooltip, the grid lines are %s', (mode, backgroundColor, expected) => {
      const renderer = runtime.PanelRenderer as unknown as jest.Mock<React.ReactNode>;
      renderer.mockImplementation(() => (
        <div
          className="u-over"
          ref={(el) => {
            if (el) {
              el.getBoundingClientRect = () => ({ left: 60, top: 5, width: 190, height: 70 }) as DOMRect;
            }
          }}
        />
      ));
      try {
        const theme = createTheme({ colors: { mode: mode as 'light' | 'dark' } });
        renderChart({}, { backgroundColor, textColor: mode === 'light' ? 'white' : undefined }, theme);
        const lines = screen.getAllByTestId('tooltip-graph-gridline');
        expect(lines).toHaveLength(3);
        lines.forEach((line) => expect(line.style.background).toBe(expected));
      } finally {
        renderer.mockImplementation(() => null);
      }
    });
  });
});
