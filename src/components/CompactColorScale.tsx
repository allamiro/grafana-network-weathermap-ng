import { useStyles2, useTheme2 } from '@grafana/ui';
import { GrafanaTheme2 } from '@grafana/data';
import { css, cx } from '@emotion/css';
import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { ResolvedScale, WeathermapSettings } from 'types';
import { measureText, safeCssColor, safeCssNumber } from 'utils';
import { Box } from 'legendPlacement';
import { bandWeights, bandWidths, compactBarWidth, dockLegend, edgeTexts, Overlays, placeTicks } from 'compactLegend';
import {
  keyboardScroll,
  LEGEND_STACK_LABEL,
  legendBlockShows,
  legendFontColor,
  legendStackFocus,
  scaleBandLabel,
  scaleValueParts,
} from './ColorScale';

interface CompactColorScaleProps {
  // The legend blocks, the default scale's first, then each profile in use
  // (#469), as the full legend stacks them.
  scales: ResolvedScale[];
  settings: WeathermapSettings;
  // Profiles in use: the blocks share one stack, as in the full legend.
  stacked: boolean;
  panel: { width: number; height: number };
  // Every node's drawn boxes, in panel pixels.
  nodes: Box[];
  // The other overlays it keeps clear of when it can: the animation legend,
  // the status legend, the timestamp and the notice. Or where they end up
  // with the legend at a spot, or with no legend (overlaysAround).
  avoid: Box[] | ((box?: Box) => Overlays);
  // Where the map is drawn, in panel pixels.
  map: Box;
  // Whether a spot covers none of where the links turn: where a spot covers
  // no node, it docks at one that covers no turn either (#722).
  clear?: (box: Box) => boolean;
  // Kept clear at the bottom of the panel: the timeline bar.
  bottomReserve: number;
  // Behind the legend, a lone block or a stack of them, as behind the full
  // legend's stack (#469): the panel background color, made opaque. A lone
  // block's own background color, where one is set, wins.
  backing: string;
  // On a small panel, where it covers a node wherever it docks: hidden
  // behind the panel's Legend button, which names it by `id` (#722).
  id?: string;
  hidden?: boolean;
}

const lineHeight = (fontSize: number) => Math.ceil(fontSize * 1.3);
// Compact text is no larger than Grafana's small body text, and no larger
// than the full legend's own sizes.
const compactFont = (value: unknown, fallback: number) => {
  const size = safeCssNumber(value, fallback);
  return size > 0 ? Math.min(size, 12) : 12;
};

/**
 * The color-scale legend on a narrow panel (#545): each block one horizontal
 * bar, its band edges labelled under it, docked clear of the nodes. Keeps the
 * full legend's test ids (color-scale, color-scale-stack), so the bottom
 * overlays still keep clear of it (#544).
 */
