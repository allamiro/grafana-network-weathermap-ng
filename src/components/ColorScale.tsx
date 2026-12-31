import { useStyles2, useTheme2 } from '@grafana/ui';
import { GrafanaTheme2 } from '@grafana/data';
import { css, cx } from '@emotion/css';
import React from 'react';
import { ResolvedScale, Threshold, WeathermapSettings } from 'types';
import { Spot } from 'legendPlacement';
import { contrastTextOn, getUnitFormatter, safeCssColor, safeCssNumber, sortThresholds } from 'utils';

// Format an absolute threshold value for the legend. With a scale unit set,
// route the raw number through the panel's unit formatter so it inherits the
// same automatic prefixing (Kb/s, Mb/s, Gb/s…) the link labels use (#327), and
// the same plain dBm (#466). Without a unit, keep the raw number — the pre-#327
// behavior. The number and the unit after it come apart for the compact
// legend (#545), which writes a shared unit once.
export const scaleValueParts = (value: number, unit?: string): { text: string; suffix: string } => {
  if (!unit) {
    return { text: String(value), suffix: '' };
  }
  const formatted = getUnitFormatter(unit)(value);
  return { text: formatted.text, suffix: formatted.suffix ?? '' };
};

export const formatScaleValue = (value: number, unit?: string): string => {
  const { text, suffix } = scaleValueParts(value, unit);
  return `${text}${suffix}`;
};

/**
 * The range a band covers, as the legend writes it: "25% - 50%", "75% -
 * 100%" or "100%+" in percent mode, "1 Mb/s – 1 Gb/s" or "1 Gb/s+" in value
 * mode, and "-41 dBm to -36 dBm" or "≥ 0 dBm" with signed values. Shared
 * with the compact legend (#545), which shows it on hover.
 */
export const scaleBandLabel = (
  thresholds: Threshold[],
  i: number,
  isValueMode: boolean,
  signedValues: boolean,
  unit?: string
): string => {
  const threshold = thresholds[i];
  if (isValueMode && signedValues) {
    // "-41 dBm to -36 dBm" rather than "-41 dBm – -36 dBm": an en dash
    // next to a minus sign reads as a subtraction (#461). The top band
    // is open-ended, so it reads "≥ 0 dBm".
    const current = formatScaleValue(threshold.percent, unit);
    return thresholds[i + 1] === undefined
      ? '≥ ' + current
      : current + ' to ' + formatScaleValue(thresholds[i + 1].percent, unit);
  } else if (isValueMode) {
    const current = formatScaleValue(threshold.percent, unit);
    return thresholds[i + 1] === undefined
      ? current + '+'
      : current + ' – ' + formatScaleValue(thresholds[i + 1].percent, unit);
  }
  return (
    threshold.percent +
    '%' +
    (thresholds[i + 1] === undefined
      ? threshold.percent >= 100
        ? '+'
        : ' - 100%'
      : ' - ' + thresholds[i + 1].percent + '%')
  );
};

/** What a screen reader calls a stack of legend blocks (#469, #545). */
export const LEGEND_STACK_LABEL = 'Color scale legend';

/**
 * How a stack of legend blocks shows keyboard focus: as Grafana draws focus
 * (getFocusStyles), 2px of the canvas color, then 2px of the primary color,
 * around it. Its edge fades are dropped while it has keyboard focus: a mask
 * hides everything outside the stack's box, the ring with it. Goes after the
 * fades, so it wins over them.
 */
export const legendStackFocus = (theme: GrafanaTheme2) => `
  &:focus-visible {
    mask-image: none;
    outline: 2px dotted transparent;
    outline-offset: 2px;
    box-shadow:
      0 0 0 2px ${theme.colors.background.canvas},
      0 0 0 4px ${theme.colors.primary.main};
  }
`;

/**
 * A stack of legend blocks that scrolls takes keyboard focus, so it scrolls
 * with the arrow and Page keys (Playwright's WebKit: the Page keys only):
 * WebKit's Tab doesn't stop on a scrolling box that can't take focus. One
 * that fits takes none, so Tab doesn't stop on it. Set on the DOM after
 * each layout, as the stack's edge fades are.
 */
export const keyboardScroll = (el: HTMLElement): void => {
  if (el.scrollHeight - el.clientHeight > 1 || el.scrollWidth - el.clientWidth > 1) {
    el.tabIndex = 0;
  } else {
    el.removeAttribute('tabindex');
  }
};

