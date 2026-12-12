import React, { memo, useMemo } from 'react';
import { colorManipulator, Field, FieldType, GrafanaTheme2, PanelData, ThemeContext, TimeRange } from '@grafana/data';
import {
  LegendDisplayMode,
  measureText,
  TimeSeries,
  TooltipDisplayMode,
  TooltipPlugin,
  UPLOT_AXIS_FONT_SIZE,
  useTheme2,
} from '@grafana/ui';
import { TooltipOptions } from '../types';
import {
  formatValueText,
  getSolidFromAlphaColor,
  getUnitFormatter,
  normalizeColor,
  readByGrafana,
  safeCssColor,
} from '../utils';
import { getLinkGraphSeries } from './linkGraphSeries';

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

// The Outbound line's dash in the tooltip graph (Grafana's lineStyle).
const OUTBOUND_LINE_STYLE = { fill: 'dash' as const, dash: [6, 3] };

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

// The default In and Out line colours, for a saved one that is not a colour.
const DEFAULT_INBOUND = '#00cf00';
const DEFAULT_OUTBOUND = '#fade2a';

// A saved In or Out colour in a form Grafana's graph can draw. Grafana's
// colour helpers throw on CSS colour names ("orange", "transparent"), so the
// graph threw on every draw and drew no line at all. A colour Grafana reads
// is kept exactly as saved. Any other the browser reads as a colour is
// handed over as the browser reads it (#rrggbb or rgba()); one it doesn't
// read draws in the default colour.
const graphLineColor = (saved: unknown, fallback: string): string =>
  readByGrafana(saved) ?? normalizeColor(saved) ?? fallback;

// The plot, as far as the padding below reads it. `_splits` and `_values` are
// uPlot's ticks and labels for an axis, set before padding is computed; if a
// uPlot version lacks them, the padding stays Grafana's.
type SidesWithAxes = [boolean, boolean, boolean, boolean];
interface PaddedPlot {
  axes: Array<{ side?: number; scale?: string; _splits?: number[]; _values?: Array<string | null> }>;
  scales: Record<string, { max?: number | null } | undefined>;
  valToPos: (val: number, scaleKey: string) => number;
}

// Grafana's padding: 8 px on a side without an axis, facing an axis.
const grafanaPadding = (side: number, sidesWithAxes: SidesWithAxes) => {
  const hasCrossAxis = side % 2 ? sidesWithAxes[0] || sidesWithAxes[2] : sidesWithAxes[1] || sidesWithAxes[3];
  return sidesWithAxes[side] || !hasCrossAxis ? 0 : 8;
};

// uPlot centres each time label on its tick, and Grafana leaves 8 px right of
// the plot. A tick at the right edge, as when the time range ends on the
// hour, had half its label cut off ("20:0"). The right side's padding grows
// to fit the last label, and only then; the other sides keep Grafana's.
const lastLabelPadding = (u: PaddedPlot, padding: number): number => {
  const axis = u.axes.find((a) => a.side === 2);
  const splits = axis?._splits ?? [];
  const values = axis?._values ?? [];
  const scale = axis?.scale ?? 'x';
  const max = u.scales[scale]?.max;
  let last = Math.min(splits.length, values.length) - 1;
  while (last >= 0 && !values[last]) {
    last--;
  }
  if (last < 0 || max == null) {
    return padding;
  }
  const room = u.valToPos(max, scale) - u.valToPos(splits[last], scale);
  const overhang = measureText(String(values[last]), UPLOT_AXIS_FONT_SIZE).width / 2 - room;
  return Math.max(padding, Math.ceil(overhang) + 1);
};

// uPlot sizes a plot in up to three cycles, each laying out the axes for the
// padding the cycle before returned. The label format can depend on the room:
// a two-day range ending at midnight ends "01/01 00:00" on the wider plot and
// "01/01" on the narrower one. Fitted to each cycle's label in turn, the
// padding flipped between the two, and the last cycle drew "01/01 00:00" in
// the room for "01/01" ("01/01 00:"). So within one sizing the right padding
// never shrinks: it settles on room for the widest last label it measured.
const rightPaddingThisSizing = new WeakMap<PaddedPlot, number>();

export const timeLabelPadding = (u: PaddedPlot, side: number, sidesWithAxes: SidesWithAxes, cycleNum = 1): number => {
  const padding = grafanaPadding(side, sidesWithAxes);
  if (side !== 1) {
    return padding;
  }
  const fitted = lastLabelPadding(u, padding);
  const kept = cycleNum > 1 ? Math.max(fitted, rightPaddingThisSizing.get(u) ?? 0) : fitted;
  rightPaddingThisSizing.set(u, kept);
  return kept;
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
  const filteredGraphSeries = getLinkGraphSeries(series, queryA, queryZ);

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
                  // Outbound is dashed, so In and Out differ by more than
                  // their colors; the key below shows the same dash.
                  ...(isInbound ? {} : { lineStyle: OUTBOUND_LINE_STYLE }),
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
          // Before the plot is created: <UPlotChart> reads the config after
          // its children render.
          config.setPadding([timeLabelPadding, timeLabelPadding, timeLabelPadding, timeLabelPadding]);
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
      {/* A side (outbound colour) first, then Z, like every row above (#571). */}
      <div style={{ display: 'flex', alignItems: 'center', paddingTop: '10px' }}>
        <div
          data-testid="tooltip-graph-outbound-key"
          style={{
            width: '10px',
            height: '3px',
            // The Outbound line's dash, at the key's size.
            background: `repeating-linear-gradient(90deg, ${outboundColor} 0 4px, transparent 4px 6px)`,
            paddingLeft: '5px',
            marginRight: '4px',
          }}
        ></div>
        <div style={{ fontSize: settings.fontSize }}>{outboundLabel}</div>
        <div
          style={{
            width: '10px',
            height: '3px',
            background: inboundColor,
            marginLeft: '10px',
            marginRight: '4px',
          }}
        ></div>
        <div
          style={{
            fontSize: settings.fontSize,
          }}
        >
          {inboundLabel}
        </div>
      </div>
    </ThemeContext.Provider>
  );
});
