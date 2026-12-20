import React, { useLayoutEffect, useRef } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Slider, useStyles2 } from '@grafana/ui';

type SliderProps = React.ComponentProps<typeof Slider>;

/**
 * The handle's accessible name is required: without one, Grafana 12.4 names
 * every handle "Use arrow keys to change the value" and older versions leave
 * it unnamed, so a screen reader cannot tell one slider from the next.
 */
type EditorSliderProps = SliderProps & { ariaLabelForHandle: string };

const fractionDigits = (n: number) => {
  const s = String(n);
  const dot = s.indexOf('.');
  return dot < 0 ? 0 : s.length - dot - 1;
};

/**
 * How many characters a slider's number box must show: its longest value,
 * counting a minus sign and the decimals. A saved map can hold a value
 * outside the range, which the box shows as it is.
 */
export const sliderValueChars = ({
  min,
  max,
  step = 1,
  value,
}: Pick<SliderProps, 'min' | 'max' | 'step' | 'value'>): number => {
  const decimals = Math.max(fractionDigits(min), fractionDigits(max), fractionDigits(step));
  const shown = (n: number) => String(Number(n.toFixed(decimals))).length;
  // The ends and the steps next to them: with a fractional step, the value
  // just inside an end can be the longer one (9.5 beside 10).
  const near = [min, max, Math.min(max, min + step), Math.max(min, max - step)];
  const current = value !== undefined && Number.isFinite(value) ? String(value).length : 0;
  return Math.max(...near.map(shown), current);
};

/**
 * Grafana's Slider, with a number box that always shows its whole value.
 *
 * Grafana gives the box 60 px, but the box shrinks with the track beside it,
 * and in the options pane it lost up to 40 px: Scale Height 220 read "22("
 * and even two digits were cut (#543). Here it still gives way to the track
 * when the row is narrow, but never below the width of its longest value,
 * and grows for a value too long for 60 px.
 */
export const EditorSlider = (props: EditorSliderProps) => {
  const styles = useStyles2(getStyles, sliderValueChars(props));
  // The number box beside the track is Grafana's own <input>, with no id or
  // label prop before 12.x (inputId), so a field label doesn't reach it and a
  // screen reader read it as an unnamed text box (#722). It is named here,
  // after every render, with the handle's name.
  const ref = useRef<HTMLDivElement>(null);
  const name = props.ariaLabelForHandle;
  useLayoutEffect(() => {
    ref.current?.querySelectorAll('input').forEach((input) => {
      if (input.getAttribute('aria-label') !== name) {
        input.setAttribute('aria-label', name);
      }
    });
  });
  return (
    <div ref={ref} className={styles.slider}>
      <Slider {...props} />
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2, chars: number) => ({
  slider: css({
    // Grafana's number box: the element right after the track.
    '.rc-slider + div': {
      // The input's own font size, so 1ch is one 0. The rest is the input's
      // padding (8 px a side) and border (1 px a side), and 4 px of headroom:
      // some digits are wider than 0 (4 is, in Inter, and a fallback font may
      // differ), and the caret after the last digit needs 1 px.
      fontSize: theme.typography.size.md,
      minWidth: `calc(${chars}ch + ${theme.spacing.gridSize * 2 + 2 + 4}px)`,
    },
  }),
});