/**
 * The legend's text color: the scale's font color when one is set (#278),
 * otherwise automatic contrast against the panel background color (best
 * effort: it cannot see background images or the map underneath).
 */
export const legendFontColor = (settings: WeathermapSettings, theme: GrafanaTheme2): string => {
  const contrastColor = contrastTextOn(settings.panel.backgroundColor, theme);
  // Checked before it is written into the scale's rules, so a hand-edited
  // value cannot close a rule and style the rest of the page.
  return settings.scale.fontColor ? safeCssColor(settings.scale.fontColor, contrastColor) : contrastColor;
};

/**
 * Whether a legend block has something to show (#722): a band to draw, or a
 * title. A title of nothing but space is no title: it draws nothing. A block
 * with neither is not drawn at all, in the full legend, the stack of blocks
 * or the compact bar: it was an empty box that the other legends kept clear
 * of. That is the state the editor's Clear All leaves on a map with no Scale
 * Title; a map that keeps its scale hides the legend with Show Scale Legend
 * (#800). A background color alone is nothing to show either.
 */
export const legendBlockShows = (title: unknown, bands: unknown): boolean =>
  (Array.isArray(bands) && bands.length > 0) ||
  !(title === undefined || title === null || (typeof title === 'string' && title.trim() === ''));

/**
 * The title and the bands a block of the full legend draws, from what the
 * panel gives it: a scale profile's own (#469), else the default scale's.
 * Signed-value maps (#461) list the bands low to high, the order the link
 * colors are resolved in, even when the saved scale is not sorted. Other
 * maps keep the saved order, exactly as before. A profile's thresholds come
 * sorted already.
 */
export const legendBlockOf = ({
  thresholds,
  settings,
  scale,
}: Pick<ColorScaleProps, 'thresholds' | 'settings' | 'scale'>): { title: unknown; bands: Threshold[] } => ({
  title: scale ? scale.title : settings.scale?.title,
  bands: scale ? scale.thresholds : settings.link?.signedValues === true ? sortThresholds(thresholds) : thresholds,
});

interface ColorScaleProps {
  thresholds: Threshold[];
  settings: WeathermapSettings;
  // Where the panel moved the legend to keep it inside the panel (#620), in
  // pixels, in place of its saved position. Unset while it fits there.
  spot?: Spot;
  // A scale profile's block (#469): its own thresholds (already sorted),
  // mode, unit, signed switch and title. Position, size, fonts and colors
  // still come from settings.scale. Absent = the default block, read from
  // settings exactly as before.
  scale?: ResolvedScale;
  // Placed in the stack of legend blocks (#469), which carries the
  // position and keeps the legend inside the panel.
  stacked?: boolean;
}

