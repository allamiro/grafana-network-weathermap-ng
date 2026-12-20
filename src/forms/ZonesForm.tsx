import React, { useEffect, useMemo, useRef, useState } from 'react';
import { css, cx } from '@emotion/css';
import {
  Button,
  ColorPicker,
  ConfirmModal,
  ControlledCollapse,
  Field,
  Icon,
  InlineSwitch,
  Input,
  Label,
  MultiSelect,
  Select,
  Tooltip,
  useStyles2,
  useTheme2,
} from '@grafana/ui';
import { GrafanaTheme2, SelectableValue, StandardEditorProps } from '@grafana/data';
import { v4 as uuidv4 } from 'uuid';
import { Link, Node, Weathermap, Zone } from 'types';
import { finiteOrFallback, finitePosition } from 'utils';
import {
  editorZoneBox,
  readZones,
  zoneArea,
  zoneDefaultColor,
  zoneLabelPosition,
  zoneLine,
  zoneNodeIds,
  zonePadding,
  ZONE_DOWN_COLOR,
  ZONE_PADDING,
  ZoneLabelPosition,
  ZoneLine,
} from 'zones';
import { getTemplateSrv } from '@grafana/runtime';
import { FormDivider } from './FormDivider';
import { UrlField } from './UrlField';

interface Props extends StandardEditorProps<Weathermap, { placeholder: string }> {}

type Area = NonNullable<Zone['area']>;

const LINE_OPTIONS: Array<SelectableValue<ZoneLine>> = [
  { label: 'Dashed', value: 'dashed' },
  { label: 'Dotted', value: 'dotted' },
  { label: 'Solid', value: 'solid' },
];

const LABEL_POSITION_OPTIONS: Array<SelectableValue<ZoneLabelPosition>> = [
  { label: 'Top left', value: 'top-left' },
  { label: 'Top right', value: 'top-right' },
  { label: 'Bottom left', value: 'bottom-left' },
  { label: 'Bottom right', value: 'bottom-right' },
];

const PICKER_ID = 'nwm-zone-picker';

// JSON drops undefined, so a cleared option is removed rather than saved.
const compact = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

// The editor shows a zone as fixed once it has an area and no nodes, which is
// also when the panel draws it from its area.
const isFixedInEditor = (z: Zone) => zoneNodeIds(z).length === 0 && zoneArea(z) !== null;

/**
 * The node list for a zone: devices only (a VIA point has no box to wrap), in
 * map order. Nodes that share a name are told apart: by a neighbour no other
 * node of that name has ("ONT (next to Splitter)"), or, when that doesn't
 * separate them all, by number in map order ("Subscriber 1", "Subscriber 2").
 * Their ids are in the description either way. One pass over the nodes and
 * links, so a map with many same-named devices stays quick.
 */
const nodeOptionsFor = (nodes: Node[], links: Link[]): Array<SelectableValue<string>> => {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nameOf = (id: string) => {
    const n = byId.get(id);
    return n ? n.label || n.id : id;
  };
  // Each node's neighbours by name, in link order.
  const neighbours = new Map<string, string[]>();
  const addNeighbour = (id: string, name: string) => {
    const list = neighbours.get(id);
    if (list) {
      list.push(name);
    } else {
      neighbours.set(id, [name]);
    }
  };
  links.forEach((l) => {
    const ends = l.nodes;
    const [a, b] = [ends?.[0]?.id, ends?.[1]?.id];
    if (a && b) {
      addNeighbour(a, nameOf(b));
      if (b !== a) {
        addNeighbour(b, nameOf(a));
      }
    }
  });
  const devices = nodes.filter((n) => !n.isConnection);
  const groups = new Map<string, Node[]>();
  devices.forEach((n) => {
    const name = n.label || n.id;
    const group = groups.get(name);
    if (group) {
      group.push(n);
    } else {
      groups.set(name, [n]);
    }
  });
  const options = new Map<Node, SelectableValue<string>>();
  groups.forEach((group, name) => {
    if (group.length === 1) {
      options.set(group[0], { label: name, value: group[0].id });
      return;
    }
    // How many nodes of this name have each neighbour: a hint is a neighbour
    // only one of them has.
    const holders = new Map<string, number>();
    group.forEach((o) => new Set(neighbours.get(o.id)).forEach((nb) => holders.set(nb, (holders.get(nb) ?? 0) + 1)));
    const hints = group.map((o) => neighbours.get(o.id)?.find((nb) => holders.get(nb) === 1));
    const byNeighbour = hints.every(Boolean);
    group.forEach((o, i) =>
      options.set(o, {
        label: byNeighbour ? `${name} (next to ${hints[i]})` : `${name} ${i + 1}`,
        value: o.id,
        description: o.id,
      })
    );
  });
  return devices.map((n) => options.get(n)!);
};

