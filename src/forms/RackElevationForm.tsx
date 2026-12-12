import React, { useEffect, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2, SelectableValue } from '@grafana/data';
import { Button, Field, InlineSwitch, Select, useStyles2, useTheme2 } from '@grafana/ui';
import { Weathermap } from 'types';
import {
  generateRackElevation,
  MARKER_OFFSET,
  RackDeviceRow,
  RackElevationOptions,
  RACK_DEFAULT_DEVICES,
} from 'generators/rackElevation';
import { autoOrigin, newNodeColors } from 'generators/shared';
import { zoneDefaultColor, zoneFontSize, zoneLabelLine } from 'zones';
import { GeneratedBlockActions } from './generatedBatch';
import { countOf } from './ConfirmDeleteButton';
import { GenField, getGeneratorStyles, num, optionalNum, useFieldIssues } from './generatorFields';

const ID = 'nwm-rack';
type Numbering = NonNullable<RackElevationOptions['numbering']>;
const NUMBERING_OPTIONS: Array<SelectableValue<Numbering>> = [
  { label: 'Bottom-up', value: 'bottom-up', description: 'U1 at the bottom, as most racks are labelled' },
  { label: 'Top-down', value: 'top-down', description: 'U1 at the top' },
];

interface FormState {
  rackUnits: string;
  uPx: string;
  rackWidth: string;
  numbering: Numbering;
  portHSpacing: string;
  portVSpacing: string;
  originX: string;
  originY: string;
  frame: boolean;
  title: string;
  uMarkers: boolean;
  uMarkerStep: string;
  statusColoring: boolean;
}

// A device row, with a key that stays with it when rows above are removed.
type Row = RackDeviceRow & { key: number };

interface Props {
  value: Weathermap;
  onChange: (wm: Weathermap) => void;
}

