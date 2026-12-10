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
import { render } from '@testing-library/react';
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
  describe('axis labels (#492)', () => {
    const lightTheme = createTheme({ colors: { mode: 'light' } });

    const renderGraph = (
      textColor: string | undefined,
      theme = lightTheme,
      {
        timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } },
        timeZone = getTimeZone(),
      } = {}
    ) => {
      const frame = toDataFrame({
        name: 'Traffic',
        refId: 'Traffic',
        fields: [
          { name: 'time', type: FieldType.time, values: [1000, 2000] },
          { name: 'value', type: FieldType.number, values: [10, 20], labels: { metric: 'in' } },
          { name: 'value', type: FieldType.number, values: [30, 40], labels: { metric: 'out' } },
        ],
      });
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
              timeZone={timeZone}
              settings={
                {
                  textColor,
                  backgroundColor: 'black',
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
      const axes: Array<{ scale: string; stroke: unknown; show: boolean; [key: string]: any }> =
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

    // Grafana's time axis adds the time of day only when ticks are a day or
    // less apart. The tooltip graph is too narrow for that on ranges over a
    // day, so it showed dates only (12/08, 12/10). Over a day, every tick gets
    // date and time; a day or less keeps Grafana's own labels.
    describe('time axis on ranges over a day', () => {
      const HOUR = 60 * 60 * 1000;
      const DAY = 24 * HOUR;
      const to = Date.UTC(2026, 11, 10, 14, 0); // 12/10 14:00 UTC
      const at = (day: number, hour: number) => Date.UTC(2026, 11, day, hour, 0);

      // The x axis as Grafana's builder hands it to uPlot, plus a minimal plot
      // stand-in: a 250 px canvas whose plot area starts 50 px in.
      const timeAxis = (hours: number, timeZone = 'utc') => {
        const from = to - hours * HOUR;
        const timeRange = { from: dateTime(from), to: dateTime(to), raw: { from: `now-${hours}h`, to: 'now' } };
        const { axes } = renderGraph('white', lightTheme, { timeRange, timeZone });
        const axisIdx = axes.findIndex((a) => a.scale === 'x');
        const axis = axes[axisIdx];
        const plotWidth = 200;
        const u: any = {
          axes,
          width: 250,
          bbox: { left: 50 * devicePixelRatio },
          scales: { x: { min: from, max: to, time: true } },
          valToPos: (v: number) => ((v - from) / (to - from)) * plotWidth,
        };
        return {
          labels: (splits: number[], incr: number) => axis.values(u, splits, axisIdx, 0, incr),
          space: () => (typeof axis.space === 'function' ? axis.space(u, axisIdx, from, to, plotWidth) : axis.space),
          filter: (splits: number[], incr: number) => (axis.filter ? axis.filter(u, splits, axisIdx, 0, incr) : splits),
        };
      };

      test('a 3-day range labels ticks with date and time', () => {
        expect(timeAxis(72).labels([at(8, 0), at(9, 12), at(10, 0)], 2 * DAY)).toEqual([
          '12/08 00:00',
          '12/09 12:00',
          '12/10 00:00',
        ]);
      });

      test('a 7-day range labels ticks with date and time', () => {
        expect(timeAxis(7 * 24).labels([at(4, 0), at(8, 0)], 4 * DAY)).toEqual(['12/04 00:00', '12/08 00:00']);
      });

      test("ranges of a day or less keep Grafana's time-only labels", () => {
        expect(timeAxis(6).labels([at(9, 9), at(10, 10), at(10, 12)], HOUR)).toEqual(['09:00', '10:00', '12:00']);
        expect(timeAxis(24).labels([at(9, 18), at(10, 0), at(10, 6), at(10, 12)], 6 * HOUR)).toEqual([
          '18:00',
          '00:00',
          '06:00',
          '12:00',
        ]);
      });

      test('ticks over a day are spaced for the wider label, and dropped where it would run off the canvas', () => {
        const axis = timeAxis(72);
        // 'MM/DD HH:mm' measures 11 px in jest-canvas-mock; Grafana adds an 18 px gap.
        expect(axis.space()).toBeGreaterThanOrEqual(11 + 18);
        // 12/10 14:00 sits on the plot's right edge: half its label is cut off.
        expect(axis.filter([at(8, 0), at(10, 0), to], DAY)).toEqual([at(8, 0), at(10, 0), null]);
        // A day or less keeps every tick, as before.
        expect(timeAxis(24).filter([at(10, 0), to], 6 * HOUR)).toEqual([at(10, 0), to]);
      });

      // Jest pins the process to UTC, so the panel zone differs from it here;
      // the file also passes when run with a real TZ=America/Los_Angeles.
      test('labels follow the panel time zone, not the process one', () => {
        expect(timeAxis(72, 'utc').labels([at(8, 0), at(10, 0)], 2 * DAY)).toEqual(['12/08 00:00', '12/10 00:00']);
        // The same instants in Los Angeles (UTC-8).
        expect(timeAxis(72, 'America/Los_Angeles').labels([at(8, 0), at(10, 0)], 2 * DAY)).toEqual([
          '12/07 16:00',
          '12/09 16:00',
        ]);
      });
    });
  });
});