const CompactColorScale: React.FC<CompactColorScaleProps> = ({
  scales,
  settings,
  stacked,
  panel,
  nodes,
  avoid,
  map,
  clear,
  bottomReserve,
  backing,
  id,
  hidden = false,
}) => {
  const theme = useTheme2();
  const styles = useStyles2(getStyles);
  // A stack that scrolls fades each edge that has blocks hidden past it, as
  // the full legend's stack does (#469): the bottom until it is scrolled to
  // its end, the top once it is scrolled at all. Set on the DOM, never
  // through React state, so it costs no render.
  const stackRef = useRef<HTMLDivElement>(null);
  const markFade = useCallback(() => {
    const el = stackRef.current;
    if (!el) {
      return;
    }
    const mark = (name: string, on: boolean) => (on ? el.setAttribute(name, 'true') : el.removeAttribute(name));
    mark('data-more-above', el.scrollTop > 1);
    mark('data-more-below', el.scrollHeight - el.clientHeight - el.scrollTop > 1);
    keyboardScroll(el);
  }, []);
  useLayoutEffect(markFade);
  if (!settings.scale) {
    return null;
  }
  const grid = theme.spacing.gridSize;
  const margin = grid / 2;
  const padX = grid;
  const padY = grid * 0.75;
  const titleGap = grid / 2;
  const barHeight = grid * 1.25;
  const tickGap = 2;
  const blockGap = grid / 2;
  const border = settings.scale.backgroundColor ? 1 : 0;
  const titleFont = compactFont(settings.scale.fontSizing?.title, 16);
  const tickFont = compactFont(settings.scale.fontSizing?.threshold, 12);
  const titleLine = lineHeight(titleFont);
  const tickLine = lineHeight(tickFont);
  const fontColor = legendFontColor(settings, theme);
  const barWidth = compactBarWidth(panel.width, 2 * (margin + padX + border));
  const blockWidth = barWidth + 2 * (padX + border);

  const everyBlock = scales.map((scale) => {
    const thresholds = scale.thresholds.filter((t) => t && Number.isFinite(t.percent));
    const hasTitle = scale.title !== '';
    const hasBar = thresholds.length > 0;
    const height =
      2 * (padY + border) +
      (hasTitle ? titleLine : 0) +
      (hasTitle && hasBar ? titleGap : 0) +
      (hasBar ? barHeight + tickGap + tickLine : 0);
    return { scale, thresholds, hasTitle, hasBar, height };
  });
  // A block with no bar and no title has nothing to show (#722): it is left
  // out, as the full legend leaves it out, and with no block left nothing is
  // drawn or docked.
  const blocks = everyBlock.filter((block) => legendBlockShows(block.scale.title, block.thresholds));
  if (blocks.length === 0) {
    return null;
  }
  const totalHeight = blocks.reduce((a, b) => a + b.height, 0) + blockGap * Math.max(0, blocks.length - 1);
  const dock = dockLegend({
    panel,
    size: { width: blockWidth, height: totalHeight },
    // Where the full legend's top-left corner would be.
    prefer: {
      x: (safeCssNumber(settings.scale.position?.x, 0) / 100) * panel.width,
      y: (safeCssNumber(settings.scale.position?.y, 0) / 100) * panel.height,
    },
    nodes,
    avoid,
    map,
    clear,
    margin,
    bottomReserve,
    // A stack scrolls: it may be cut short above the overlays under it, to
    // no less than its first block (so a lone block never is).
    minHeight: blocks[0]?.height,
  });
  // Measured in the font the labels are drawn in: the panel wrapper's
  // MAP_FONT_FAMILY, which they inherit, as the full legend does.
  const measure = (text: string) => measureText(text, tickFont).width;
  const textColor = css`
    color: ${fontColor};
  `;
  // Hidden, it keeps its place: where it docks is worked out as before.
  const shown = hidden ? { visibility: 'hidden' as const } : {};

  const renderBlock = (block: (typeof blocks)[number], i: number) => {
    const { scale, thresholds, hasTitle, hasBar } = block;
    const isValueMode = scale.mode === 'value';
    const widths = bandWidths(bandWeights(thresholds, scale.mode), barWidth, Math.min(grid, barWidth));
    const edges = widths.reduce((acc, w) => [...acc, acc[acc.length - 1] + w], [0]);
    const ticks = placeTicks(
      edgeTexts(thresholds, scale.mode, (v) => scaleValueParts(v, scale.unit)),
      edges,
      barWidth,
      measure,
      grid * 0.75
    );
    const geometry = stacked
      ? { width: blockWidth, height: block.height }
      : { left: dock.left, top: dock.top, width: dock.width, height: dock.height, ...shown };
    return (
      <div
        key={scale.key ?? `default-${i}`}
        id={stacked ? undefined : id}
        data-testid="color-scale"
        className={cx(
          styles.block,
          stacked ? styles.stackedBlock : styles.loneBlock,
          border > 0 &&
            css`
              background: ${safeCssColor(settings.scale.backgroundColor, 'transparent')};
              border: 1px solid ${theme.colors.border.weak};
              border-radius: ${theme.shape.radius.default};
            `,
          // A lone block with no background color of its own has the stack's
          // backing, so its small labels stay readable over links and icons.
          !stacked &&
            border === 0 &&
            css`
              background: ${backing};
              border-radius: ${theme.shape.radius.default};
            `
        )}
        style={geometry}
      >
        {hasTitle ? (
          <div
            className={cx(
              styles.title,
              textColor,
              css`
                font-size: ${titleFont}px;
                line-height: ${titleLine}px;
              `
            )}
            title={scale.title}
          >
            {scale.title}
          </div>
        ) : null}
        {hasBar ? (
          <>
            <div role="list" className={styles.bar} style={{ marginTop: hasTitle ? titleGap : 0, height: barHeight }}>
              {thresholds.map((threshold, j) => {
                const range = scaleBandLabel(thresholds, j, isValueMode, scale.signed, scale.unit);
                return (
                  <div
                    key={j}
                    role="listitem"
                    data-testid="scale-band"
                    title={range}
                    className={cx(
                      styles.band,
                      css`
                        background: ${safeCssColor(threshold.color, 'transparent')};
                      `
                    )}
                    style={{ width: widths[j] }}
                  >
                    <span className={styles.srOnly}>{range}</span>
                  </div>
                );
              })}
            </div>
            <div aria-hidden="true" className={styles.ticks} style={{ marginTop: tickGap, height: tickLine }}>
              {ticks.map((tick, j) => (
                <span
                  key={j}
                  data-testid="scale-tick"
                  className={cx(
                    styles.tick,
                    textColor,
                    css`
                      font-size: ${tickFont}px;
                      line-height: ${tickLine}px;
                    `
                  )}
                  style={{ left: tick.left }}
                >
                  {tick.text}
                </span>
              ))}
            </div>
          </>
        ) : null}
      </div>
    );
  };

  if (!stacked) {
    return renderBlock(blocks[0], 0);
  }
  return (
    <div
      ref={stackRef}
      onScroll={markFade}
      id={id}
      data-testid="color-scale-stack"
      role="group"
      aria-label={LEGEND_STACK_LABEL}
      className={cx(
        styles.stack,
        css`
          background: ${backing};
        `
      )}
      style={{ left: dock.left, top: dock.top, width: dock.width, height: dock.height, gap: blockGap, ...shown }}
    >
      {blocks.map(renderBlock)}
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  block: css`
    box-sizing: border-box;
    padding: ${theme.spacing(0.75, 1)};
    overflow: hidden;
    /* The fallback text color; the title and labels set their own. */
    color: ${theme.colors.text.primary};
  `,
  loneBlock: css`
    position: absolute;
    /* Local stacking above the map SVG, like the full legend. */
    z-index: 2;
    /* A label, like the full legend: a node, link or waypoint under it still
       takes hover, clicks and drags. Its title and bands take the pointer
       back, to show their full text. */
    pointer-events: none;
  `,
  stackedBlock: css`
    flex-shrink: 0;
  `,
  stack: css`
    position: absolute;
    /* Local stacking above the map SVG, like the full legend. */
    z-index: 2;
    display: flex;
    flex-direction: column;
    overflow-x: hidden;
    overflow-y: auto;
    border-radius: ${theme.shape.radius.default};
    /* A thin scrollbar in theme colors and soft edges, as the full legend's stack has. */
    scrollbar-width: thin;
    scrollbar-color: ${theme.colors.border.strong} transparent;
    &::-webkit-scrollbar {
      width: ${theme.spacing(0.75)};
    }
    &::-webkit-scrollbar-thumb {
      background: ${theme.colors.border.strong};
      border-radius: ${theme.shape.radius.default};
    }
    --nwm-legend-fade-top: 0px;
    --nwm-legend-fade-bottom: 0px;
    &[data-more-above='true'] {
      --nwm-legend-fade-top: ${theme.spacing(3)};
    }
    &[data-more-below='true'] {
      --nwm-legend-fade-bottom: ${theme.spacing(3)};
    }
    &[data-more-above='true'],
    &[data-more-below='true'] {
      mask-image: linear-gradient(
        to bottom,
        transparent 0,
        black var(--nwm-legend-fade-top),
        black calc(100% - var(--nwm-legend-fade-bottom)),
        transparent 100%
      );
    }
    ${legendStackFocus(theme)}
  `,
  title: css`
    font-weight: bold;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: auto;
  `,
  bar: css`
    display: flex;
    overflow: hidden;
    border-radius: ${theme.shape.radius.default};
  `,
  band: css`
    flex: none;
    height: 100%;
    pointer-events: auto;
  `,
  srOnly: css`
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  `,
  ticks: css`
    position: relative;
  `,
  tick: css`
    position: absolute;
    top: 0;
    white-space: nowrap;
  `,
});

export default CompactColorScale;