/** Generate Rack Elevation (#319): one rack of devices placed by U, appended to the map. */
export const RackElevationForm = ({ value, onChange }: Props) => {
  const styles = useStyles2(getGeneratorStyles);
  const own = useStyles2(getStyles);
  const theme = useTheme2();
  const [form, setForm] = useState<FormState>({
    rackUnits: '12',
    uPx: '24',
    rackWidth: '160',
    numbering: 'bottom-up',
    portHSpacing: '28',
    portVSpacing: '22',
    originX: '',
    originY: '',
    frame: true,
    title: 'Rack A1',
    uMarkers: true,
    uMarkerStep: '1',
    statusColoring: true,
  });
  const nextKey = useRef(RACK_DEFAULT_DEVICES.length);
  const [rows, setRows] = useState<Row[]>(RACK_DEFAULT_DEVICES.map((d, i) => ({ ...d, key: i })));
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  const setRow = (key: number, patch: Partial<RackDeviceRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const { root, issueFor, attempt } = useFieldIssues(ID);

  // After a row is removed, focus goes to the row that took its place (else
  // the one before it, else Add device), not to the page.
  const focusAfterRemove = useRef<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const target = focusAfterRemove.current;
    if (target === null) {
      return;
    }
    focusAfterRemove.current = null;
    (target ? root.current?.querySelector<HTMLElement>(`#${target}`) : addButton.current)?.focus();
  });
  const removeRow = (index: number) => {
    // Ids go by position: the row after this one takes its index.
    const target = index + 1 < rows.length ? index : index - 1;
    focusAfterRemove.current = target >= 0 ? `${ID}-devices-${target}-label` : '';
    setRows((rs) => rs.filter((_, i) => i !== index));
  };

  const grid = value.settings?.panel?.grid;
  const fontSize = value.settings?.fontSizing?.node ?? 10;
  const zoneFont = zoneFontSize(value);
  // Blank X and Y: under the map, with room for the U numbers and the
  // outline's label, so the rack covers none of the map's nodes.
  const autoPlace = (wm: Weathermap): [number, number] => {
    const [underX, underY] = autoOrigin(wm);
    return [underX + MARKER_OFFSET + 16, underY + (form.frame ? zoneLabelLine(zoneFont, false) : 0)];
  };
  const [autoX, autoY] = autoPlace(value);

  // `base` is the map the rack goes onto (without the rack a Replace takes
  // away, #722); the placeholders show where Generate would put it.
  const options = (base: Weathermap = value): RackElevationOptions => {
    const [baseX, baseY] = autoPlace(base);
    return {
      rackUnits: num(form.rackUnits),
      numbering: form.numbering,
      uPx: num(form.uPx),
      rackWidth: num(form.rackWidth),
      originX: optionalNum(form.originX) ?? baseX,
      originY: optionalNum(form.originY) ?? baseY,
      portHSpacing: num(form.portHSpacing),
      portVSpacing: num(form.portVSpacing),
      devices: rows.map((r) => {
        const height = num(r.height);
        return {
          label: r.label,
          // A 0U device has no U: its box may be left blank.
          u: height === 0 ? 1 : num(r.u),
          height,
          ports: optionalNum(r.ports) ?? 0,
          portLabel: r.portLabel,
          statusQuery: r.statusQuery,
        };
      }),
      statusColoring: form.statusColoring,
      uMarkers: form.uMarkers,
      uMarkerStep: num(form.uMarkerStep),
      frame: form.frame,
      title: form.title,
      gridSize: grid?.enabled ? grid.size : undefined,
      colors: newNodeColors(base.nodes, theme),
      markerColor: zoneDefaultColor(value, theme),
      fontSize,
      zoneFontSize: zoneFont,
    };
  };

  const field = (
    key: 'rackUnits' | 'uPx' | 'rackWidth' | 'portHSpacing' | 'portVSpacing' | 'originX' | 'originY' | 'uMarkerStep',
    label: string,
    extra: Partial<React.ComponentProps<typeof GenField>> = {}
  ) => (
    <GenField
      id={`${ID}-${key}`}
      label={label}
      value={form[key]}
      onChange={(v) => set({ [key]: v } as Partial<FormState>)}
      error={issueFor(key)}
      {...extra}
    />
  );

  const devicesIssue = issueFor('devices');
  return (
    <div ref={root} data-testid="rack-elevation-form">
      <div className={styles.pair}>
        {field('rackUnits', 'Rack size (U)', { min: 1 })}
        {field('uPx', 'Height of 1U (px)', { min: 1 })}
      </div>
      <div className={styles.pair}>
        {field('rackWidth', 'Rack width (px)', { min: 20 })}
        <Field label="Numbering" className={styles.field}>
          <Select<Numbering>
            inputId={`${ID}-numbering`}
            options={NUMBERING_OPTIONS}
            value={form.numbering}
            onChange={(v) => v?.value && set({ numbering: v.value })}
            menuShouldPortal
          />
        </Field>
      </div>

      <p className={styles.heading} id={`${ID}-devices-heading`}>
        Devices
      </p>
      <p className={styles.hint}>Height 0 puts a device on the side rail.</p>
      <div role="list" aria-labelledby={`${ID}-devices-heading`}>
        {rows.map((r, i) => {
          const f = (k: keyof RackDeviceRow) => `${ID}-devices-${i}-${k}`;
          const issue = (k: keyof RackDeviceRow) => issueFor(`devices.${i}.${k}`);
          const zeroU = r.height.trim() === '0';
          const hasPorts = (optionalNum(r.ports) ?? 0) > 0;
          const name = r.label.trim() || `device ${i + 1}`;
          return (
            <div
              key={r.key}
              role="listitem"
              aria-label={`Device ${i + 1}: ${r.label.trim() || 'unnamed'}`}
              className={own.device}
            >
              <div className={own.deviceHeader}>
                <GenField
                  id={f('label')}
                  label="Name"
                  type="text"
                  value={r.label}
                  onChange={(v) => setRow(r.key, { label: v })}
                  error={issue('label')}
                  className={own.grow}
                />
                <Button
                  variant="secondary"
                  fill="text"
                  size="sm"
                  icon="trash-alt"
                  aria-label={`Remove ${name}`}
                  tooltip={`Remove ${name} from the list`}
                  onClick={() => removeRow(i)}
                  className={own.remove}
                />
              </div>
              <div className={styles.triple}>
                <GenField
                  id={f('u')}
                  label="Lowest U"
                  value={zeroU ? '' : r.u}
                  placeholder={zeroU ? 'Rail' : undefined}
                  disabled={zeroU}
                  onChange={(v) => setRow(r.key, { u: v })}
                  error={issue('u')}
                  min={1}
                />
                <GenField
                  id={f('height')}
                  label="Height (U)"
                  value={r.height}
                  onChange={(v) => setRow(r.key, { height: v })}
                  error={issue('height')}
                  min={0}
                />
                <GenField
                  id={f('ports')}
                  label="Ports"
                  value={r.ports}
                  onChange={(v) => setRow(r.key, { ports: v })}
                  error={issue('ports')}
                  min={0}
                />
              </div>
              {hasPorts && (
                <GenField
                  id={f('portLabel')}
                  label="Port label"
                  description="{n} port number, {device} name"
                  type="text"
                  value={r.portLabel}
                  placeholder="{n}"
                  onChange={(v) => setRow(r.key, { portLabel: v })}
                  error={issue('portLabel')}
                />
              )}
              <GenField
                id={f('statusQuery')}
                label={hasPorts ? 'Port status query' : 'Status query'}
                type="text"
                value={r.statusQuery}
                placeholder={hasPorts ? 'ifOperStatus {device} {n}' : 'up{instance="{device}"}'}
                onChange={(v) => setRow(r.key, { statusQuery: v })}
              />
            </div>
          );
        })}
      </div>
      <Button
        ref={addButton}
        id={`${ID}-devices`}
        variant="secondary"
        icon="plus"
        size="sm"
        aria-describedby={devicesIssue ? `${ID}-devices-error` : undefined}
        onClick={() => {
          const key = nextKey.current++;
          setRows((rs) => [...rs, { key, label: '', u: '', height: '1', ports: '0', portLabel: '', statusQuery: '' }]);
          focusAfterRemove.current = `${ID}-devices-${rows.length}-label`;
        }}
      >
        Add device
      </Button>
      {devicesIssue && (
        <div id={`${ID}-devices-error`} className={own.error}>
          {devicesIssue}
        </div>
      )}

      <p className={styles.heading}>Layout</p>
      <div className={styles.pair}>
        {field('portHSpacing', 'Port spacing across (px)', { min: 1 })}
        {field('portVSpacing', 'Port spacing down (px)', { min: 1 })}
      </div>
      <div className={styles.pair}>
        {field('originX', 'Rack X', { placeholder: `Auto: ${autoX}` })}
        {field('originY', 'Rack Y', { placeholder: `Auto: ${autoY}` })}
      </div>
      {grid?.enabled && <p className={styles.hint}>The corner snaps to the {grid.size} px grid.</p>}
      <div className={styles.pair}>
        <Field label="Outline" description="A zone round the rack" className={styles.field}>
          <InlineSwitch
            id={`${ID}-frame`}
            value={form.frame}
            onChange={(e) => set({ frame: e.currentTarget.checked })}
          />
        </Field>
        <GenField
          id={`${ID}-title`}
          label="Outline label"
          type="text"
          value={form.title}
          disabled={!form.frame}
          placeholder="Rack"
          onChange={(v) => set({ title: v })}
        />
      </div>
      <div className={styles.pair}>
        <Field label="U numbers" description="Down the left side" className={styles.field}>
          <InlineSwitch
            id={`${ID}-uMarkers`}
            value={form.uMarkers}
            onChange={(e) => set({ uMarkers: e.currentTarget.checked })}
          />
        </Field>
        {field('uMarkerStep', 'Number every (U)', { min: 1, disabled: !form.uMarkers })}
      </div>
      <Field
        label="Status colors"
        description="Fill each device or port with a status query green when it is 1 or more, red when 0."
        className={styles.field}
      >
        <InlineSwitch
          id={`${ID}-statusColoring`}
          value={form.statusColoring}
          onChange={(e) => set({ statusColoring: e.currentTarget.checked })}
        />
      </Field>
      <GeneratedBlockActions
        value={value}
        onChange={onChange}
        noun="rack"
        generateLabel={`Generate rack (${rows.length} device${rows.length === 1 ? '' : 's'})`}
        build={(base) =>
          attempt(() => {
            const opts = options(base);
            const { nodes, zone } = generateRackElevation(opts, theme);
            const devices = opts.devices.length;
            const ports = opts.devices.reduce((sum, d) => sum + (d.ports ?? 0), 0);
            const parts = [countOf(devices, 'device'), countOf(ports, 'port')];
            if (opts.uMarkers) {
              parts.push(countOf(nodes.length - devices - ports, 'U number'));
            }
            const name = zone ? zone.label : 'a rack';
            return {
              nodes,
              zones: zone ? [zone] : [],
              summary: `${name}: ${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}, ${countOf(nodes.length, 'node')} in all`,
            };
          })
        }
      />
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  device: css`
    border: 1px solid ${theme.colors.border.weak};
    border-radius: ${theme.shape.radius.default};
    padding: ${theme.spacing(1, 1, 0)};
    margin-bottom: ${theme.spacing(1)};
  `,
  deviceHeader: css`
    display: flex;
    align-items: flex-start;
    gap: ${theme.spacing(0.5)};
  `,
  grow: css`
    flex: 1 1 auto;
    min-width: 0;
    margin-bottom: ${theme.spacing(1)};
  `,
  remove: css`
    margin-top: ${theme.spacing(2.5)};
  `,
  error: css`
    margin-top: ${theme.spacing(0.5)};
    color: ${theme.colors.error.text};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
});
