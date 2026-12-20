import React, { useRef, useState } from 'react';
import { css } from '@emotion/css';
import { Button, ColorPicker, IconButton, Input, useStyles2, useTheme2 } from '@grafana/ui';
import { GrafanaTheme2 } from '@grafana/data';
import { finiteOrFallback } from 'utils';
import { Threshold } from 'types';
import { ConfirmDeleteButton, countOf } from './ConfirmDeleteButton';
import { newScaleValue } from './newItemDefaults';

interface Props {
  thresholds: Threshold[];
  mode: 'percent' | 'value';
  // Prefix for the threshold input ids: `${idPrefix}-${i}`. Each scale on the
  // page needs its own, or the duplicate-id bugs (#162, #167) come back.
  idPrefix: string;
  // Accessible name of a threshold input, from its saved value.
  ariaLabel: (threshold: Threshold) => string;
  onChange: (thresholds: Threshold[]) => void;
  // Size of the Add Scale Value button; 'sm' suits a narrow group such as a
  // scale profile's.
  buttonSize?: 'sm' | 'md';
  // The title of the dialog Clear All opens.
  clearTitle?: string;
}

// The threshold list of one color scale: one row per threshold (color, value,
// delete), plus Add Scale Value and Clear All, which asks first. Shared by
// the default scale
// (ColorForm) and every scale profile (#469).
//
// The draft below initializes once, so each scale's editor needs its own
// React key when there is more than one on the page.
export const ThresholdListEditor = ({
  thresholds,
  mode,
  idPrefix,
  ariaLabel,
  onChange,
  buttonSize = 'md',
  clearTitle = 'Clear color scale',
}: Props) => {
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  const [editedPercents, setEditedPercents] = useState(thresholds);
  // Where focus goes after the scale is cleared.
  const addValueButton = useRef<HTMLButtonElement>(null);

  const deliver = (next: Threshold[]) => {
    onChange(next);
    setEditedPercents(next);
  };

  const handleNumberChange = (e: React.FocusEvent<HTMLInputElement>, currentIndex: number) => {
    // Blank input reports NaN: keep the previous threshold instead of saving
    // it (#200).
    const next = thresholds.map((t, ti) =>
      ti === currentIndex ? { ...t, percent: finiteOrFallback(e.currentTarget.valueAsNumber, t.percent) } : t
    );
    next.sort((a, b) => a.percent - b.percent);
    deliver(next);
  };

  const handleColorChange = (color: string, index: number) => {
    deliver(thresholds.map((t, ti) => (ti === index ? { ...t, color } : t)));
  };

  // The new value goes between the two highest (newScaleValue), so it is
  // placed before the highest one and the list stays in order.
  const addNewValue = () => {
    // Named colors ("dark-red") are read as the theme draws them.
    const added = newScaleValue(thresholds, mode, (c) => theme.visualization.getColorByName(c));
    let topIndex = -1;
    thresholds.forEach((t, ti) => {
      if (Number.isFinite(t?.percent) && (topIndex < 0 || t.percent >= thresholds[topIndex].percent)) {
        topIndex = ti;
      }
    });
    const next = [...thresholds];
    const belowTop = topIndex >= 0 && added.percent < thresholds[topIndex].percent;
    next.splice(belowTop ? topIndex : next.length, 0, added);
    deliver(next);
  };

  const thresholdLabel = mode === 'value' ? 'Value' : '%';
  // The delete button's name: which scale value it removes, as its box shows
  // it ("Delete scale value 50%"), or none while the box is blank (#690).
  const deleteLabel = (percent: number) =>
    Number.isFinite(percent) ? `Delete scale value ${percent}${mode === 'value' ? '' : '%'}` : 'Delete scale value';

  return (
    <React.Fragment>
      {editedPercents.map((threshold, i) => (
        <Input
          // Explicit id: without one, Grafana 13's options-pane Field context
          // assigns every bare control the options-item id, producing
          // duplicate form field ids (#167).
          id={`${idPrefix}-${i}`}
          className={styles.item}
          type="number"
          step="0.0001"
          key={i}
          onChange={(e) => {
            // Clone the edited entry: editedPercents shares object references
            // with the saved thresholds, so an in-place write here would push
            // NaN (from a blanked input) straight into the saved options and
            // corrupt the "previous value" fallback used on blur (#200). NaN
            // in the local copy is fine: it just renders the field empty
            // while typing.
            const raw = e.currentTarget.valueAsNumber;
            setEditedPercents((prev) => prev.map((t, ti) => (ti === i ? { ...t, percent: raw } : t)));
          }}
          // A blanked field stores NaN in the draft; render it as '' so React
          // does not warn about NaN value attributes (#226).
          value={Number.isFinite(editedPercents[i].percent) ? editedPercents[i].percent : ''}
          aria-label={ariaLabel(threshold)}
          onBlur={(e) => handleNumberChange(e, i)}
          prefix={
            <div className={styles.inputPrefix}>
              <div className={styles.colorPicker}>
                <ColorPicker color={threshold.color} onChange={(color) => handleColorChange(color, i)} />
              </div>
            </div>
          }
          suffix={
            <>
              <span className={styles.unitSuffix}>{thresholdLabel}</span>
              {/* A real button, so the keyboard reaches it and a screen
                  reader names it; a bare <Icon onClick> was neither (#690). */}
              <IconButton
                name="trash-alt"
                className={styles.deleteButton}
                aria-label={deleteLabel(editedPercents[i].percent)}
                onClick={() => deliver(thresholds.filter((_, ti) => ti !== i))}
              />
            </>
          }
        />
      ))}

      <Button
        ref={addValueButton}
        variant="secondary"
        icon="plus"
        size={buttonSize}
        onClick={addNewValue}
        className={styles.addNew}
      >
        Add Scale Value
      </Button>
      {/* Away from Add, and it asks first. */}
      <div className={styles.clearAllRow}>
        <ConfirmDeleteButton
          fill="outline"
          icon="trash-alt"
          size="sm"
          disabled={thresholds.length === 0}
          title={clearTitle}
          body={`Clear ${countOf(thresholds.length, 'scale value')}?`}
          confirmText="Clear all"
          onConfirm={() => deliver([])}
          focusAfterDelete={addValueButton}
        >
          Clear All
        </ConfirmDeleteButton>
      </div>
    </React.Fragment>
  );
};

