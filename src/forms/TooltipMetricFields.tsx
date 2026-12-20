import React from 'react';
import { css, cx } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Button, Icon, IconButton, InlineField, Input, Tooltip, useStyles2 } from '@grafana/ui';
import { TooltipValueMapping } from '../types';
import { finiteOrFallback, MAX_DECIMALS } from '../utils';
import { SMALL_BUTTON_SIDES } from './FormDivider';

// Fields shared by the link and node editors' tooltip metrics.

// A Decimals override (#557): a whole number from 0 to MAX_DECIMALS, or empty
// for the panel's Link Value Decimal Places. Empty saves no key, so a metric
// without an override is saved exactly as before.
export const DecimalsField = ({
  id,
  label,
  tooltip,
  value,
  onChange,
}: {
  id: string;
  label: string;
  tooltip: string;
  value: number | undefined;
  onChange: (decimals: number | undefined) => void;
}) => (
  <InlineField grow label={label} tooltip={tooltip} style={{ width: '100%' }}>
    <Input
      id={id}
      type="number"
      min={0}
      max={MAX_DECIMALS}
      step={1}
      placeholder="Panel default"
      value={typeof value === 'number' ? value : ''}
      onChange={(e) => {
        const v = e.currentTarget.valueAsNumber;
        onChange(Number.isFinite(v) ? Math.min(MAX_DECIMALS, Math.max(0, Math.floor(v))) : undefined);
      }}
    />
  </InlineField>
);

// A metric's value mappings (#557): text shown instead of a coded reading,
// e.g. 6 -> Established. One compact row per mapping, value -> text -> remove,
// under one caption line, so a row fits the options pane at its default width
// (330px in Grafana 12). On a narrower pane the text and its remove button
// wrap together onto a line of their own. Removing the last mapping removes
// the key, so a metric without mappings is saved exactly as before.
export const ValueMappingsField = ({
  metric,
  mappings,
  onChange,
}: {
  // "Metric 2": names the rows' fields.
  metric: string;
  mappings: TooltipValueMapping[] | undefined;
  onChange: (mappings: TooltipValueMapping[] | undefined) => void;
}) => {
  const styles = useStyles2(getStyles);
  const list = Array.isArray(mappings) ? mappings : [];
  const update = (mi: number, change: Partial<TooltipValueMapping>) =>
    onChange(list.map((m, k) => (k === mi ? { ...m, ...change } : m)));
  return (
    <div className={styles.mappings}>
      {list.length > 0 && (
        <div className={styles.row}>
          <span className={cx(styles.value, styles.caption)}>
            Value
            <Tooltip placement="top" content="A reading of exactly this value shows the text instead." theme="info">
              <Icon tabIndex={0} name="info-circle" size="sm" aria-label="About value mappings" />
            </Tooltip>
          </span>
          <span className={cx(styles.arrow, styles.spacer)} aria-hidden="true">
            →
          </span>
          <span className={styles.caption}>Shows</span>
        </div>
      )}
      {list.map((mapping, mi) => (
        <div key={mi} className={styles.row}>
          <Input
            className={styles.value}
            type="number"
            value={mapping.value}
            aria-label={`${metric} mapping ${mi + 1} value`}
            onChange={(e) => update(mi, { value: finiteOrFallback(e.currentTarget.valueAsNumber, mapping.value) })}
          />
          <span className={styles.arrow} aria-hidden="true">
            →
          </span>
          <div className={styles.textAndRemove}>
            <Input
              className={styles.text}
              value={mapping.text}
              aria-label={`${metric} mapping ${mi + 1} text`}
              placeholder="e.g. Established"
              onChange={(e) => update(mi, { text: e.currentTarget.value })}
            />
            {/* The plain bin every mapping row removes with (#722). */}
            <IconButton
              name="trash-alt"
              tooltip={`Remove ${metric} mapping ${mi + 1}`}
              onClick={() => {
                const rest = list.filter((_, k) => k !== mi);
                onChange(rest.length > 0 ? rest : undefined);
              }}
            />
          </div>
        </div>
      ))}
      <Button
        variant="secondary"
        icon="plus"
        size="sm"
        aria-label={`Add value mapping to ${metric}`}
        onClick={() => onChange([...list, { value: 0, text: '' }])}
        style={SMALL_BUTTON_SIDES}
      >
        Add Value Mapping
      </Button>
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  mappings: css({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: theme.spacing(0.5),
    width: '100%',
    marginBottom: theme.spacing(1),
  }),
  // Value, arrow, then text and remove. The text and its remove button are
  // one group, so a narrow pane wraps them together, never the button alone.
  row: css({
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    width: '100%',
  }),
  value: css({
    flex: '0 0 72px',
    width: '72px',
  }),
  arrow: css({
    flex: '0 0 auto',
    color: theme.colors.text.secondary,
  }),
  spacer: css({
    visibility: 'hidden',
  }),
  textAndRemove: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    flex: '1 1 120px',
    minWidth: 0,
  }),
  text: css({
    flex: '1 1 auto',
    minWidth: 0,
  }),
  caption: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
    color: theme.colors.text.secondary,
  }),
});
