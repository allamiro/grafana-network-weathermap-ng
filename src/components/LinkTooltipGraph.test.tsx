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
      const key = (label: string) => (screen.getByText(label).previousElementSibling as HTMLElement).style.background;
      return { errors, strokes, inKey: key('In'), outKey: key('Out') };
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
});