// TODO: Fix auto-updating to scale that happens before we've had onBlur called on the ColorForm.
const ColorScale: React.FC<ColorScaleProps> = (props: ColorScaleProps) => {
  const { settings, scale } = props;
  const signedValues = scale ? scale.signed : settings.link?.signedValues === true;
  const { title, bands: thresholds } = legendBlockOf(props);
  const isValueMode = scale ? scale.mode === 'value' : settings.colorScaleMode === 'value';
  const unit = scale ? scale.unit : settings.scale?.scaleUnit;
  const styles = useStyles2(getStyles);
  const theme = useTheme2();

  // Calculate the height of a scale's sub-rectangle
  const scaleHeights: { [num: number]: string } = {};

  if (settings.scale) {
    // Double check scale existence, since sometimes it doesn't before we get here.
    const minBandHeight = (settings.scale.fontSizing?.threshold ?? 12) + 4;

    if (scale) {
      // A profile's block is compact (#469): every band at the minimum
      // height, so a stack of profiles stays short and covers less map.
      thresholds.forEach((_, i) => {
        scaleHeights[i] = minBandHeight.toString() + 'px';
      });
    } else if (isValueMode || thresholds.length === 0) {
      thresholds.forEach((_, i) => {
        scaleHeights[i] =
          Math.max(settings.scale.size.height / Math.max(thresholds.length, 1), minBandHeight).toString() + 'px';
      });
    } else {
      const maxThreshold = thresholds[thresholds.length - 1]?.percent ?? 100;
      const ceiling = Math.max(101, maxThreshold + 1);
      thresholds.forEach((threshold, i) => {
        const current: number = threshold.percent;
        const next: number = thresholds[i + 1] !== undefined ? thresholds[i + 1].percent : ceiling;
        let height: number = ((next - current) / ceiling) * settings.scale.size.height;
        height = Math.max(height, minBandHeight);
        scaleHeights[i] = height.toString() + 'px';
      });
    }
  }

  // Nothing to show (#722): no element at all, so nothing measures an empty
  // box or keeps clear of it.
  if (!legendBlockShows(title, thresholds)) {
    return <React.Fragment />;
  }

  if (settings.scale && settings.scale.fontSizing) {
    // Explicit font color wins (#278); otherwise keep the automatic contrast
    // against the panel background color (best effort — it cannot see
    // background images or the map content underneath).
    const fontColor = legendFontColor(settings, theme);
    // Saved values below are checked before they are written into the scale's
    // rules, so a hand-edited value cannot close a rule and style the rest of
    // the page. Valid values pass through unchanged.
    const titleSize = safeCssNumber(settings.scale.fontSizing.title, 16);
    const thresholdSize = safeCssNumber(settings.scale.fontSizing.threshold, 12);
    const boxWidth = safeCssNumber(settings.scale.size.width, 50);
    return (
      <div
        data-testid="color-scale"
        style={props.spot}
        className={cx(
          styles.colorScaleContainer,
          css`
            top: ${safeCssNumber(settings.scale.position.y, 0)}%;
            left: ${safeCssNumber(settings.scale.position.x, 0)}%;
          `,
          settings.scale.backgroundColor
            ? css`
                background: ${safeCssColor(settings.scale.backgroundColor, 'transparent')};
                border: 1px solid ${theme.colors.border.weak};
                border-radius: ${theme.shape.radius.default};
              `
            : css``,
          // In the stack of legend blocks (#469) the stack carries the
          // position, and a block keeps its size when the stack scrolls.
          // Added last, and only then, so a lone default block's class (and
          // its hash) is exactly as before.
          props.stacked &&
            css`
              top: 0;
              left: 0;
              flex-shrink: 0;
            `
        )}
      >
        <div
          className={cx(
            styles.colorBoxTitle,
            css`
              font-size: ${titleSize}px;
              color: ${fontColor};
            `,
            // A profile's title is user text of any length: one line, cut
            // with an ellipsis, the full text on hover (#469). The default
            // block's title is unchanged.
            scale && styles.profileTitle
          )}
          title={scale ? scale.title : undefined}
        >
          {scale ? scale.title : settings.scale.title}
        </div>
        {thresholds.map((threshold, i) => {
          const label = scaleBandLabel(thresholds, i, isValueMode, signedValues, unit);
          return (
            <div className={styles.colorScaleItem} key={i} data-testid="scale-item">
              <span
                className={cx(
                  styles.colorBox,
                  css`
                    background: ${safeCssColor(threshold.color, 'transparent')};
                    height: ${scaleHeights[i]};
                    width: ${boxWidth}px;
                  `
                )}
              ></span>
              <span
                className={cx(
                  styles.colorLabel,
                  css`
                    font-size: ${thresholdSize}px;
                    color: ${fontColor};
                  `
                )}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>
    );
  } else {
    return <React.Fragment />;
  }
};

const getStyles = (theme: GrafanaTheme2) => {
  return {
    colorScaleContainer: css`
      position: relative;
      padding: ${theme.spacing(1.25)};
      display: flex;
      flex-direction: column;
      /*
        Inherited only: the title and every threshold label set their own color
        (an explicit fontColor, or automatic contrast against the panel
        background). This is the fallback for anything that does not, and is a
        theme token rather than a literal so it follows light/dark switching.
      */
      color: ${theme.colors.text.primary};
      /* Local stacking above the map SVG — not an overlay layer, so no
         theme.zIndex token applies. */
      z-index: 2;
      width: fit-content;
      /* A label only, like the status and animation legends and the corner
         timestamp: a node or link under it still takes hover and clicks. */
      pointer-events: none;
    `,
    colorBoxTitle: css`
      font-weight: bold;
      padding: ${theme.spacing(0.625, 0)};
    `,
    profileTitle: css`
      max-width: 14em;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    `,
    colorScaleItem: css`
      display: flex;
      align-items: center;
    `,
    colorBox: css`
      margin-right: ${theme.spacing(0.625)};
    `,
    colorLabel: css`
      line-height: normal;
      white-space: nowrap;
    `,
  };
};

export default ColorScale;
