import React, { memo, useMemo } from 'react';
import {
  DataFrame,
  dateTimeFormat,
  Field,
  FieldType,
  GrafanaTheme2,
  PanelData,
  systemDateFormats,
  ThemeContext,
  TimeRange,
} from '@grafana/data';
import {
  LegendDisplayMode,
  measureText,
  TimeSeries,
  TooltipDisplayMode,
  TooltipPlugin,
  UPLOT_AXIS_FONT_SIZE,
  UPlotConfigBuilder,
  useTheme2,
} from '@grafana/ui';
import { TooltipOptions } from '../types';
import { formatValueText, getTimeField, getUnitFormatter, getValueSeries } from '../utils';

interface Props {
  data: PanelData;
  queryA?: string;
  queryZ?: string;
  timeRange: TimeRange;
  timeZone: string;
  settings: TooltipOptions;
  bandwidth: number;
  units: string;
  inboundLabel: string;
  outboundLabel: string;
}

const getlinkGraphFormatter =
  (fmt_id: string) =>
  (v: any): string =>
    formatValueText(getUnitFormatter(fmt_id)(v));

// Grafana draws the axis labels in the theme's text colour, but the graph sits
// on the tooltip's own background (black by default): in the light theme the
// labels were dark grey on black and the time axis looked empty (#492). The
// time axis has no colour option (tweakAxis only reaches value axes), so the
// chart gets a copy of the theme whose text colour is the tooltip's.
const withAxisTextColor = (theme: GrafanaTheme2, textColor: string | undefined): GrafanaTheme2 =>
  textColor ? { ...theme, colors: { ...theme.colors, text: { ...theme.colors.text, primary: textColor } } } : theme;

// Grafana's time axis adds the time of day only when ticks are a day or less
// apart, and the tooltip graph is too narrow for that on longer ranges, so they
// showed dates only (#492). Over a day, every tick gets date and time, ticks are
// spaced for that wider label, and a tick whose label would run off the canvas
// is dropped. A day or less keeps Grafana's own labels. The time axis takes no
// tweakAxis, so this wraps the uPlot config Grafana's builder produces.
type PlotAxis = NonNullable<ReturnType<UPlotConfigBuilder['getConfig']>['axes']>[number];
const DAY_MS = 24 * 60 * 60 * 1000;
const X_TICK_VALUE_GAP = 18; // Grafana's gap between time axis labels
const withDateTimeTicks = (axis: PlotAxis, timeZone: string): PlotAxis => {
  const { values, space, filter } = axis;
  if (typeof values !== 'function' || typeof space !== 'function') {
    return axis;
  }
  const label = (v: number) => dateTimeFormat(v, { format: systemDateFormats.interval.hour, timeZone });
  const labelWidth = (v: number) => measureText(label(v), UPLOT_AXIS_FONT_SIZE).width;
  const overADay = (min = 0, max = 0) => max - min > DAY_MS;
  return {
    ...axis,
    space: (u, axisIdx, min, max, plotDim) =>
      overADay(min, max) ? labelWidth(max) + X_TICK_VALUE_GAP : space(u, axisIdx, min, max, plotDim),
    filter: (u, splits, ...rest) => {
      const kept = filter ? filter(u, splits, ...rest) : splits;
      if (!overADay(u.scales.x.min, u.scales.x.max)) {
        return kept;
      }
      const plotLeft = u.bbox.left / devicePixelRatio;
      return kept.map((v) => {
        if (v == null) {
          return null;
        }
        const x = plotLeft + u.valToPos(v, 'x');
        const half = labelWidth(v) / 2;
        return x - half < 0 || x + half > u.width ? null : v;
      });
    },
    values: (u, splits, ...rest) =>
      overADay(u.scales.x.min, u.scales.x.max)
        ? splits.map((v) => (v == null ? '' : label(v)))
        : values(u, splits, ...rest),
  };
};
const patchedBuilders = new WeakSet<UPlotConfigBuilder>();
const addDateTimeTicks = (builder: UPlotConfigBuilder, timeZone: string) => {
  if (patchedBuilders.has(builder)) {
    return;
  }
  patchedBuilders.add(builder);
  const getConfig = builder.getConfig.bind(builder);
  builder.getConfig = () => {
    const config = getConfig();
    config.axes = config.axes?.map((axis) => (axis.scale === 'x' ? withDateTimeTicks(axis, timeZone) : axis));
    return config;
  };
};

