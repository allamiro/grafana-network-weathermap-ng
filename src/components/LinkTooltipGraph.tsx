import React, { memo, useMemo } from 'react';
import {
  colorManipulator,
  DataFrame,
  Field,
  FieldType,
  GrafanaTheme2,
  PanelData,
  ThemeContext,
  TimeRange,
} from '@grafana/data';
import { LegendDisplayMode, TimeSeries, TooltipDisplayMode, TooltipPlugin, useTheme2 } from '@grafana/ui';
import { TooltipOptions } from '../types';
import {
  formatValueText,
  getSolidFromAlphaColor,
  getTimeField,
  getUnitFormatter,
  getValueSeries,
  safeCssColor,
} from '../utils';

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
const withTooltipColors = (theme: GrafanaTheme2, settings: TooltipOptions): GrafanaTheme2 => {
  // Grafana chooses grid/tick strokes from isDark. Match the tooltip's own
  // background rather than the dashboard theme, keeping its subtle strokes.
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.fillStyle = theme.colors.background.canvas;
  ctx.fillStyle = safeCssColor(settings.backgroundColor, theme.colors.background.canvas);
  let background = getSolidFromAlphaColor(String(ctx.fillStyle), theme.colors.background.canvas);
  // Modern CSS functions may retain their syntax and alpha. Convert them to
  // an opaque sRGB pixel over the canvas before calculating luminance.
  if (!/^(?:#|rgba?\()/i.test(background)) {
    ctx.fillStyle = theme.colors.background.canvas;
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = safeCssColor(settings.backgroundColor, theme.colors.background.canvas);
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    background = `rgb(${r}, ${g}, ${b})`;
  }
  return {
    ...theme,
    isDark: colorManipulator.getLuminance(background) < 0.5,
    colors: settings.textColor
      ? { ...theme.colors, text: { ...theme.colors.text, primary: settings.textColor } }
      : theme.colors,
  };
};

// A frame the graph can't read is reported once per query and error for this
// page, as broken connection nodes are (#512): the tooltip renders again on
// every hover, and repeating the warning buries real errors (#570).
const warnedFrames = new Set<string>();
const warnUnreadableFrame = (frame: DataFrame, e: unknown) => {
  const query = frame.refId ?? frame.name ?? '';
  const key = `${query}: ${e instanceof Error ? e.message : String(e)}`;
  if (!warnedFrames.has(key)) {
    warnedFrames.add(key);
    console.warn(
      `Network Weathermap: Error while attempting to access query data${query ? ` (query ${query})` : ''}.`,
      e
    );
  }
};

// The default In and Out line colours, for a saved one that is not a colour.
const DEFAULT_INBOUND = '#00cf00';
const DEFAULT_OUTBOUND = '#fade2a';

// A saved In or Out colour in a form Grafana's graph can draw. Grafana's
// colour helpers throw on CSS colour names ("orange", "transparent"), so the
// graph threw on every draw and drew no line at all. A colour Grafana reads
// is kept exactly as saved. Any other the browser reads as a colour is
// handed over as the canvas reads it (#rrggbb or rgba()); one it doesn't
// read draws in the default colour.
const graphLineColor = (saved: unknown, fallback: string): string => {
  if (typeof saved !== 'string' || saved.trim() === '') {
    return fallback;
  }
  try {
    const channels: unknown[] = Array.from(colorManipulator.decomposeColor(saved).values);
    if (channels.length >= 3 && channels.every((v) => Number.isFinite(Number(v)))) {
      return saved;
    }
  } catch {
    // Not a colour Grafana reads: let the canvas read it.
  }
  const ctx = document.createElement('canvas').getContext('2d')!;
  // The canvas keeps its last colour for a value it can't read: set the
  // value over two different colours, and a real colour reads back the same.
  const readOver = (start: string) => {
    ctx.fillStyle = start;
    ctx.fillStyle = saved.trim().toLowerCase();
    return String(ctx.fillStyle);
  };
  const read = readOver('#010203');
  return read === readOver('#040506') && /^(?:#[0-9a-f]{6}|rgba?\()/i.test(read) ? read : fallback;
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
  const chartTheme = useMemo(
    () => withTooltipColors(theme, settings),
    // Only colours change the theme; cursor and other tooltip settings do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [theme, settings.textColor, settings.backgroundColor]
  );
  // The graph's lines and the key below draw in the same colours.
  const inboundColor = useMemo(() => graphLineColor(settings.inboundColor, DEFAULT_INBOUND), [settings.inboundColor]);
  const outboundColor = useMemo(
    () => graphLineColor(settings.outboundColor, DEFAULT_OUTBOUND),
    [settings.outboundColor]
  );
  // Depend on the data snapshot, too: a refresh can reuse its series array.
  const { series } = data;
  // Tooltip graph series: one slim frame (time + value field) per value series
  // bound to the hovered link. Wide frames (#260) can carry both bound series —
  // or unrelated ones — inside a single frame, so matching happens per value
  // field rather than per frame, and only the matching field is graphed.
  const filteredGraphSeries: Array<{ frame: DataFrame; isInbound: boolean }> = [];
  if (queryA || queryZ) {
    for (const frame of series) {
      // A query that matches nothing comes back as a frame with no fields
      // (Prometheus), and a frame may hold a time column alone. Neither has a
      // series to graph, and neither is an error: skipped, as the panel's
      // other readers of the query data skip them (#570).
      if (frame.fields.length < 2) {
        continue;
      }
      let valueSeries: Array<{ name: string; field: Field }> = [];
      try {
        valueSeries = getValueSeries(frame, series);
      } catch (e) {
        warnUnreadableFrame(frame, e);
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
          const lineColor = isInbound ? inboundColor : outboundColor;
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
            background: inboundColor,
            paddingLeft: '5px',
            marginRight: '4px',
          }}
        ></div>
        <div style={{ fontSize: settings.fontSize }}>{inboundLabel}</div>
        <div
          style={{
            width: '10px',
            height: '3px',
            background: outboundColor,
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
