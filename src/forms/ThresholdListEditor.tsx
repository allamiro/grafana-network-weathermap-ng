import React, { useState } from 'react';
import { css } from '@emotion/css';
import { Button, ColorPicker, Icon, Input, useStyles2 } from '@grafana/ui';
import { GrafanaTheme2 } from '@grafana/data';
import { finiteOrFallback } from 'utils';
import { Threshold } from 'types';

interface Props {
  thresholds: Threshold[];
  mode: 'percent' | 'value';
  // Prefix for the threshold input ids: `${idPrefix}-${i}`. Each scale on the
  // page needs its own, or the duplicate-id bugs (#162, #167) come back.
  idPrefix: string;
  // Accessible name of a threshold input, from its saved value.
  ariaLabel: (threshold: Threshold) => string;
  onChange: (thresholds: Threshold[]) => void;
  // Size of the Add Scale Value / Clear All buttons; 'sm' fits a narrow
  // group such as a scale profile's.
  buttonSize?: 'sm' | 'md';
}

// The threshold list of one color scale: one row per threshold (color, value,
// delete), plus Add Scale Value and Clear All. Shared by the default scale
// (ColorForm) and every scale profile (#469).
//
// The draft below initializes once, so each scale's editor needs its own
// React key when there is more than one on the page.
export const ThresholdListEditor = ({ thresholds, mode, idPrefix, ariaLabel, onChange, buttonSize = 'md' }: Props) => {
  const styles = useStyles2(getStyles);
  const [editedPercents, setEditedPercents] = useState(thresholds);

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

  const addNewValue = () => {
    const last = thresholds[thresholds.length - 1];
    deliver([...thresholds, { percent: last ? last.percent + 10 : 0, color: '#ffffff' }]);
  };

  const thresholdLabel = mode === 'value' ? 'Value' : '%';
  // Small buttons size to their text, so a narrow group never clips them.
  const compact = buttonSize === 'sm';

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
              <Icon
                className={styles.trashIcon}
                name="trash-alt"
                onClick={() => deliver(thresholds.filter((_, ti) => ti !== i))}
              />
            </>
          }
        />
      ))}

      <Button
        variant="secondary"
        icon="plus"
        size={buttonSize}
        onClick={addNewValue}
        className={compact ? styles.compactButton : styles.addNew}
      >
        Add Scale Value
      </Button>
      <Button
        variant="secondary"
        icon="trash-alt"
        size={buttonSize}
        onClick={() => deliver([])}
        className={compact ? styles.compactButton : styles.clearAll}
      >
        Clear All
      </Button>
    </React.Fragment>
  );
};

const getStyles = (theme: GrafanaTheme2) => {
  return {
    addNew: css`
      width: calc(50% - 10px);
      justify-content: center;
      margin: 10px 0px;
      margin-right: 5px;
    `,
    clearAll: css`
      width: calc(50% - 10px);
      justify-content: center;
      margin: 10px 0px;
      margin-left: 5px;
    `,
    compactButton: css`
      margin: 10px 5px 10px 0px;
    `,
    inputPrefix: css`
      display: flex;
      align-items: center;
    `,
    colorPicker: css`
      padding: 0 ${theme.spacing(1)};
      &:last-child button {
        border: 1px solid ${theme.colors.border.medium} !important;
      }
    `,
    trashIcon: css`
      color: ${theme.colors.text.secondary};
      cursor: pointer;
      &:hover {
        color: ${theme.colors.text.primary};
      }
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
