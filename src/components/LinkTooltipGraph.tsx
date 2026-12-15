import React, { memo, useMemo, useRef } from 'react';
import { colorManipulator, FieldType, GrafanaTheme2, PanelData, ThemeContext, TimeRange } from '@grafana/data';
import { getPluginImportUtils, PanelRenderer } from '@grafana/runtime';
import { useTheme2 } from '@grafana/ui';
import { TooltipOptions } from '../types';
import { getGrafanaUnitId, getSolidFromAlphaColor, normalizeColor, readByGrafana, safeCssColor } from '../utils';
import { getLinkGraphSeries } from './linkGraphSeries';
import { TooltipTimeAxis } from './TooltipTimeAxis';

// Start loading with the map plugin so the first hover can use Grafana's cache.
export async function preloadTooltipGraph() {
  try {
    await getPluginImportUtils().importPanelPlugin('timeseries');
  } catch {
    // PanelRenderer retries on demand and displays any persistent load error.
  }
}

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

// Grafana's grid line colours, for the time axis's own lines to match the
// value axis's (UPlotAxisBuilder).
const GRID_ON_DARK = 'rgba(240, 250, 255, 0.09)';
const GRID_ON_LIGHT = 'rgba(0, 10, 23, 0.09)';

// The Outbound line's dash in the tooltip graph (Grafana's lineStyle).
const OUTBOUND_LINE_STYLE = { fill: 'dash' as const, dash: [6, 3] };

// Grafana draws the axis labels in the theme's text colour, but the graph sits
// on the tooltip's own background (black by default): in the light theme the
// labels were dark grey on black and the axis looked empty (#492). The panel
// has no option for the axis text colour, so the chart gets a copy of the
// theme whose text colour is the tooltip's.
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
  const chart = useRef<HTMLDivElement>(null);
  // Memoised: the panel rebuilds its plot whenever its theme changes.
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
      {/* The chart with its time axis: grid lines over the plot, labels under it. */}
      <div ref={chart} style={{ position: 'relative', width: 250 }}>
        <PanelRenderer
          pluginId="timeseries"
          title=""
          width={250}
          height={83}
          timeZone={timeZone}
          options={{ legend: { showLegend: false }, tooltip: { mode: 'multi' } }}
          data={{
            ...data,
            timeRange,
            series: filteredGraphSeries.map(({ frame, isInbound }) => ({
              ...frame,
              // The renderer computes display names on its own field state.
              fields: frame.fields.map((field) => ({
                ...field,
                state: undefined,
                config:
                  field.type !== FieldType.number
                    ? // Grafana's time axis cuts its last label (TooltipTimeAxis).
                      { ...field.config, custom: { ...field.config.custom, axisPlacement: 'hidden' } }
                    : {
                        ...field.config,
                        // Never SI-scaled: -0.5 dBm must not read "-500 mdBm" (#466).
                        unit: getGrafanaUnitId(units),
                        color: { mode: 'fixed', fixedColor: isInbound ? inboundColor : outboundColor },
                        custom: {
                          ...field.config.custom,
                          fillOpacity: 10,
                          // A line only, as the graph has always been drawn.
                          // The panel's default marks each sample of a sparse
                          // series, and cuts the last mark at the plot's edge.
                          showPoints: 'never',
                          axisSoftMin: 0,
                          axisSoftMax: settings.scaleToBandwidth && bandwidth > 0 ? bandwidth : undefined,
                          lineStyle: isInbound ? { fill: 'solid' } : OUTBOUND_LINE_STYLE,
                        },
                      },
              })),
            })),
          }}
        />
        <TooltipTimeAxis
          chart={chart}
          timeRange={timeRange}
          timeZone={timeZone}
          gridColor={chartTheme.isDark ? GRID_ON_DARK : GRID_ON_LIGHT}
        />
      </div>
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
