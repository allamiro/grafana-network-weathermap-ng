import React, { useRef, useState } from 'react';
import { css } from '@emotion/css';
import { Button, Input, ColorPicker, Icon, useStyles2, RadioButtonGroup, UnitPicker } from '@grafana/ui';
import { GrafanaTheme2, SelectableValue, StandardEditorProps } from '@grafana/data';
import { finiteOrFallback } from 'utils';
import { Weathermap } from 'types';
import { ConfirmDeleteButton, countOf } from './ConfirmDeleteButton';

interface Settings {
  placeholder: string;
}

interface Props extends StandardEditorProps<Weathermap, Settings> {}

export const ColorForm = (props: Props) => {
  const styles = useStyles2(getStyles);
  // Where focus goes after the scale is cleared.
  const addValueButton = useRef<HTMLButtonElement>(null);

  const { value, onChange } = props;

  const handleNumberChange = (e: any, currentIndex: number) => {
    // Immutable update (#225); blank input reports NaN — keep the previous
    // threshold instead of saving it (#200).
    const scale = value.scale.map((t, ti) =>
      ti === currentIndex
        ? { ...t, percent: finiteOrFallback(e.currentTarget.valueAsNumber, t.percent) }
        : t
    );
    scale.sort((a, b) => a.percent - b.percent);
    onChange({ ...value, scale });
    setEditedPercents(scale);
  };

  const handleColorChange = (color: any, index: number) => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.scale[index].color = color;
    onChange(weathermap);
    setEditedPercents(weathermap.scale);
  };

  const addNewValue = () => {
    let weathermap: Weathermap = structuredClone(value);
    if (value.scale.length === 0) {
      weathermap.scale.push({
        percent: 0,
        color: '#ffffff',
      });
    } else {
      weathermap.scale.push({
        percent: weathermap.scale[weathermap.scale.length - 1].percent + 10,
        color: '#ffffff',
      });
    }
    onChange(weathermap);
    setEditedPercents(weathermap.scale);
  };

  const clearValues = () => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.scale = [];
    onChange(weathermap);
    setEditedPercents(weathermap.scale);
  };

  const handleDeletePercent = (currentIndex: number) => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.scale.splice(currentIndex, 1);
    onChange(weathermap);
    setEditedPercents(weathermap.scale);
  };

  const [editedPercents, setEditedPercents] = useState(value.scale);

  const scaleModeOptions: Array<SelectableValue<'percent' | 'value'>> = [
    { label: 'Percentage', value: 'percent' },
    { label: 'Absolute Value', value: 'value' },
  ];

  const currentMode = value.settings.colorScaleMode ?? 'percent';

  const handleModeChange = (mode: 'percent' | 'value') => {
    // Clone instead of mutating props.value so the editor re-renders and the
    // selected indicator follows (#162).
    onChange({ ...value, settings: { ...value.settings, colorScaleMode: mode } });
  };

  const handleScaleUnitChange = (unit: string | undefined) => {
    // Immutable update so the editor re-renders (#162); scaleUnit lives on the
    // scale settings block alongside title/position/colors.
    onChange({
      ...value,
      settings: { ...value.settings, scale: { ...value.settings.scale, scaleUnit: unit } },
    });
  };

  const thresholdLabel = currentMode === 'value' ? 'Value' : '%';

  return (
    <React.Fragment>
      <h6
        style={{
          padding: '10px 0px 5px 5px',
          marginTop: '10px',
          borderTop: '1px solid var(--in-content-button-background)',
        }}
      >
        Color Scale
      </h6>
      <div className={styles.modeRow}>
        <span className={styles.modeLabel}>Scale Mode</span>
        {/* Stable id: without it @grafana/ui regenerates the radio input ids on
            every render, breaking label/input pairing and duplicating ids (#162). */}
        <RadioButtonGroup
          id="nwm-color-scale-mode"
          options={scaleModeOptions}
          value={currentMode}
          onChange={handleModeChange}
          size="sm"
        />
      </div>
      {/* Absolute Value legend labels can inherit the same automatic unit
          prefixing (Kb/s, Mb/s, Gb/s…) as link labels (#327). Only meaningful
          in value mode — percentages never carry a unit. */}
      {currentMode === 'value' && (
        <div className={styles.modeRow}>
          <span className={styles.modeLabel}>Scale Unit</span>
          <UnitPicker value={value.settings.scale.scaleUnit} onChange={handleScaleUnitChange} />
        </div>
      )}
      {editedPercents.map((threshold, i) => (
        <Input
          // Explicit id: without one, Grafana 13's options-pane Field context
          // assigns every bare control the options-item id, producing
          // duplicate form field ids (#167).
          id={`nwm-scale-threshold-${i}`}
          className={styles.item}
          type="number"
          step="0.0001"
          key={i}
          onChange={(e) => {
            // Clone the edited entry: editedPercents shares object references
            // with value.scale, so an in-place write here would push NaN (from
            // a blanked input) straight into the saved options and corrupt the
            // "previous value" fallback used on blur (#200). NaN in the local
            // copy is fine — it just renders the field empty while typing.
            const raw = e.currentTarget.valueAsNumber;
            setEditedPercents((prev) => prev.map((t, ti) => (ti === i ? { ...t, percent: raw } : t)));
          }}
          // A blanked field stores NaN in the draft; render it as '' so React
          // does not warn about NaN value attributes (#226).
          value={Number.isFinite(editedPercents[i].percent) ? editedPercents[i].percent : ''}
          aria-label={`Weathermap Threshold ${threshold.percent}`}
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
              <Icon className={styles.trashIcon} name="trash-alt" onClick={() => handleDeletePercent(i)} />
            </>
          }
        />
      ))}

      <Button
        ref={addValueButton}
        variant="secondary"
        icon="plus"
        size="md"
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
          disabled={value.scale.length === 0}
          title="Clear color scale"
          body={`Clear ${countOf(value.scale.length, 'scale value')}?`}
          confirmText="Clear all"
          onConfirm={clearValues}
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
    nodeLabel: css`
      margin: 0px 0px;
    `,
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
    nodeSelect: css`
      margin: 5px 0px;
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
    modeRow: css`
      display: flex;
      align-items: center;
      gap: ${theme.spacing(1)};
      margin-bottom: ${theme.spacing(1)};
    `,
    modeLabel: css`
      font-size: ${theme.typography.bodySmall.fontSize};
      color: ${theme.colors.text.secondary};
      white-space: nowrap;
    `,
    unitSuffix: css`
      font-size: ${theme.typography.bodySmall.fontSize};
      color: ${theme.colors.text.secondary};
      padding: 0 ${theme.spacing(0.5)};
    `,
  };
};