/**
 * Zones (#530): add, duplicate and delete zones, and edit each one. A new
 * zone fits a box around the nodes picked for it; Fixed Area draws it at an
 * X/Y/Width/Height instead. Every change goes out as a new map through
 * onChange; props.value is never written.
 */
export const ZonesForm = ({ value, onChange, context }: Props) => {
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  const [currentId, setCurrentId] = useState<string | null>(null);
  // The zone whose Delete is waiting for an answer in the confirm dialog.
  const [pendingDelete, setPendingDelete] = useState<Zone | null>(null);
  // Zones whose Fixed Area was turned off with no node inside the area. They
  // keep their area (and stay drawn) until nodes are picked for them.
  const [awaitingNodes, setAwaitingNodes] = useState<string[]>([]);
  // For a zone switched to Fixed Area here: its nodes before, and the area it
  // got. Switching back with the area unedited restores those nodes, rather
  // than picking up whatever happens to sit in a default area.
  const [switchedOn, setSwitchedOn] = useState<Record<string, { nodes: string[]; area: Area }>>({});
  // Where focus goes once the confirm dialog closes. After a delete, the
  // zone's editor, and the Delete Zone button with it, is gone: the zone
  // picker, now showing the zone that took its place, or Add Zone when none
  // is left. After Cancel or Escape, back to Delete Zone: Grafana's dialog
  // doesn't always give focus back (12.4 leaves it on the page). Moved after
  // the render that closes the dialog.
  const focusAfterDelete = useRef<'picker' | 'add' | 'delete' | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  // Holds the zone picker. Reached through a ref, not a document-wide lookup
  // (src/plugin.test.ts): Grafana's Select has no ref to its input.
  const pickerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = focusAfterDelete.current;
    if (!target) {
      return;
    }
    focusAfterDelete.current = null;
    (target === 'add'
      ? addButtonRef.current
      : target === 'delete'
        ? deleteButtonRef.current
        : pickerRef.current?.querySelector<HTMLElement>(`#${PICKER_ID}`)
    )?.focus();
  });
  const isAwaitingNodes = (z: Zone) => awaitingNodes.includes(z.id);
  const stopAwaiting = (z: Zone) => setAwaitingNodes((ids) => ids.filter((id) => id !== z.id));

  // Labels are measured as the panel draws them, with variables resolved.
  const interpolate = (s: string): string =>
    context?.replaceVariables ? context.replaceVariables(s) : (getTemplateSrv()?.replace(s) ?? s);

  const zones = readZones(value);
  const current = zones.find((z) => z.id === currentId);
  const nodeOptions = useMemo(() => nodeOptionsFor(value.nodes, value.links), [value.nodes, value.links]);
  const knownIds = new Set(nodeOptions.map((o) => o.value));

  const setZones = (next: Zone[]) => onChange({ ...value, zones: next });
  const update = (id: string, patch: Partial<Zone>) =>
    setZones(zones.map((z) => (z.id === id ? compact({ ...z, ...patch }) : z)));
  const updateStyle = (z: Zone, patch: NonNullable<Zone['style']>) => {
    const style = compact({ ...(z.style ?? {}), ...patch });
    update(z.id, { style: Object.keys(style).length > 0 ? style : undefined });
  };

  const addZone = () => {
    const zone: Zone = { id: uuidv4(), label: `Zone ${zones.length + 1}`, nodes: [] };
    setZones([...zones, zone]);
    setCurrentId(zone.id);
  };

  const duplicateZone = (z: Zone) => {
    const copy: Zone = { ...structuredClone(z), id: uuidv4(), label: `${z.label} copy` };
    const area = zoneArea(z);
    if (isFixedInEditor(z) && area) {
      // Offset, as a duplicated node is, so the copy isn't hidden under it.
      copy.area = { x: area.x1 + 20, y: area.y1 + 20, width: area.x2 - area.x1, height: area.y2 - area.y1 };
    }
    setZones([...zones, copy]);
    setCurrentId(copy.id);
  };

  const deleteZone = (z: Zone) => {
    const index = zones.findIndex((other) => other.id === z.id);
    const rest = zones.filter((other) => other.id !== z.id);
    // The last zone clears the key, so the map saves as it did before zones.
    // An explicit undefined, not a missing key: Grafana merges an options
    // change into the old options, where a missing key keeps its old value
    // (the deleted zone would stay).
    onChange({ ...value, zones: rest.length > 0 ? rest : undefined });
    // The zone after it opens, or the one before when it was the last.
    const next = rest[Math.min(index, rest.length - 1)];
    setCurrentId(next ? next.id : null);
    focusAfterDelete.current = next ? 'picker' : 'add';
  };

  // Fixed Area on: the area starts where the fit box was drawn. Off: the zone
  // fits the nodes whose centres are inside the area. With none inside, it
  // keeps its area until nodes are picked, so turning the switch off and on
  // again gets the same area back.
  const setFixed = (z: Zone, fixed: boolean) => {
    if (fixed) {
      if (isAwaitingNodes(z)) {
        // Still saved as this area: nothing to change.
        stopAwaiting(z);
        return;
      }
      const panel = value.settings.panel;
      const kept = zoneArea(z);
      const area: Area =
        editorZoneBox(z, value, theme, interpolate) ??
        (kept
          ? { x: kept.x1, y: kept.y1, width: kept.x2 - kept.x1, height: kept.y2 - kept.y1 }
          : {
              x: Math.round(-panel.offset.x + panel.panelSize.width / 2 - 100),
              y: Math.round(-panel.offset.y + panel.panelSize.height / 2 - 75),
              width: 200,
              height: 150,
            });
      update(z.id, { nodes: [], area });
      setSwitchedOn((m) => ({ ...m, [z.id]: { nodes: zoneNodeIds(z), area } }));
      return;
    }
    const area = zoneArea(z)!;
    const before = switchedOn[z.id];
    setSwitchedOn(({ [z.id]: _, ...rest }) => rest);
    if (
      before &&
      before.area.x === area.x1 &&
      before.area.y === area.y1 &&
      before.area.width === area.x2 - area.x1 &&
      before.area.height === area.y2 - area.y1
    ) {
      update(z.id, { nodes: before.nodes, area: undefined });
      return;
    }
    const inside = value.nodes.filter((n) => {
      const [x, y] = finitePosition(n.position);
      return !n.isConnection && x >= area.x1 && x <= area.x2 && y >= area.y1 && y <= area.y2;
    });
    if (inside.length === 0) {
      setAwaitingNodes((ids) => [...ids, z.id]);
      return;
    }
    update(z.id, { nodes: inside.map((n) => n.id), area: undefined });
  };

  const setArea = (z: Zone, key: keyof Area, raw: number) => {
    const area = zoneArea(z)!;
    const was: Area = { x: area.x1, y: area.y1, width: area.x2 - area.x1, height: area.y2 - area.y1 };
    const next = finiteOrFallback(raw, was[key]);
    update(z.id, { area: { ...was, [key]: key === 'width' || key === 'height' ? Math.max(1, next) : next } });
  };

  // A field label with its explanation in a tooltip, as InlineField shows one.
  // The Tooltip makes the icon a tab stop, so keyboard users can open it; it
  // is named by the explanation itself, which a screen reader then reads on
  // focus (and Tooltip doesn't add it again as a description). The tab stop
  // is a 24 x 24 box round the 14 px icon, so it is a big enough target
  // (#722, WCAG 2.5.8).
  const tipLabel = (text: string, tip: string, htmlFor?: string) => (
    <Label htmlFor={htmlFor}>
      <span className={styles.tipLabel}>
        {text}
        <Tooltip content={tip}>
          <span className={styles.tipTarget} role="img" aria-label={tip}>
            <Icon name="info-circle" size="sm" />
          </span>
        </Tooltip>
      </span>
    </Label>
  );

  // A color swatch, with a reset beside it once a color is set.
  const swatch = (
    label: string,
    color: string,
    onPick: (c: string) => void,
    reset?: { text: string; onClick: () => void }
  ) => (
    <Field label={label} className={styles.field}>
      <div className={styles.swatchRow}>
        <ColorPicker color={color} onChange={onPick} />
        {reset && (
          <Button variant="secondary" fill="text" size="sm" onClick={reset.onClick}>
            {reset.text}
          </Button>
        )}
      </div>
    </Field>
  );

  // Every field is stacked, label above control, as in Grafana's own options
  // pane: the controls get the pane's full width, which the node chips need.
  const renderZone = (z: Zone) => {
    const awaiting = isAwaitingNodes(z);
    const fixed = isFixedInEditor(z) && !awaiting;
    const area = zoneArea(z);
    const memberIds = zoneNodeIds(z).filter((id) => knownIds.has(id));
    const nodesInputId = `nwm-zone-nodes-${z.id}`;
    return (
      <div key={z.id} data-testid="zone-editor">
        <Field label="Label" className={styles.field}>
          <Input
            aria-label="Zone label"
            value={z.label}
            placeholder="Zone label"
            onChange={(e) => update(z.id, { label: e.currentTarget.value })}
          />
        </Field>
        <Field
          label={tipLabel('Fixed Area', 'A set position and size, instead of a box around nodes.')}
          className={styles.field}
        >
          <InlineSwitch aria-label="Fixed area" value={fixed} onChange={(e) => setFixed(z, e.currentTarget.checked)} />
        </Field>
        {fixed && area ? (
          <div className={styles.areaGrid}>
            {(
              [
                ['x', 'X', area.x1],
                ['y', 'Y', area.y1],
                ['width', 'Width', area.x2 - area.x1],
                ['height', 'Height', area.y2 - area.y1],
              ] as Array<[keyof Area, string, number]>
            ).map(([key, label, v]) => (
              <Field key={key} label={label} className={styles.field}>
                <Input
                  aria-label={`Area ${label}`}
                  type="number"
                  value={v}
                  onChange={(e) => setArea(z, key, e.currentTarget.valueAsNumber)}
                />
              </Field>
            ))}
          </div>
        ) : (
          <>
            <Field
              label={tipLabel(
                'Nodes in this zone',
                'The zone is drawn around these nodes. A node can be in more than one zone.',
                nodesInputId
              )}
              className={styles.field}
            >
              <MultiSelect<string>
                inputId={nodesInputId}
                aria-label="Nodes in this zone"
                options={nodeOptions}
                value={memberIds}
                placeholder="Pick nodes"
                onChange={(items) => {
                  const nodes = items.map((i) => i.value).filter((id): id is string => Boolean(id));
                  if (awaiting && nodes.length > 0) {
                    // Now a fit zone: the area it kept is no longer used.
                    stopAwaiting(z);
                    update(z.id, { nodes, area: undefined });
                    return;
                  }
                  update(z.id, { nodes });
                }}
              />
            </Field>
            {awaiting ? (
              <p className={styles.hint}>
                No nodes are inside this area. Pick nodes to fit the zone to them; until then it keeps its area.
              </p>
            ) : (
              memberIds.length === 0 && <p className={styles.hint}>The zone is drawn once it has at least one node.</p>
            )}
            <Field
              label={tipLabel('Padding', 'Space between the nodes and the outline, in px.')}
              className={styles.field}
            >
              <Input
                aria-label="Padding"
                type="number"
                min={0}
                placeholder={String(ZONE_PADDING)}
                value={z.padding ?? ''}
                onChange={(e) =>
                  update(z.id, {
                    padding:
                      e.currentTarget.value === ''
                        ? undefined
                        : Math.max(0, finiteOrFallback(e.currentTarget.valueAsNumber, zonePadding(z))),
                  })
                }
              />
            </Field>
          </>
        )}

        <ControlledCollapse label="Style">
          <Field label="Line" className={styles.field}>
            <Select<ZoneLine>
              inputId={`nwm-zone-line-${z.id}`}
              aria-label="Line"
              options={LINE_OPTIONS}
              value={zoneLine(z)}
              onChange={(v) => updateStyle(z, { line: v.value })}
            />
          </Field>
          {swatch(
            'Color',
            z.style?.color ?? zoneDefaultColor(value, theme),
            (color) => updateStyle(z, { color }),
            z.style?.color !== undefined
              ? { text: 'Use Default', onClick: () => updateStyle(z, { color: undefined }) }
              : undefined
          )}
          {swatch(
            'Fill',
            z.style?.fill ?? 'transparent',
            (fill) => updateStyle(z, { fill }),
            z.style?.fill !== undefined
              ? { text: 'No Fill', onClick: () => updateStyle(z, { fill: undefined }) }
              : undefined
          )}
          <Field label="Label Position" className={styles.field}>
            <Select<ZoneLabelPosition>
              inputId={`nwm-zone-label-position-${z.id}`}
              aria-label="Label position"
              options={LABEL_POSITION_OPTIONS}
              value={zoneLabelPosition(z)}
              onChange={(v) => updateStyle(z, { labelPosition: v.value })}
            />
          </Field>
        </ControlledCollapse>

        {!fixed && (
          <ControlledCollapse label="Status">
            <Field
              label={tipLabel(
                'Show Status',
                'The outline turns to the down color, with a ✕. That happens when a node in the zone, or a link between two of its nodes, is down.'
              )}
              className={styles.field}
            >
              <InlineSwitch
                aria-label="Show status"
                value={z.showStatus === true}
                onChange={(e) => update(z.id, { showStatus: e.currentTarget.checked || undefined })}
              />
            </Field>
            {swatch('Down Color', z.statusDownColor ?? ZONE_DOWN_COLOR, (statusDownColor) =>
              update(z.id, { statusDownColor })
            )}
          </ControlledCollapse>
        )}

        <ControlledCollapse label="Link">
          {/* Saved as typed (#722), so the field keeps it: the zone opens it
              only through sanitizeUrl, and the field says when it can't. */}
          <UrlField
            stacked
            id={`nwm-zone-link-${z.id}`}
            label="Dashboard Link"
            ariaLabel="Zone dashboard link"
            className={styles.field}
            placeholder="/d/site-overview"
            example="/d/site-overview"
            value={z.dashboardLink}
            onChange={(raw) => update(z.id, { dashboardLink: raw === '' ? undefined : raw })}
          />
          <Field label="Open in Same Tab" className={styles.field}>
            <InlineSwitch
              aria-label="Open zone link in same tab"
              value={z.openInSameTab === true}
              onChange={(e) => update(z.id, { openInSameTab: e.currentTarget.checked || undefined })}
            />
          </Field>
        </ControlledCollapse>

        <div className={styles.buttons}>
          <Button variant="secondary" icon="copy" size="sm" onClick={() => duplicateZone(z)}>
            Duplicate Zone
          </Button>
          <Button
            ref={deleteButtonRef}
            variant="destructive"
            fill="outline"
            icon="trash-alt"
            size="sm"
            onClick={() => setPendingDelete(z)}
          >
            Delete Zone
          </Button>
        </div>
      </div>
    );
  };

  return (
    <React.Fragment>
      <FormDivider title="Zones" />
      {zones.length > 0 && (
        <div ref={pickerRef}>
          <Select<string>
            inputId={PICKER_ID}
            aria-label="Zone"
            options={zones.map((z) => ({ label: z.label || 'Unlabelled zone', value: z.id }))}
            value={current ? current.id : null}
            onChange={(v) => setCurrentId(v?.value ?? null)}
            placeholder="Select a zone"
            className={styles.picker}
            isClearable
          />
        </div>
      )}
      {current && renderZone(current)}
      <Button
        ref={addButtonRef}
        variant="secondary"
        icon="plus"
        onClick={addZone}
        className={cx(styles.add, current && styles.addSeparated)}
      >
        Add Zone
      </Button>
      <ConfirmModal
        isOpen={pendingDelete !== null}
        title="Delete zone"
        body={pendingDelete ? `Delete zone "${pendingDelete.label}"? Its nodes stay on the map.` : ''}
        confirmText="Delete"
        onConfirm={() => {
          if (pendingDelete) {
            deleteZone(pendingDelete);
          }
          setPendingDelete(null);
        }}
        onDismiss={() => {
          focusAfterDelete.current = 'delete';
          setPendingDelete(null);
        }}
      />
    </React.Fragment>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  picker: css`
    margin: ${theme.spacing(0.5, 0, 1)};
  `,
  field: css`
    margin-bottom: ${theme.spacing(1.5)};
  `,
  // No gap: the target's own 5 px round the icon spaces it from the text.
  tipLabel: css`
    display: inline-flex;
    align-items: center;
  `,
  // 24 x 24 round the 14 px icon. It is taller than the label's line, so its
  // margins keep the line, and the field under it, where they were.
  tipTarget: css`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    margin: -5px 0;
    border-radius: ${theme.shape.radius.default};
  `,
  areaGrid: css`
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: ${theme.spacing(1)};
  `,
  hint: css`
    margin: ${theme.spacing(-1, 0, 1.5)};
    color: ${theme.colors.text.secondary};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
  swatchRow: css`
    display: flex;
    align-items: center;
    gap: ${theme.spacing(1)};
    min-height: ${theme.spacing(theme.components.height.md)};
  `,
  // The zone's own actions: Duplicate at the start, Delete at the far end.
  buttons: css`
    display: flex;
    justify-content: space-between;
    gap: ${theme.spacing(1)};
    margin-top: ${theme.spacing(1)};
  `,
  // Adding is for the list, so it sits apart from the open zone's Delete.
  add: css`
    width: 100%;
    justify-content: center;
    margin: ${theme.spacing(2, 0, 1)};
  `,
  addSeparated: css`
    margin-top: ${theme.spacing(3)};
  `,
});
