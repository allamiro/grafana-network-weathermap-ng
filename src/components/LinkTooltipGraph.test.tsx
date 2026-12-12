import React from 'react';
import {
  createTheme,
  dateTime,
  FieldType,
  getTimeZone,
  LoadingState,
  PanelData,
  ThemeContext,
  toDataFrame,
} from '@grafana/data';
import * as grafanaUi from '@grafana/ui';
import { act, cleanup, render, screen } from '@testing-library/react';
import { LinkTooltipGraph } from './LinkTooltipGraph';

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

    const timeSeriesSpy = jest.spyOn(grafanaUi, 'TimeSeries');

    try {
      for (let cycle = 1; cycle <= 5; cycle++) {
        const { unmount, container } = render(<LinkTooltipGraph {...defaultProps} />);

        const canvas = container.querySelector('canvas');
        expect(canvas).toBeInTheDocument();
        expect(container.querySelectorAll('.u-cursor-pt')).toHaveLength(2);

        expect(timeSeriesSpy).toHaveBeenCalledTimes(cycle);
        const { frames } = timeSeriesSpy.mock.calls[cycle - 1][0];
        expect(frames).toHaveLength(2);

        const inboundFrame = frames.find((f) => f.fields.some((field) => field.labels?.metric === 'router-a: 10104'));
        expect(inboundFrame).toBeDefined();
        const inboundValueField = inboundFrame?.fields.find((field) => field.name === 'value');
        expect(inboundValueField?.config?.custom?.lineColor).toBe(defaultProps.settings.inboundColor);

        const outboundFrame = frames.find((f) => f.fields.some((field) => field.labels?.metric === 'router-a: 10105'));
        expect(outboundFrame).toBeDefined();
        const outboundValueField = outboundFrame?.fields.find((field) => field.name === 'value');
        expect(outboundValueField?.config?.custom?.lineColor).toBe(defaultProps.settings.outboundColor);

        // Verify that source fields in data.series remain unmodified without TimeSeries state corruption.
        expect(frame.fields.map((f) => f.state)).toEqual(expectedFrameStates);
        expect(otherFrame.fields.map((f) => f.state)).toEqual(expectedOtherFrameStates);

        unmount();
      }
    } finally {
      timeSeriesSpy.mockRestore();
    }
  });

  // #707: the graph's time axis is getTimeField's. A number column of epoch-ms
  // timestamps sorted newest first is one (#364); the graph hands it to
  // <TimeSeries> as it comes, and Grafana's join sorts the frame by time
  // before plotting, so each value stays with its own timestamp. A number
  // column of IDs first is not one: nothing is graphed.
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
      const data: PanelData = { state: LoadingState.Done, series: [frame], timeRange };
      let aligned: any;
      const timeSeriesSpy = jest.spyOn(grafanaUi, 'TimeSeries');
      const tooltipSpy = jest.spyOn(grafanaUi, 'TooltipPlugin').mockImplementation((props: any) => {
        aligned = props.data;
        return null;
      });
      try {
        render(
          <LinkTooltipGraph
            data={data}
            queryA="out"
            queryZ="in"
            timeRange={timeRange}
            timeZone={getTimeZone()}
            settings={{ inboundColor: '#00ff00', outboundColor: '#0000ff', fontSize: 12 } as any}
            bandwidth={1000}
            units="bps"
            inboundLabel="In"
            outboundLabel="Out"
          />
        );
        return { drawn: timeSeriesSpy.mock.calls.length > 0, aligned };
      } finally {
        timeSeriesSpy.mockRestore();
        tooltipSpy.mockRestore();
      }
    };

    test('timestamps sorted newest first are plotted in time order', () => {
      const { drawn, aligned } = graph([T + 2000, T + 1000, T]);
      expect(drawn).toBe(true);
      expect(aligned.fields[0].type).toBe(FieldType.time);
      expect(aligned.fields[0].values).toEqual([T, T + 1000, T + 2000]);
      const values = (name: string) => aligned.fields.find((f: any) => f.name === name)?.values;
      expect(values('in')).toEqual([10, 20, 30]);
      expect(values('out')).toEqual([1, 2, 3]);
    });

    test('an ID column is not a time axis: nothing is graphed', () => {
      expect(graph([1, 2, 3]).drawn).toBe(false);
    });
  });

  // #492: the tooltip draws its own background (settings.backgroundColor,
  // black by default), but Grafana paints the graph's axis labels in the
  // dashboard theme's text colour. In the light theme that is dark grey on
  // black, so the time axis looked empty. Both axes must use the tooltip's
  // text colour, while Grafana's hover readout keeps the dashboard theme.
  describe('axis label colour (#492)', () => {
    const lightTheme = createTheme({ colors: { mode: 'light' } });

    const renderGraph = (textColor: string | undefined, theme = lightTheme, backgroundColor = 'black') => {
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

      let tooltipConfig: any;
      let tooltipThemeText: string | undefined;
      const tooltipSpy = jest.spyOn(grafanaUi, 'TooltipPlugin').mockImplementation((props: any) => {
        tooltipConfig = props.config;
        tooltipThemeText = grafanaUi.useTheme2().colors.text.primary;
        return null;
      });
      try {
        render(
          <ThemeContext.Provider value={theme}>
            <LinkTooltipGraph
              data={data}
              queryA="value out"
              queryZ="value in"
              timeRange={timeRange}
              timeZone={getTimeZone()}
              settings={
                {
                  textColor,
                  backgroundColor,
                  inboundColor: '#00cf00',
                  outboundColor: '#fade2a',
                  fontSize: 10,
                  scaleToBandwidth: false,
                } as any
              }
              bandwidth={1000}
              units="bps"
              inboundLabel="In"
              outboundLabel="Out"
            />
          </ThemeContext.Provider>
        );
      } finally {
        tooltipSpy.mockRestore();
      }
      expect(tooltipConfig).toBeDefined();
      const axes: Array<{ scale: string; stroke: unknown; show: boolean; grid: { stroke: unknown; show: boolean } }> =
        tooltipConfig.getConfig().axes;
      return { axes, tooltipThemeText };
    };

    test('time and value axis labels use the tooltip text colour, not the theme text colour', () => {
      const { axes, tooltipThemeText } = renderGraph('white');

      const timeAxis = axes.find((a) => a.scale === 'x');
      const valueAxes = axes.filter((a) => a.scale !== 'x');
      expect(timeAxis).toBeDefined();
      expect(timeAxis!.show).toBe(true);
      expect(timeAxis!.stroke).toBe('white');
      expect(valueAxes.length).toBeGreaterThan(0);
      valueAxes.forEach((a) => expect(a.stroke).toBe('white'));

      // Grafana's own hover readout still follows the dashboard theme.
      expect(tooltipThemeText).toBe(lightTheme.colors.text.primary);
    });

    test.each([
      ['light', 'black', 'rgba(240, 250, 255, 0.09)'],
      ['dark', 'white', 'rgba(0, 10, 23, 0.09)'],
      ['light', '#101010', 'rgba(240, 250, 255, 0.09)'],
      ['dark', '#f4f4f4', 'rgba(0, 10, 23, 0.09)'],
    ])('%s theme grid contrasts with tooltip background %s', (mode, background, stroke) => {
      const theme = createTheme({ colors: { mode: mode as 'light' | 'dark' } });
      const { axes, tooltipThemeText } = renderGraph('#ff00ff', theme, background);
      const visibleGrids = axes.filter((axis) => axis.show && axis.grid.show);
      expect(visibleGrids.length).toBeGreaterThan(0);
      visibleGrids.forEach((axis) => expect(axis.grid.stroke).toBe(stroke));
      axes.forEach((axis) => expect(axis.stroke).toBe('#ff00ff'));
      expect(tooltipThemeText).toBe(theme.colors.text.primary);
    });

    test.each(['oklch(0.98 0 0)', 'color(display-p3 0 0 0 / 0)'])(
      'modern CSS background %s is composited to sRGB before choosing the grid',
      (background) => {
        const pixel = jest.fn().mockReturnValue({ data: new Uint8ClampedArray([250, 250, 250, 255]) });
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
          const { axes } = renderGraph('black', createTheme({ colors: { mode: 'dark' } }), background);
          const visibleGrids = axes.filter((axis) => axis.show && axis.grid.show);
          expect(visibleGrids.length).toBeGreaterThan(0);
          visibleGrids.forEach((axis) => expect(axis.grid.stroke).toBe('rgba(0, 10, 23, 0.09)'));
          expect(pixel).toHaveBeenCalledWith(0, 0, 1, 1);
        } finally {
          canvas.mockRestore();
        }
      }
    );

    test('a custom tooltip text colour is used as is', () => {
      const darkTheme = createTheme({ colors: { mode: 'dark' } });
      const { axes, tooltipThemeText } = renderGraph('#ff00ff', darkTheme);
      axes.forEach((a) => expect(a.stroke).toBe('#ff00ff'));
      expect(tooltipThemeText).toBe(darkTheme.colors.text.primary);
    });

    test('without a tooltip text colour the axes keep the theme text colour', () => {
      const { axes } = renderGraph(undefined);
      axes.forEach((a) => expect(a.stroke).toBe(lightTheme.colors.text.primary));
    });
  });

  // A saved In or Out colour went to Grafana's graph as saved. Grafana's
  // colour helpers reject CSS colour names ("orange", "transparent"): the
  // graph's draw threw "Unsupported 'orange' color" and drew no line at all.
  describe('saved In and Out colours that are CSS names still draw their lines', () => {
    const renderGraph = async (inboundColor: string, outboundColor: string) => {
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
      // The graph is drawn after the render, so its errors reach the console
      // as uncaught errors rather than failing the render.
      const errors: string[] = [];
      const consoleError = jest.spyOn(console, 'error').mockImplementation((...args) => {
        errors.push(String(args[0]?.detail ?? args[0]));
      });
      let config: any;
      const tooltipSpy = jest.spyOn(grafanaUi, 'TooltipPlugin').mockImplementation((props: any) => {
        config = props.config;
        return null;
      });
      try {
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
        await act(async () => {
          await new Promise((r) => setTimeout(r, 50));
        });
      } finally {
        tooltipSpy.mockRestore();
        consoleError.mockRestore();
      }
      const strokes = (config.getConfig().series as Array<{ stroke?: unknown }>).slice(1).map((s) => s.stroke);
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
      return { errors, strokes, inKey: key('In').style.background, outKey: outDash ? asStyled(outDash[1]) : '' };
    };

    test.each([
      ['orange', '#ffa500', 'rgb(255, 165, 0)'],
      ['white', '#ffffff', 'rgb(255, 255, 255)'],
      ['rebeccapurple', '#663399', 'rgb(102, 51, 153)'],
      ['Orange', '#ffa500', 'rgb(255, 165, 0)'],
    ])('%s draws as %s, and the key shows the same colour', async (saved, drawn, key) => {
      const inbound = await renderGraph(saved, '#fade2a');
      expect(inbound.errors).toEqual([]);
      expect(inbound.strokes).toEqual(expect.arrayContaining([drawn, '#fade2a']));
      expect(inbound.inKey).toBe(key);
      cleanup();
      const outbound = await renderGraph('#00cf00', saved);
      expect(outbound.errors).toEqual([]);
      expect(outbound.strokes).toEqual(expect.arrayContaining(['#00cf00', drawn]));
      expect(outbound.outKey).toBe(key);
    });

    test('transparent draws an invisible line, and nothing throws', async () => {
      const { errors, strokes } = await renderGraph('transparent', '#fade2a');
      expect(errors).toEqual([]);
      expect(strokes).toEqual(expect.arrayContaining(['rgba(0, 0, 0, 0)', '#fade2a']));
    });

    test('a value that is not a colour draws in the default colour, in the line and the key', async () => {
      const { errors, strokes, inKey, outKey } = await renderGraph('not-a-colour', 'nope');
      expect(errors).toEqual([]);
      expect(strokes).toEqual(expect.arrayContaining(['#00cf00', '#fade2a']));
      expect([inKey, outKey]).toEqual(['rgb(0, 207, 0)', 'rgb(250, 222, 42)']);
    });

    test('hex colours are drawn exactly as saved, as before', async () => {
      const { errors, strokes, inKey, outKey } = await renderGraph('#00CF00', '#fade2a');
      expect(errors).toEqual([]);
      expect(strokes).toEqual(expect.arrayContaining(['#00CF00', '#fade2a']));
      expect([inKey, outKey]).toEqual(['rgb(0, 207, 0)', 'rgb(250, 222, 42)']);
    });
  });

  // Finding 34: In and Out were told apart by line colour alone. Out is
  // dashed in the graph, and its key shows the same dash.
  describe('In and Out differ by line style, not only by colour', () => {
    const renderGraph = () => {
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
      let config: any;
      // The uPlot config Grafana builds from our field config: what is drawn.
      const tooltipSpy = jest.spyOn(grafanaUi, 'TooltipPlugin').mockImplementation((props: any) => {
        config = props.config;
        return null;
      });
      try {
        render(
          <LinkTooltipGraph
            data={data}
            queryA="value out"
            queryZ="value in"
            timeRange={timeRange}
            timeZone={getTimeZone()}
            settings={
              { inboundColor: '#00cf00', outboundColor: '#fade2a', fontSize: 10, scaleToBandwidth: false } as any
            }
            bandwidth={1000}
            units="bps"
            inboundLabel="In"
            outboundLabel="Out"
          />
        );
      } finally {
        tooltipSpy.mockRestore();
      }
      expect(config).toBeDefined();
      const series: Array<{ stroke?: unknown; dash?: number[] }> = config.getConfig().series;
      const line = (color: string) => {
        const found = series.filter((s) => s.stroke === color);
        expect(found).toHaveLength(1);
        return found[0];
      };
      return { inbound: line('#00cf00'), outbound: line('#fade2a') };
    };

    test('the Out line is dashed', () => {
      expect(renderGraph().outbound.dash).toEqual([6, 3]);
    });

    test('the In line stays solid, as before', () => {
      expect(renderGraph().inbound.dash).toBeUndefined();
    });

    test("the Out key shows the line's dash", () => {
      renderGraph();
      const key = screen.getByText('Out').previousElementSibling as HTMLElement;
      // Dashes of the Out colour with transparent gaps, however jsdom spells
      // the stops.
      expect(key.style.backgroundImage.replace(/\s+/g, '')).toMatch(
        /^repeating-linear-gradient\(90deg,#fade2a[^,]*,transparent/
      );
    });
  });

  // #571 lists the A side first in the legend. Each swatch must have its own
  // side's line colour: the A side's line (queryA) is drawn in outboundColor
  // and the Z side's (queryZ) in inboundColor, and the editor names those
  // colours "A Side Graph Color" and "Z Side Graph Color".
  test("each legend swatch has its side's line colour, A first", async () => {
    const frame = toDataFrame({
      name: 'Traffic',
      refId: 'Traffic',
      fields: [
        { name: 'time', type: FieldType.time, values: [1000, 2000] },
        { name: 'value', type: FieldType.number, values: [10, 20], labels: { metric: 'a' } },
        { name: 'value', type: FieldType.number, values: [30, 40], labels: { metric: 'z' } },
      ],
    });
    const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
    const timeSeriesSpy = jest.spyOn(grafanaUi, 'TimeSeries');
    try {
      // Awaited inside act(): Grafana's tooltip plugin sets state after mounting.
      let view: ReturnType<typeof render>;
      await act(async () => {
        view = render(
          <LinkTooltipGraph
            data={{ state: LoadingState.Done, series: [frame], timeRange }}
            queryA="value a"
            queryZ="value z"
            timeRange={timeRange}
            timeZone={getTimeZone()}
            settings={
              { inboundColor: '#00ff00', outboundColor: '#0000ff', fontSize: 12, scaleToBandwidth: false } as any
            }
            bandwidth={1000}
            units="bps"
            inboundLabel="at Z-END"
            outboundLabel="at A-END"
          />
        );
      });
      const { getByText } = view!;
      const { frames } = timeSeriesSpy.mock.calls[timeSeriesSpy.mock.calls.length - 1][0];
      const lineColour = (metric: string) =>
        frames
          .find((f) => f.fields.some((field) => field.labels?.metric === metric))!
          .fields.find((field) => field.name === 'value')!.config.custom.lineColor;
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
    } finally {
      timeSeriesSpy.mockRestore();
    }
  });

  // The graph's last time label was cut off ("20:0" for 20:00) when its tick
  // fell on the plot's right edge, as it does whenever the time range ends on
  // the hour: uPlot centres a label on its tick, and Grafana leaves 8 px.
  describe('the last time label fits in the graph', () => {
    const graphConfig = async () => {
      const frame = toDataFrame({
        fields: [
          { name: 'time', type: FieldType.time, values: [1000, 2000] },
          { name: 'value', type: FieldType.number, values: [10, 20], labels: { metric: 'a' } },
        ],
      });
      const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
      let config: any;
      const tooltipSpy = jest.spyOn(grafanaUi, 'TooltipPlugin').mockImplementation((props: any) => {
        config = props.config;
        return null;
      });
      try {
        await act(async () => {
          render(
            <LinkTooltipGraph
              data={{ state: LoadingState.Done, series: [frame], timeRange }}
              queryA="value a"
              timeRange={timeRange}
              timeZone={getTimeZone()}
              settings={{ inboundColor: '#00ff00', outboundColor: '#0000ff', fontSize: 12 } as any}
              bandwidth={0}
              units="bps"
              inboundLabel="at Z"
              outboundLabel="at A"
            />
          );
        });
      } finally {
        tooltipSpy.mockRestore();
      }
      return config.getConfig();
    };
    // A plot 200 px wide showing 19:00 to 20:00, with ticks every 30 minutes
    // up to `lastTick`, as uPlot has laid them out when it asks for padding.
    const HOUR = 3600000;
    const plot = (lastTick: number, labels = ['19:00', '19:30', '20:00'], middleTick = HOUR / 2) => ({
      axes: [
        { side: 2, scale: 'x', _splits: [0, middleTick, lastTick], _values: labels },
        { side: 3, scale: 'bps' },
      ],
      scales: { x: { min: 0, max: HOUR } },
      valToPos: (v: number) => (v / HOUR) * 200,
    });
    // Time axis below, value axis left: the tooltip graph's layout.
    const sides = [false, false, true, true];
    let measure: jest.SpyInstance;
    beforeEach(() => {
      // 6 px per character: '20:00' is 30 px wide, half of it 15 px.
      measure = jest
        .spyOn(grafanaUi, 'measureText')
        .mockImplementation((text: string) => ({ width: text.length * 6 }) as TextMetrics);
    });
    afterEach(() => measure.mockRestore());

    test('a label on the right edge gets the room for its right half', async () => {
      const { padding } = await graphConfig();
      expect(padding).toHaveLength(4);
      expect(padding[1](plot(HOUR), 1, sides, 1)).toBe(16);
      // The last label's own width counts: a wider one gets more.
      expect(padding[1](plot(HOUR, ['19:00', '19:30', '20:00:00']), 1, sides, 1)).toBe(25);
      // A tick with no label (filtered out) is skipped: the label before it,
      // 10 px from the edge, needs 24 - 10 px more.
      expect(padding[1](plot(HOUR, ['19:00', '19:57:00', ''], HOUR * 0.95), 1, sides, 1)).toBe(15);
    });

    test('a label with room to spare keeps the 8 px Grafana leaves', async () => {
      const { padding } = await graphConfig();
      // The last tick 40 px left of the edge: its 15 px right half fits.
      expect(padding[1](plot(HOUR * 0.8), 1, sides, 1)).toBe(8);
      // Nothing laid out yet, or a uPlot without its tick fields.
      expect(padding[1]({ ...plot(HOUR), axes: [{ side: 2, scale: 'x' }] }, 1, sides, 1)).toBe(8);
    });

    // uPlot sizes a plot in up to three cycles, each laying out the axes for
    // the padding the cycle before returned, and the label format can depend
    // on the room. A two-day range ending at midnight ends "01/01 00:00" on
    // the wider plot and "01/01" on the narrower one: fitted to each in turn,
    // the padding flipped, and the last cycle drew "01/01 00:00" in the room
    // for "01/01" ("01/01 00:").
    test('a label format that changes between sizing cycles keeps the widest padding', async () => {
      const { padding } = await graphConfig();
      const wide = ['12/31', '12/31 12:00', '01/01 00:00'];
      const short = ['12/31', '12:00', '01/01'];
      const u = plot(HOUR, wide);
      // 66 px wide: 33 px past the edge.
      expect(padding[1](u, 1, sides, 1)).toBe(34);
      u.axes[0]._values = short;
      expect(padding[1](u, 1, sides, 2)).toBe(34);
      u.axes[0]._values = wide;
      expect(padding[1](u, 1, sides, 3)).toBe(34);
      // Kept per plot: another plot's sizing is its own.
      expect(padding[1](plot(HOUR, short), 1, sides, 2)).toBe(16);
      // The next sizing of the same plot starts over.
      u.axes[0]._values = short;
      expect(padding[1](u, 1, sides, 1)).toBe(16);
    });

    test("the other sides keep Grafana's padding", async () => {
      const { padding } = await graphConfig();
      expect([0, 2, 3].map((side) => padding[side](plot(HOUR), side, sides, 1))).toEqual([8, 0, 0]);
    });
  });
});
