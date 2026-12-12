import React from 'react';
import { css } from '@emotion/css';
import { useStyles2, RadioButtonGroup } from '@grafana/ui';
import { NamedUnitPicker } from './NamedUnitPicker';
import { GrafanaTheme2, SelectableValue, StandardEditorProps } from '@grafana/data';
import { Weathermap } from 'types';
import { ThresholdListEditor } from './ThresholdListEditor';

interface Settings {
  placeholder: string;
}

interface Props extends StandardEditorProps<Weathermap, Settings> {}

export const ColorForm = (props: Props) => {
  const styles = useStyles2(getStyles);

  const { value, onChange } = props;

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
          <NamedUnitPicker label="Scale Unit" value={value.settings.scale.scaleUnit} onChange={handleScaleUnitChange} />
        </div>
      )}
      {/* The default scale's thresholds, shared with scale profiles (#469).
          Immutable update (#225): a new options object with a new scale. */}
      <ThresholdListEditor
        thresholds={value.scale}
        mode={currentMode}
        idPrefix="nwm-scale-threshold"
        ariaLabel={(threshold) => `Weathermap Threshold ${threshold.percent}`}
        onChange={(scale) => onChange({ ...value, scale })}
      />
    </React.Fragment>
  );
};

const getStyles = (theme: GrafanaTheme2) => {
  return {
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
  };
};