// Cursor position belongs to the tooltip wrapper. Keep the chart's inputs
// independent of it so pointer movement cannot rebuild Grafana's plot (#365).
export const LinkTooltipGraph = memo(function LinkTooltipGraph({
  data,
  queryA,
  queryZ,
  timeRange,
  timeZone,
  settings,
  bandwidth,
  units,
  inboundLabel,
  outboundLabel,
}: Props) {
  const theme = useTheme2();
  // Memoised: <TimeSeries> rebuilds its plot whenever its theme changes.
  const chartTheme = useMemo(() => withAxisTextColor(theme, settings.textColor), [theme, settings.textColor]);
  // Depend on the data snapshot, too: a refresh can reuse its series array.
  const { series } = data;
  // Tooltip graph series: one slim frame (time + value field) per value series
  // bound to the hovered link. Wide frames (#260) can carry both bound series —
  // or unrelated ones — inside a single frame, so matching happens per value
  // field rather than per frame, and only the matching field is graphed.
  const filteredGraphSeries: Array<{ frame: DataFrame; isInbound: boolean }> = [];
  if (queryA || queryZ) {
    for (const frame of series) {
      let valueSeries: Array<{ name: string; field: Field }> = [];
      try {
        valueSeries = getValueSeries(frame, series);
      } catch (e) {
        console.warn('Network Weathermap: Error while attempting to access query data.', e);
        continue;
      }
      const timeField = getTimeField(frame);
      for (const { name, field } of valueSeries) {
        if (name !== queryA && name !== queryZ) {
          continue;
        }
        // Grafana's <TimeSeries> requires an x field of FieldType.time and
        // crashes on hover when none exists (#364). getTimeField's epoch-ms
        // fallback returns a number-typed field (e.g. Infinity's table parser
        // leaves "Time" as a plain number), so the slim copy retypes it to
        // time — dropping the inherited display processor, which was built for
        // a number field and would render the graph-tooltip timestamp as an
        // SI-abbreviated number. Frames with no usable time axis — or where
        // the fallback is the value field itself — keep the text tooltip but
        // skip the graph.
        if (!timeField || timeField === field) {
          continue;
        }
        filteredGraphSeries.push({
          frame: {
            ...frame,
            fields: [
              timeField.type === FieldType.time
                ? timeField
                : { ...timeField, type: FieldType.time, display: undefined },
              field,
            ],
          },
          isInbound: name === queryZ,
        });
      }
    }
  }

  if (filteredGraphSeries.length === 0) {
    return null;
  }

  return (
    // The legend row below uses only inline colours, so it is unaffected.
    <ThemeContext.Provider value={chartTheme}>
      <TimeSeries
        width={250}
        height={100}
        timeRange={timeRange}
        timeZone={timeZone}
        frames={filteredGraphSeries.map(({ frame, isInbound }) => {
          const lineColor = isInbound ? settings.inboundColor : settings.outboundColor;
          // Spread each field and drop its `state` so <TimeSeries> never writes into
          // data.series. A plain spread still shares the state object, and Grafana's
          // outerJoinDataFrames deletes and recomputes state.displayName against only
          // the tooltip's frames. That corrupted the cached names used by the next
          // hover's queryA/queryZ match, node status and link values (#375, #377).
          return {
            ...frame,
            fields: frame.fields.map((f) => ({
              ...f,
              state: undefined,
              config: {
                ...f.config,
                custom: {
                  ...f.config.custom,
                  fillOpacity: 10,
                  lineColor,
                },
              },
            })),
          };
        })}
        legend={{
          calcs: [],
          displayMode: LegendDisplayMode.List,
          placement: 'bottom',
          isVisible: true,
          showLegend: false,
        }}
        tweakScale={(opts, forField: Field) => {
          // Only adjust the value (y) axis — not the time axis.
          if (forField.type !== FieldType.number) {
            return opts;
          }
          opts.softMin = 0;
          if (settings.scaleToBandwidth && bandwidth > 0) {
            opts.softMax = bandwidth;
          }
          return opts;
        }}
        tweakAxis={(opts, forField: Field) => {
          // Only format the value (y) axis — leave the time axis alone.
          if (forField.type !== FieldType.number) {
            return opts;
          }
          opts.formatValue = getlinkGraphFormatter(units);
          if (settings.textColor) {
            opts.color = settings.textColor;
          }
          return opts;
        }}
      >
        {(config, alignedDataFrame) => {
          // Runs before Grafana mounts the plot, and again for each new builder.
          addDateTimeTicks(config, timeZone);
          return (
            // Grafana's hover readout keeps the dashboard theme.
            <ThemeContext.Provider value={theme}>
              <TooltipPlugin
                config={config}
                data={alignedDataFrame}
                mode={TooltipDisplayMode.Multi}
                timeZone={timeZone}
              />
            </ThemeContext.Provider>
          );
        }}
      </TimeSeries>
      <div style={{ display: 'flex', alignItems: 'center', paddingTop: '10px' }}>
        <div
          style={{
            width: '10px',
            height: '3px',
            background: settings.inboundColor,
            paddingLeft: '5px',
            marginRight: '4px',
          }}
        ></div>
        <div style={{ fontSize: settings.fontSize }}>{inboundLabel}</div>
        <div
          style={{
            width: '10px',
            height: '3px',
            background: settings.outboundColor,
            marginLeft: '10px',
            marginRight: '4px',
          }}
        ></div>
        <div
          style={{
            fontSize: settings.fontSize,
          }}
        >
          {outboundLabel}
        </div>
      </div>
    </ThemeContext.Provider>
  );
});
