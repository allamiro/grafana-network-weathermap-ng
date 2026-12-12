import React, { useState } from 'react';
import { Button, Field, InlineSwitch, Select, useStyles2, useTheme2 } from '@grafana/ui';
import { SelectableValue } from '@grafana/data';
import { Weathermap } from 'types';
import {
  generatePortGrid,
  PortGridFormValues,
  PortGridOptions,
  PortGridOrdering,
  portQueries,
  PORT_GRID_DEFAULTS,
  PORT_GRID_PRESETS,
} from 'generators/portGrid';
import { autoOrigin, newNodeColors } from 'generators/shared';
import { GeneratedBlockActions } from './generatedBatch';
import { GenField, getGeneratorStyles, num, optionalNum, useFieldIssues } from './generatorFields';

const ID = 'nwm-port-grid';
const NUMBER_FIELDS = [
  'count',
  'rows',
  'cols',
  'startNumber',
  'nodePadding',
  'hSpacing',
  'vSpacing',
  'groupSize',
  'groupGap',
] as const;
type NumberField = (typeof NUMBER_FIELDS)[number];
type FormState = Record<NumberField | 'originX' | 'originY', string> &
  Pick<PortGridFormValues, 'ordering' | 'labelPattern' | 'statusQueryTemplate' | 'statusColoring' | 'icon'>;

const toForm = (v: Partial<PortGridFormValues>): Partial<FormState> => {
  const out: Partial<FormState> = {};
  for (const [k, val] of Object.entries(v)) {
    (out as Record<string, unknown>)[k] = typeof val === 'number' ? String(val) : val;
  }
  return out;
};

const ORDER_OPTIONS: Array<SelectableValue<PortGridOrdering>> = [
  { label: 'Odd / even', value: 'odd-even', description: 'Two rows: odd ports on top, each even port below' },
  { label: 'Row by row', value: 'row-major', description: 'Left to right, then the next row' },
  { label: 'Column by column', value: 'column-major', description: 'Top to bottom, then the next column' },
];

interface Props {
  value: Weathermap;
  onChange: (wm: Weathermap) => void;
  /** The series names a status query can bind to. */
  queryNames: string[];
  iconOptions: Array<SelectableValue<string>>;
}

