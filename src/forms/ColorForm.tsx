import React from 'react';
import { css } from '@emotion/css';
import { useStyles2, IconButton, RadioButtonGroup, Switch, Tooltip } from '@grafana/ui';
import { NamedUnitPicker } from './NamedUnitPicker';
import { GrafanaTheme2, SelectableValue, StandardEditorProps } from '@grafana/data';
import { Weathermap } from 'types';
import { ThresholdListEditor } from './ThresholdListEditor';

interface Settings {
  placeholder: string;
}

const LEGEND_HELP =
  'The color legend drawn on the map. Off, it is hidden, with the legends of any scale profiles, and links keep their colors.';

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

  const handleShowLegendChange = (show: boolean) => {
    // Only "off" is saved. Turned back on, the key is set to undefined, not
    // left out: Grafana merges the new options into the old ones, where a key
    // that is left out keeps its old value. JSON drops it from the saved map.
    onChange({
      ...value,
      settings: {
        ...value.settings,
        scale: { ...value.settings.scale, showLegend: show ? undefined : false },
      },
    });
  };

  return (
    <React.Fragment>
      <h6
        style={{
          padding: '10px 0px 5px 0px',
          marginTop: '10px',
          borderTop: '1px solid var(--in-content-button-background)',
        }}
      >
        Color Scale
      </h6>
      {/* Hides the legend without clearing the thresholds, which color the
          links (#800). */}
      <div className={styles.modeRow}>
        <label htmlFor="nwm-scale-legend" className={styles.modeLabel}>
          Show Scale Legend
        </label>
        <Switch
          id="nwm-scale-legend"
          value={value.settings.scale?.showLegend !== false}
          onChange={(e) => handleShowLegendChange(e.currentTarget.checked)}
        />
        <Tooltip content={LEGEND_HELP}>
          <IconButton name="info-circle" aria-label="About the scale legend" />
        </Tooltip>
      </div>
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