const getStyles = (theme: GrafanaTheme2) => {
  return {
    addNew: css`
      width: 100%;
      justify-content: center;
      margin: ${theme.spacing(1.25)} 0 0;
    `,
    clearAllRow: css`
      display: flex;
      justify-content: flex-end;
      margin: ${theme.spacing(1)} 0 ${theme.spacing(1.25)};
    `,
    inputPrefix: css`
      display: flex;
      align-items: center;
    `,
    // The swatch stays a 16 px dot, but its button is 24 x 24 (a clear
    // 4 px ring), so it is a big enough target (#722, WCAG 2.5.8).
    colorPicker: css`
      padding: 0 ${theme.spacing(0.5)};
      & button {
        width: 24px;
        height: 24px;
        border: 4px solid transparent !important;
        background-clip: padding-box;
        box-shadow: inset 0 0 0 1px ${theme.colors.border.medium};
      }
    `,
    // The delete button's hit area, 24 x 24 around its 16 px icon (#722).
    deleteButton: css`
      min-width: 24px;
      min-height: 24px;
    `,
    item: css`
      margin-bottom: ${theme.spacing(1)};
      &:last-child {
        margin-bottom: 0;
      }
    `,
    unitSuffix: css`
      font-size: ${theme.typography.bodySmall.fontSize};
      color: ${theme.colors.text.secondary};
      padding: 0 ${theme.spacing(0.5)};
    `,
  };
};