/** Generate Port Grid (#267): one block of port nodes, appended to the map. */
export const PortGridForm = ({ value, onChange, queryNames, iconOptions }: Props) => {
  const styles = useStyles2(getGeneratorStyles);
  const theme = useTheme2();
  const [form, setForm] = useState<FormState>({
    ...(toForm(PORT_GRID_DEFAULTS) as FormState),
    originX: '',
    originY: '',
  });
  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));
  const { root, issueFor, attempt } = useFieldIssues(ID);

  const grid = value.settings?.panel?.grid;
  const [autoX, autoY] = autoOrigin(value);
  const oddEven = form.ordering === 'odd-even';

  // `base` is the map the block goes onto (without the block a Replace takes
  // away, #722); the placeholders show where Generate would put it.
  const options = (base: Weathermap = value): PortGridOptions => {
    const [baseX, baseY] = autoOrigin(base);
    return {
      count: num(form.count),
      rows: num(form.rows),
      cols: num(form.cols),
      ordering: form.ordering,
      labelPattern: form.labelPattern.trim(),
      startNumber: num(form.startNumber),
      nodePadding: num(form.nodePadding),
      hSpacing: num(form.hSpacing),
      vSpacing: num(form.vSpacing),
      groupSize: optionalNum(form.groupSize) ?? 0,
      groupGap: optionalNum(form.groupGap) ?? 0,
      originX: optionalNum(form.originX) ?? baseX,
      originY: optionalNum(form.originY) ?? baseY,
      statusQueryTemplate: form.statusQueryTemplate.trim() || undefined,
      statusColoring: form.statusColoring,
      icon: form.icon || undefined,
      gridSize: grid?.enabled ? grid.size : undefined,
      colors: newNodeColors(base.nodes, theme),
    };
  };

  // How many of the queries the template makes are series this panel has.
  const count = num(form.count);
  const queries =
    Number.isInteger(count) && count > 0 && count <= 1000
      ? portQueries({
          count,
          labelPattern: form.labelPattern,
          startNumber: Number.isInteger(num(form.startNumber)) ? num(form.startNumber) : 1,
          statusQueryTemplate: form.statusQueryTemplate,
        })
      : [];
  const known = new Set(queryNames);
  const matched = queries.filter((q) => known.has(q)).length;

  const field = (
    key: NumberField | 'originX' | 'originY',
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

  return (
    <div ref={root} data-testid="port-grid-form">
      <p className={styles.heading} id={`${ID}-presets-label`}>
        Start from
      </p>
      <div className={styles.presets} role="group" aria-labelledby={`${ID}-presets-label`}>
        {PORT_GRID_PRESETS.map((preset) => (
          <Button key={preset.label} variant="secondary" size="sm" onClick={() => set(toForm(preset.values))}>
            {preset.label}
          </Button>
        ))}
      </div>
      <div className={styles.pair}>
        {field('count', 'Ports', { min: 1 })}
        {field('startNumber', 'First port number')}
      </div>
      <Field label="Numbering" className={styles.field}>
        <Select<PortGridOrdering>
          inputId={`${ID}-ordering`}
          options={ORDER_OPTIONS}
          value={form.ordering}
          onChange={(v) => v?.value && set({ ordering: v.value })}
          menuShouldPortal
        />
      </Field>
      <div className={styles.pair}>
        {field('rows', 'Rows', {
          min: 1,
          disabled: oddEven,
          placeholder: oddEven ? '2' : undefined,
        })}
        {field('cols', 'Columns', { min: 1, disabled: oddEven })}
      </div>
      {oddEven && (
        <p className={styles.hint}>Odd / even always has two rows, with as many columns as the ports need.</p>
      )}
      <GenField
        id={`${ID}-labelPattern`}
        label="Label pattern"
        description="{n} is the port number."
        type="text"
        value={form.labelPattern}
        placeholder="Gi1/0/{n}"
        onChange={(v) => set({ labelPattern: v })}
        error={issueFor('labelPattern')}
      />
      <div className={styles.pair}>
        {field('hSpacing', 'Spacing across (px)', { min: 1 })}
        {field('vSpacing', 'Spacing down (px)', { min: 1 })}
      </div>
      <div className={styles.pair}>
        {field('groupSize', 'Block size (columns)', { min: 0 })}
        {field('groupGap', 'Block gap (px)', { min: 0 })}
      </div>
      <div className={styles.pair}>{field('nodePadding', 'Port padding (px)', { min: 0 })}</div>
      <div className={styles.pair}>
        {field('originX', 'First port X', { placeholder: `Auto: ${autoX}` })}
        {field('originY', 'First port Y', { placeholder: `Auto: ${autoY}` })}
      </div>
      {grid?.enabled && <p className={styles.hint}>Positions and spacing snap to the {grid.size} px grid.</p>}
      <Field label="Icon" description="Optional, drawn with every port." className={styles.field}>
        <Select<string>
          inputId={`${ID}-icon`}
          options={iconOptions}
          value={form.icon || null}
          onChange={(v) => set({ icon: v?.value ?? '' })}
          placeholder="No icon"
          isClearable
          menuShouldPortal
        />
      </Field>
      <GenField
        id={`${ID}-statusQueryTemplate`}
        label="Status query"
        description="Optional. The series each port's status reads: {n} is the port number, {label} its label."
        type="text"
        value={form.statusQueryTemplate}
        placeholder="ifOperStatus {label}"
        onChange={(v) => set({ statusQueryTemplate: v })}
      />
      {queries.length > 0 && (
        <p className={styles.hint} data-testid="port-grid-query-matches">
          {matched} of {queries.length} match a series in this panel&apos;s data, e.g. {queries[0]}.
        </p>
      )}
      <Field
        label="Status colors"
        description="Fill each port green when its status is 1 or more, red when 0."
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
        noun="port grid"
        generateLabel={
          Number.isInteger(count) && count > 0 ? `Generate ${count} port${count === 1 ? '' : 's'}` : 'Generate ports'
        }
        build={(base) => attempt(() => ({ nodes: generatePortGrid(options(base), theme) }))}
      />
    </div>
  );
};
