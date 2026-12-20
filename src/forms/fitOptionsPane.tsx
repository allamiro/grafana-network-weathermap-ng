import React from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';

/**
 * Keeps an options editor inside Grafana's options pane without hiding values.
 *
 * Grafana's InlineField gives its control the control's natural width
 * (`flex: 1 0 auto`) next to a label that never shrinks, so a long label
 * ("Link Offset (parallel links)", "Metric 1 Value Display Mode") pushes the
 * control up to 70 px past the pane's edge, where its value and clear button
 * are cut off. Here a control that does not fit beside its label moves under
 * it instead, so values stay readable.
 */
export function fitOptionsPane<P extends object>(Editor: React.ComponentType<P>): React.ComponentType<P> {
  const Fitted = (props: P) => {
    const styles = useStyles2(getStyles);
    return (
      <div className={styles.fit}>
        <Editor {...props} />
      </div>
    );
  };
  Fitted.displayName = `FitOptionsPane(${Editor.displayName ?? Editor.name})`;
  return Fitted;
}

const getStyles = (theme: GrafanaTheme2) => ({
  fit: css`
    min-width: 0;
    /* One column, one right edge (#722): a field or a color row in the column
       runs to its edge, as the headings and buttons do. Grafana gives each a
       4 px right margin, for fields side by side in a row. */
    & > div:has(> label + div),
    & > label {
      margin-right: 0;
    }
    /* An InlineField (a label, then the box holding its control) may put its
       control on a line of its own, under the label. */
    div:has(> label + div) {
      flex-wrap: wrap;
      row-gap: ${theme.spacing(0.5)};
    }
    /* A select or slider keeps its full width: it moves under its label when
       it does not fit beside it, and shrinks only when it is wider than the
       whole pane. */
    label + div {
      flex-shrink: 1;
      min-width: 0;
    }
    /* A text or number input reads fine at 140 px, so it stays beside its
       label down to that width before it moves under it. A radio group
       (a metric's Scope) can't shrink, so like a select it moves under its
       label when it does not fit beside it. */
    label + div:has(input:not([type='checkbox']):not([type='radio'])):not(:has([role='combobox'], .rc-slider)) {
      flex-grow: 1;
      flex-basis: 140px;
    }
    /* A slider needs a track to drag: beside a long label ("Minimum Label
       Size (px)", "A Port Label Offset %") it had 34 to 48 px, so there it
       moves under its label and takes the whole row (#722). */
    label + div:has(.rc-slider) {
      flex-grow: 1;
      flex-basis: 128px;
    }
    /* Long placeholders end in an ellipsis instead of being cut mid-word
       (not in a slider's number box, where it would hide the digits). */
    label + div:not(:has(.rc-slider)) input {
      text-overflow: ellipsis;
    }
    [id$='-placeholder'] {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  `,
});
