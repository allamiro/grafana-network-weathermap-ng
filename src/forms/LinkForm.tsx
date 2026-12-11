import React, { useState } from 'react';
import { css } from '@emotion/css';
import {
  Button,
  ColorPicker,
  ControlledCollapse,
  InlineField,
  InlineFieldRow,
  InlineLabel,
  InlineSwitch,
  Input,
  Select,
  useStyles2,
  UnitPicker,
} from '@grafana/ui';
import { GrafanaTheme2, SelectableValue, StandardEditorProps } from '@grafana/data';
import { v4 as uuidv4 } from 'uuid';
import { Weathermap, Node, Link, Anchor, LinkSide, LinkTooltipMetric, ValueMappingMode } from 'types';
import { VALUE_DISPLAY_MODES, isValueMappingMode, valueDisplayModeLabel } from 'valueDisplayModes';
import { EditorSlider } from './EditorSlider';
import { FormDivider } from './FormDivider';
import { formatQueryOptionLabel } from './queryOptionLabel';
import {
  buildQueryOptions,
  finiteOrFallback,
  formatValueText,
  getUnitFormatter,
  parseOptionalFiniteNumber,
  sanitizeUrl,
  sanitizeWaypoints,
} from 'utils';

interface Settings {
  placeholder: string;
}

interface Props extends StandardEditorProps<Weathermap, Settings> {}

// The "no override" choice of a Value Display Mode select.
const PANEL_DEFAULT = 'panel-default';
const overrideFrom = (v: SelectableValue<string> | null): ValueMappingMode | undefined =>
  v && isValueMappingMode(v.value) ? v.value : undefined;

// A bandwidth is typed raw, in the link's own unit (bits per second by
// default). The suffix says what the typed number means: "bps", or the
// unit's own symbol when its formatter shows a raw 1 as "1 <symbol>" ("%",
// "B/s", "ms"). A unit whose formatter rescales the number does not lend its
// symbol: Percent (0.0-1.0) shows a raw 1 as "100%", so its suffix is its raw
// meaning, and other rescaling units get none. The hint under the field shows
// the formatted result either way.
const RAW_UNIT_NAMES: Record<string, string> = { bps: 'bps', percentunit: 'fraction (0–1)' };
const rawUnitSuffix = (unit: string): string | undefined => {
  if (RAW_UNIT_NAMES[unit]) {
    return RAW_UNIT_NAMES[unit];
  }
  const one = getUnitFormatter(unit)(1);
  return one.text === '1' ? one.suffix?.trim() || undefined : undefined;
};
// The bandwidth as the tooltip shows it ("= 10 Gb/s"), when that says more
// than the raw number.
const bandwidthHint = (bandwidth: number, unit: string, decimals: number | undefined) => {
  const text = formatValueText(getUnitFormatter(unit)(bandwidth, decimals));
  return text === String(bandwidth) ? undefined : `= ${text}`;
};

// The direction label the tooltip prints for a metric's side query, with the
// same fallbacks the tooltip uses.
const tooltipSideLabel = (link: Link, side: 'A' | 'Z') =>
  link.sides[side].directionLabel?.trim() || (side === 'A' ? 'Inbound' : 'Outbound');
const sideQueryHelp = (link: Link, side: 'A' | 'Z') =>
  link.sides[side].directionLabel?.trim()
    ? `Shown in the tooltip as "${tooltipSideLabel(link, side)}", the ${side} side's Direction Label.`
    : `Shown in the tooltip as "${tooltipSideLabel(link, side)}". Set the ${side} side's Direction Label to rename it.`;

export const LinkForm = (props: Props) => {
  const { value, onChange, context } = props;
  const styles = useStyles2(getStyles);

  const findNodeIndex = (n1: Node): number => {
    let nodeIndex = -1;
    value.nodes.forEach((node, i) => {
      if (node.id === n1.id) {
        nodeIndex = i;
      }
    });
    return nodeIndex;
  };

  const handleBandwidthChange = (amt: number, i: number, side: 'A' | 'Z') => {
    let weathermap: Weathermap = structuredClone(value);
    // Blank input reports NaN; keep the previous bandwidth instead of saving it.
    weathermap.links[i].sides[side].bandwidth = finiteOrFallback(amt, weathermap.links[i].sides[side].bandwidth ?? 0);
    weathermap.links[i].sides[side].bandwidthQuery = undefined;
    onChange(weathermap);
  };

  const handleBandwidthQueryChange = (frame: string | undefined, i: number, side: 'A' | 'Z') => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.links[i].sides[side].bandwidth = 0;
    weathermap.links[i].sides[side].bandwidthQuery = frame;
    onChange(weathermap);
  };

  const handleAnchorChange = (anchor: number, i: number, side: 'A' | 'Z') => {
    let weathermap: Weathermap = structuredClone(value);
    // A partial saved link (#392) may have no endpoint on this side yet; the
    // anchor is still stored, there is just no node slot to move.
    const endpoint = weathermap.links[i].nodes?.[side === 'A' ? 0 : 1];
    const node = endpoint ? weathermap.nodes[findNodeIndex(endpoint)] : undefined;

    // remove from old
    const oldSlot = node?.anchors?.[weathermap.links[i].sides[side].anchor];
    if (oldSlot) {
      oldSlot.numLinks--;
    }
    weathermap.links[i].sides[side].anchor = anchor;
    // add to new
    const newSlot = node?.anchors?.[weathermap.links[i].sides[side].anchor];
    if (newSlot) {
      newSlot.numLinks++;
    }
    onChange(weathermap);
  };

  const handleNodeChange = (node: Node, side: 'A' | 'Z', i: number) => {
    let weathermap: Weathermap = structuredClone(value);
    const link = weathermap.links[i];
    const slot = side === 'A' ? 0 : 1;
    const anchor = link.sides[side].anchor;
    const nodeIndex = findNodeIndex(node);

    weathermap.nodes[nodeIndex].anchors[anchor].numLinks++;
    // A partial saved link (#392) may have no nodes array or no endpoint on
    // this side yet: picking one repairs it, and there is no old slot to free.
    const endpoints = Array.isArray(link.nodes) ? [...link.nodes] : [];
    const old = endpoints[slot];
    const oldSlot = old ? weathermap.nodes[findNodeIndex(old)]?.anchors?.[anchor] : undefined;
    if (oldSlot) {
      oldSlot.numLinks--;
    }
    endpoints[slot] = weathermap.nodes[nodeIndex];
    link.nodes = endpoints as [Node, Node];
    onChange(weathermap);
  };

  const handleDataChange = (side: 'A' | 'Z', i: number, frameName: string | undefined) => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.links[i].sides[side].query = frameName;
    onChange(weathermap);
  };

  const handleLabelOffsetChange = (val: number, i: number, side: 'A' | 'Z') => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.links[i].sides[side].labelOffset = val;
    onChange(weathermap);
  };

  const handleDashboardLinkChange = (val: string, i: number, side: 'A' | 'Z') => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.links[i].sides[side].dashboardLink = sanitizeUrl(val);
    onChange(weathermap);
  };

  const addNewLink = () => {
    if (value.nodes.length === 0) {
      throw new Error('There must be >= 1 Nodes to create a link.');
    }
    let weathermap: Weathermap = structuredClone(value);
    const link: Link = {
      id: uuidv4(),
      nodes: [value.nodes[0], value.nodes[0]],
      sides: {
        A: {
          bandwidth: 0,
          bandwidthQuery: undefined,
          query: undefined,
          labelOffset: 55,
          anchor: Anchor.Center,
          dashboardLink: '',
        },
        Z: {
          bandwidth: 0,
          bandwidthQuery: undefined,
          query: undefined,
          labelOffset: 55,
          anchor: Anchor.Center,
          dashboardLink: '',
        },
      },
      units: undefined,
      stroke: 8,
      arrows: {
        width: 8,
        height: 10,
        offset: 2,
      },
      showThroughputPercentage: false,
    };
    weathermap.nodes[0].anchors[Anchor.Center].numLinks += 2;
    weathermap.links.push(link);
    onChange(weathermap);
    setCurrentLink(link);
  };

  const removeLink = (i: number) => {
    let weathermap: Weathermap = structuredClone(value);
    let toRemove = weathermap.links[i];
    for (let n = 0; n < weathermap.nodes.length; n++) {
      const node = weathermap.nodes[n];
      // Both endpoint decrements must run independently: for a self-link the
      // A and Z endpoints are the same node (addNewLink incremented its
      // anchor by 2), so an else-if here would leave the count drifted.
      // Clamp at 0 so already-drifted saved maps cannot go negative.
      // A partial saved link (#392) may lack an endpoint, a side, or a valid
      // anchor; release only the slots that actually resolve.
      const anchorA = node.id === toRemove.nodes?.[0]?.id ? node.anchors?.[toRemove.sides?.A?.anchor] : undefined;
      if (anchorA) {
        anchorA.numLinks = Math.max(0, anchorA.numLinks - 1);
      }
      const anchorZ = node.id === toRemove.nodes?.[1]?.id ? node.anchors?.[toRemove.sides?.Z?.anchor] : undefined;
      if (anchorZ) {
        anchorZ.numLinks = Math.max(0, anchorZ.numLinks - 1);
      }
    }
    weathermap.links.splice(i, 1);
    onChange(weathermap);
  };

  const clearLinks = () => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.links = [];
    for (let i = 0; i < weathermap.nodes.length; i++) {
      weathermap.nodes[i].anchors = {
        0: { numLinks: 0, numFilledLinks: 0 },
        1: { numLinks: 0, numFilledLinks: 0 },
        2: { numLinks: 0, numFilledLinks: 0 },
        3: { numLinks: 0, numFilledLinks: 0 },
        4: { numLinks: 0, numFilledLinks: 0 },
      };
    }
    props.onChange(weathermap);
  };

  const [currentLink, setCurrentLink] = useState('null' as unknown as Link);

  // Logic for disallowing more than two links (one in, one out) from connection nodes.
  let usedConnectionSourceNodes: string[] = [];
  let usedConnectionTargetNodes: string[] = [];
  for (let link of value.links) {
    // Partial saved links (#392) may lack an endpoint.
    if (link.nodes?.[0]?.isConnection) {
      usedConnectionSourceNodes.push(link.nodes[0].id);
    }
    if (link.nodes?.[1]?.isConnection) {
      usedConnectionTargetNodes.push(link.nodes[1].id);
    }
  }

  let usedConnectionNodes = usedConnectionSourceNodes.filter((n) => usedConnectionTargetNodes.includes(n));
  let availableNodes = value.nodes.filter((n) => !usedConnectionNodes.includes(n.id));

  const dataWithIds = buildQueryOptions(context.data);
  // The unit a link's values and bandwidth are shown in, as the panel picks it.
  const linkUnit = (link: Link) => link.units || value.settings.link.defaultUnits || 'bps';

  // Per-metric Value Display Mode overrides: "Panel default" (no saved field)
  // or one of the panel option's own modes. The default names the mode it
  // currently resolves to.
  const panelMode = value.settings.link.valueMappingMode;
  const valueDisplayModeOptions: Array<SelectableValue<string>> = [
    {
      label: `Panel default (${valueDisplayModeLabel(panelMode)})`,
      value: PANEL_DEFAULT,
      description: 'Follow Panel Options → Value Display Mode',
    },
    ...VALUE_DISPLAY_MODES,
  ];
  const valueDisplayModeTooltip = (what: string) =>
    `How ${what} is resolved over the dashboard time range. Panel default follows Panel Options → Value Display Mode.`;

  return (
    <React.Fragment>
      <h6
        style={{
          padding: '10px 0px 5px 5px',
          marginTop: '10px',
          borderTop: '1px solid var(--in-content-button-background)',
        }}
      >
        Links
      </h6>
      <Select
        // Explicit inputId: without one, Grafana 13's options-pane Field
        // context assigns every bare control the options-item id, producing
        // duplicate form field ids (#167).
        inputId="nwm-link-picker"
        onChange={(v) => {
          setCurrentLink(v as Link);
        }}
        value={currentLink}
        options={value.links}
        getOptionLabel={(link) => (link.nodes?.length > 0 ? `${link.nodes[0]?.label} <> ${link.nodes[1]?.label}` : '')}
        getOptionValue={(link) => link.id}
        className={styles.nodeSelect}
        placeholder={'Select a link'}
        isClearable
      ></Select>

      {value.links.map((link: Link, i) => {
        if (currentLink && link.id === currentLink.id) {
          return (
            <React.Fragment key={link.id}>
              {Object.values(link.sides).map((side: LinkSide, sideIndex) => {
                const sName: 'A' | 'Z' = sideIndex === 0 ? 'A' : 'Z';
                return (
                  <React.Fragment key={sideIndex}>
                    <FormDivider title={sName + ' Side Options'} />
                    <InlineField grow label={`${sName} Side`} labelWidth={'auto'}>
                      <Select
                        // Explicit inputId (#167 pattern): stable form ids in
                        // Grafana 13's options pane, and a stable selector for
                        // the E2E baseline tests (#38).
                        inputId={`nwm-link-side-${sName}`}
                        onChange={(v) => {
                          handleNodeChange(v as unknown as Node, sName, i);
                        }}
                        value={link.nodes?.[sideIndex]?.label || 'No label'}
                        options={availableNodes as unknown as Array<SelectableValue<String>>}
                        getOptionLabel={(node) => node?.label || 'No label'}
                        getOptionValue={(node) => node.id}
                        className={styles.nodeSelect}
                        placeholder={`Select ${sName} Side`}
                        defaultValue={link.nodes?.[sideIndex]}
                      ></Select>
                    </InlineField>
                    {(link.nodes?.[1]?.isConnection && sName === 'Z') ||
                    (link.nodes?.[0]?.isConnection && sName === 'A') ||
                    (link.nodes?.[0]?.isConnection && link.nodes?.[1]?.isConnection) ? (
                      ''
                    ) : (
                      <InlineField grow label={`${sName} Side Query`} labelWidth={'auto'}>
                        <Select
                          onChange={(v) => {
                            handleDataChange(sName, i, v ? v.value : undefined);
                          }}
                          value={dataWithIds.find((p) => p.value === side.query)}
                          options={dataWithIds}
                          formatOptionLabel={formatQueryOptionLabel}
                          className={styles.querySelect}
                          placeholder={`Select ${sName} Side Query`}
                          isClearable
                          menuShouldPortal
                        ></Select>
                      </InlineField>
                    )}
                    {(link.nodes?.[1]?.isConnection && sName === 'Z') ||
                    (link.nodes?.[0]?.isConnection && sName === 'A') ||
                    (link.nodes?.[0]?.isConnection && link.nodes?.[1]?.isConnection) ? (
                      ''
                    ) : (
                      <React.Fragment>
                        <InlineField grow label={`${sName} Bandwidth #`} style={{ width: '100%' }}>
                          <Input
                            value={side.bandwidth}
                            onChange={(e) => handleBandwidthChange(e.currentTarget.valueAsNumber, i, sName)}
                            placeholder={'Custom max bandwidth'}
                            type={'number'}
                            className={styles.nodeLabel}
                            name={`${sName}bandwidth`}
                            suffix={rawUnitSuffix(linkUnit(link))}
                          />
                        </InlineField>
                        {side.bandwidth > 0 &&
                          !side.bandwidthQuery &&
                          bandwidthHint(side.bandwidth, linkUnit(link), value.settings.link.linkDecimals) && (
                            // Not with a Bandwidth Query: the query's value is used instead.
                            <div className={styles.fieldHint} data-testid={`nwm-bandwidth-hint-${sName}`}>
                              {bandwidthHint(side.bandwidth, linkUnit(link), value.settings.link.linkDecimals)}
                            </div>
                          )}
                        <InlineField
                          grow
                          label={`${sName} Bandwidth Query`}
                          style={{ width: '100%' }}
                          labelWidth={'auto'}
                        >
                          <Select
                            onChange={(v) => {
                              handleBandwidthQueryChange(v ? v.value : undefined, i, sName);
                            }}
                            value={dataWithIds.find((p) => p.value === side.bandwidthQuery)}
                            options={dataWithIds}
                            formatOptionLabel={formatQueryOptionLabel}
                            className={styles.bandwidthSelect}
                            placeholder={'Select Bandwidth'}
                            isClearable
                            menuShouldPortal
                          ></Select>
                        </InlineField>
                        <InlineField grow label={`${sName} Label Offset %`} style={{ width: '100%' }}>
                          <EditorSlider
                            min={0}
                            max={100}
                            value={side.labelOffset}
                            onChange={(v) => {
                              handleLabelOffsetChange(v, i, sName);
                            }}
                          />
                        </InlineField>
                        <InlineField grow label={`${sName} Side Anchor Point`} style={{ width: '100%' }}>
                          <Select
                            onChange={(v) => {
                              handleAnchorChange(v.value ? v.value : 0, i, sName);
                            }}
                            value={{ label: Anchor[side.anchor], value: side.anchor }}
                            options={Object.keys(Anchor)
                              .slice(5)
                              .map((nt, i) => {
                                return { label: Anchor[i], value: i };
                              })}
                            className={styles.bandwidthSelect}
                            placeholder={'Select Anchor'}
                          ></Select>
                        </InlineField>
                        <InlineField grow label={`${sName} Dashboard Link`} style={{ width: '100%' }}>
                          <Input
                            value={side.dashboardLink}
                            onChange={(e) => handleDashboardLinkChange(e.currentTarget.value, i, sName)}
                            placeholder={'Link specific dashboard'}
                            type={'text'}
                            className={styles.nodeLabel}
                            name={`${sName}dashboardLink`}
                          />
                        </InlineField>
                        <InlineField grow label={`${sName} Port Label`} style={{ width: '100%' }}>
                          <Input
                            value={side.portLabel ?? ''}
                            onChange={(e) => {
                              let weathermap: Weathermap = structuredClone(value);
                              weathermap.links[i].sides[sName].portLabel = e.currentTarget.value || undefined;
                              onChange(weathermap);
                            }}
                            placeholder={'e.g. ge-0/0/1'}
                            type={'text'}
                            className={styles.nodeLabel}
                            name={`${sName}portLabel`}
                          />
                        </InlineField>
                        <InlineField
                          grow
                          label={`${sName} Port Label Offset %`}
                          style={{ width: '100%' }}
                          tooltip={
                            'Slide the port label along the link axis. 0 keeps the default position; positive moves it toward the midpoint, negative toward the node.'
                          }
                        >
                          <EditorSlider
                            min={-50}
                            max={50}
                            value={side.portLabelOffset ?? 0}
                            onChange={(v) => {
                              let weathermap: Weathermap = structuredClone(value);
                              weathermap.links[i].sides[sName].portLabelOffset = v;
                              onChange(weathermap);
                            }}
                          />
                        </InlineField>
                        <InlineField
                          grow
                          label={`${sName} Port Label Distance`}
                          style={{ width: '100%' }}
                          tooltip={
                            'Move the port label perpendicular to the link line. 0 keeps the default distance; positive moves it further from the line, negative closer or across. Handy when a label overlaps the node icon.'
                          }
                        >
                          <EditorSlider
                            min={-30}
                            max={60}
                            value={side.portLabelDistance ?? 0}
                            onChange={(v) => {
                              let weathermap: Weathermap = structuredClone(value);
                              weathermap.links[i].sides[sName].portLabelDistance = v;
                              onChange(weathermap);
                            }}
                          />
                        </InlineField>
                        <InlineField grow label={`${sName} Direction Label`} style={{ width: '100%' }}>
                          <Input
                            value={side.directionLabel ?? ''}
                            onChange={(e) => {
                              let weathermap: Weathermap = structuredClone(value);
                              weathermap.links[i].sides[sName].directionLabel = e.currentTarget.value || undefined;
                              onChange(weathermap);
                            }}
                            placeholder={sName === 'A' ? 'e.g. Outbound' : 'e.g. Inbound'}
                            type={'text'}
                            className={styles.nodeLabel}
                            name={`${sName}directionLabel`}
                          />
                        </InlineField>
                      </React.Fragment>
                    )}
                  </React.Fragment>
                );
              })}
              <FormDivider title="Link Options" />
              <InlineFieldRow className={styles.row2}>
                <InlineField grow label={`Link Units`} style={{ width: '100%' }}>
                  <UnitPicker
                    onChange={(val) => {
                      let wm = structuredClone(value);
                      wm.links[i].units = val;
                      onChange(wm);
                    }}
                    value={link.units}
                  />
                </InlineField>
              </InlineFieldRow>
              <InlineField grow label={'Show Throughput as Percentage'}>
                <InlineSwitch
                  value={link.showThroughputPercentage}
                  onChange={(e) => {
                    let wm = structuredClone(value);
                    wm.links[i].showThroughputPercentage = e.currentTarget.checked;
                    onChange(wm);
                  }}
                />
              </InlineField>
              <InlineField
                grow
                label={'Link Offset (parallel links)'}
                style={{ width: '100%' }}
                tooltip={
                  'Shifts the whole link sideways, perpendicular to its A–Z axis. Use different values on parallel links between the same nodes to separate them visually. Works with waypoints: the entire polyline shifts, keeping its shape.'
                }
              >
                <Input
                  value={link.linkOffset ?? ''}
                  onChange={(e) => {
                    let wm = structuredClone(value);
                    const raw = e.currentTarget.value;
                    wm.links[i].linkOffset = parseOptionalFiniteNumber(raw);
                    onChange(wm);
                  }}
                  placeholder={'0'}
                  type={'number'}
                  className={styles.nodeLabel}
                  name={'linkOffset'}
                />
              </InlineField>
              <FormDivider title="Waypoints (Polyline)" />
              {/* Saved waypoints are hostile-input territory (hand-edited
                  JSON): render and mutate through sanitizeWaypoints so a
                  malformed entry can neither crash the editor nor write NaN
                  back into the panel geometry. Mutations rebuild the whole
                  array from the sanitized view (indexes match the render). */}
              {sanitizeWaypoints(link.waypoints).map((wp, wpIndex) => (
                <InlineFieldRow key={wpIndex}>
                  <InlineField label={`#${wpIndex + 1} X`}>
                    <Input
                      value={wp.x}
                      type={'number'}
                      onChange={(e) => {
                        let wm = structuredClone(value);
                        const wps = sanitizeWaypoints(wm.links[i].waypoints);
                        wps[wpIndex] = { ...wps[wpIndex], x: finiteOrFallback(e.currentTarget.valueAsNumber, wp.x) };
                        wm.links[i].waypoints = wps;
                        onChange(wm);
                      }}
                    />
                  </InlineField>
                  <InlineField label={'Y'}>
                    <Input
                      value={wp.y}
                      type={'number'}
                      onChange={(e) => {
                        let wm = structuredClone(value);
                        const wps = sanitizeWaypoints(wm.links[i].waypoints);
                        wps[wpIndex] = { ...wps[wpIndex], y: finiteOrFallback(e.currentTarget.valueAsNumber, wp.y) };
                        wm.links[i].waypoints = wps;
                        onChange(wm);
                      }}
                    />
                  </InlineField>
                  <Button
                    variant="destructive"
                    icon="trash-alt"
                    size="md"
                    onClick={() => {
                      let wm = structuredClone(value);
                      const wps = sanitizeWaypoints(wm.links[i].waypoints);
                      wps.splice(wpIndex, 1);
                      if (wps.length === 0) {
                        delete wm.links[i].waypoints;
                      } else {
                        wm.links[i].waypoints = wps;
                      }
                      onChange(wm);
                    }}
                    aria-label={`Remove waypoint ${wpIndex + 1}`}
                  />
                </InlineFieldRow>
              ))}
              <InlineFieldRow>
                <Button
                  variant="secondary"
                  icon="plus"
                  size="md"
                  onClick={() => {
                    let wm = structuredClone(value);
                    const l = wm.links[i];
                    const wps = sanitizeWaypoints(l.waypoints);
                    // Endpoint positions come from the LIVE nodes (resolved by
                    // id) — the node copies embedded in link.nodes go stale as
                    // soon as an endpoint is dragged, and a midpoint seeded
                    // from them can land far from the visible link.
                    const liveA = wm.nodes.find((n) => n.id === l.nodes[0]?.id);
                    const liveZ = wm.nodes.find((n) => n.id === l.nodes[1]?.id);
                    const aPos = liveA?.position ?? l.nodes[0]?.position;
                    const zPos = liveZ?.position ?? l.nodes[1]?.position;
                    if (!aPos || !zPos) {
                      return;
                    }
                    const from = wps.length > 0 ? wps[wps.length - 1] : { x: aPos[0], y: aPos[1] };
                    const to = { x: zPos[0], y: zPos[1] };
                    l.waypoints = [...wps, { x: Math.round((from.x + to.x) / 2), y: Math.round((from.y + to.y) / 2) }];
                    onChange(wm);
                  }}
                >
                  Add Waypoint
                </Button>
              </InlineFieldRow>
              {sanitizeWaypoints(link.waypoints).length > 0 ? (
                <InlineField
                  grow
                  label={'Corner Radius'}
                  className={styles.inlineField}
                  tooltip={
                    'Rounds each waypoint bend with a curve of this radius (px). 0 keeps sharp corners. The radius is clamped so neighboring bends never overlap.'
                  }
                >
                  <EditorSlider
                    min={0}
                    max={40}
                    step={1}
                    value={link.cornerRadius ?? 0}
                    onChange={(num) => {
                      let wm = structuredClone(value);
                      if (num > 0) {
                        wm.links[i].cornerRadius = num;
                      } else {
                        delete wm.links[i].cornerRadius;
                      }
                      onChange(wm);
                    }}
                  />
                </InlineField>
              ) : null}
              <InlineField
                grow
                label={'Single Direction (A → Z)'}
                className={styles.inlineField}
                tooltip={
                  'Render this link as a one-way flow: one full-length line with a single arrow into the Z side, and only the A-side value label. For flows that physically go one way (power feeds, unidirectional replication).'
                }
              >
                <InlineSwitch
                  value={link.singleDirection ?? false}
                  onChange={(e) => {
                    let options = structuredClone(value);
                    options.links[i].singleDirection = e.currentTarget.checked;
                    onChange(options);
                  }}
                />
              </InlineField>
              <InlineField
                grow
                label={'Traffic Animation'}
                className={styles.inlineField}
                tooltip={
                  'Animated dots along this link (#273). Inherit follows the panel-level Animation switch; Enabled animates this link even when the panel switch is off; Disabled never animates it.'
                }
              >
                <Select
                  inputId={`nwm-link-animation-${i}`}
                  value={link.animation ?? 'inherit'}
                  options={[
                    { label: 'Inherit', value: 'inherit' },
                    { label: 'Enabled', value: 'enabled' },
                    { label: 'Disabled', value: 'disabled' },
                  ]}
                  onChange={(v) => {
                    let options = structuredClone(value);
                    options.links[i].animation = (v.value ?? 'inherit') as 'inherit' | 'enabled' | 'disabled';
                    onChange(options);
                  }}
                ></Select>
              </InlineField>
              <InlineField
                grow
                label={'Arrow Meeting Point (%)'}
                className={styles.inlineField}
                tooltip={
                  'Where along the A→Z line the two directional arrows meet. 50% is the midpoint (default); lower values move the junction toward the A side, higher toward the Z side.'
                }
              >
                <EditorSlider
                  min={5}
                  max={95}
                  step={1}
                  value={link.arrowMeetPercent ?? 50}
                  onChange={(num) => {
                    let options = structuredClone(value);
                    options.links[i].arrowMeetPercent = num;
                    onChange(options);
                  }}
                />
              </InlineField>
              <ControlledCollapse label="Stroke and Arrow">
                <InlineField grow label="Link Stroke Width" className={styles.inlineField}>
                  <EditorSlider
                    min={1}
                    max={30}
                    value={link.stroke}
                    step={1}
                    onChange={(num) => {
                      let options = structuredClone(value);
                      options.links[i].stroke = num;
                      onChange(options);
                    }}
                  />
                </InlineField>
                {link.nodes?.[1]?.isConnection ? (
                  ''
                ) : (
                  <React.Fragment>
                    <InlineField grow label="Arrow Width" className={styles.inlineField}>
                      <EditorSlider
                        min={0}
                        max={30}
                        value={link.arrows.width}
                        step={1}
                        onChange={(num) => {
                          let options = structuredClone(value);
                          options.links[i].arrows.width = num;
                          onChange(options);
                        }}
                      />
                    </InlineField>
                    <InlineField grow label="Arrow Height" className={styles.inlineField}>
                      <EditorSlider
                        min={0}
                        max={30}
                        value={link.arrows.height}
                        step={1}
                        onChange={(num) => {
                          let options = structuredClone(value);
                          options.links[i].arrows.height = num;
                          onChange(options);
                        }}
                      />
                    </InlineField>
                    <InlineField grow label="Arrow Offset" className={styles.inlineField}>
                      <EditorSlider
                        min={0}
                        max={10}
                        value={link.arrows.offset}
                        step={1}
                        onChange={(num) => {
                          let options = structuredClone(value);
                          options.links[i].arrows.offset = num;
                          onChange(options);
                        }}
                      />
                    </InlineField>
                  </React.Fragment>
                )}
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => {
                    let weathermap: Weathermap = structuredClone(value);
                    for (let link of weathermap.links) {
                      link.arrows = { ...currentLink.arrows };
                      link.stroke = currentLink.stroke;
                    }
                    onChange(weathermap);
                  }}
                  style={{ marginTop: '10px' }}
                >
                  Apply to All?
                </Button>
              </ControlledCollapse>
              <FormDivider title="Link Status" />
              <InlineField grow label="Status Query" style={{ width: '100%' }}>
                <Select
                  onChange={(v) => {
                    let weathermap: Weathermap = structuredClone(value);
                    weathermap.links[i].statusQuery = v ? v.value : undefined;
                    onChange(weathermap);
                  }}
                  value={dataWithIds.find((p) => p.value === link.statusQuery) ?? null}
                  options={dataWithIds}
                  formatOptionLabel={formatQueryOptionLabel}
                  placeholder="Select query (value < 1 = down)"
                  isClearable
                  menuShouldPortal
                />
              </InlineField>
              <InlineField
                grow
                label="Status Value Display Mode"
                tooltip={valueDisplayModeTooltip('the status query')}
                style={{ width: '100%' }}
              >
                <Select
                  aria-label="Status Value Display Mode"
                  options={valueDisplayModeOptions}
                  value={isValueMappingMode(link.statusValueMappingMode) ? link.statusValueMappingMode : PANEL_DEFAULT}
                  onChange={(v) => {
                    let weathermap: Weathermap = structuredClone(value);
                    const mode = overrideFrom(v);
                    if (mode) {
                      weathermap.links[i].statusValueMappingMode = mode;
                    } else {
                      delete weathermap.links[i].statusValueMappingMode;
                    }
                    onChange(weathermap);
                  }}
                  menuShouldPortal
                />
              </InlineField>
              <InlineLabel width={'auto'} style={{ marginBottom: '4px' }}>
                Down Color:
                <ColorPicker
                  color={link.statusDownColor || '#d32f2f'}
                  onChange={(color) => {
                    let weathermap: Weathermap = structuredClone(value);
                    weathermap.links[i].statusDownColor = color;
                    onChange(weathermap);
                  }}
                />
              </InlineLabel>
              <InlineField grow label="Blink when down">
                <InlineSwitch
                  value={link.statusBlink ?? false}
                  onChange={(e) => {
                    let weathermap: Weathermap = structuredClone(value);
                    weathermap.links[i].statusBlink = e.currentTarget.checked;
                    onChange(weathermap);
                  }}
                />
              </InlineField>
              <FormDivider title="Tooltip Extra Metrics" />
              {(link.tooltipMetrics ?? []).map((metric: LinkTooltipMetric, mi: number) => (
                <React.Fragment key={mi}>
                  <InlineFieldRow>
                    <InlineField grow label={`Metric ${mi + 1} Label`} style={{ width: '100%' }}>
                      <Input
                        value={metric.label}
                        onChange={(e) => {
                          let wm = structuredClone(value);
                          wm.links[i].tooltipMetrics![mi].label = e.currentTarget.value;
                          onChange(wm);
                        }}
                        placeholder={'e.g. Errors, Drops, Latency'}
                        type={'text'}
                        className={styles.nodeLabel}
                      />
                    </InlineField>
                  </InlineFieldRow>
                  <InlineField
                    grow
                    label={`Metric ${mi + 1} A Side Query`}
                    tooltip={sideQueryHelp(link, 'A')}
                    style={{ width: '100%' }}
                  >
                    <Select
                      onChange={(v) => {
                        let wm = structuredClone(value);
                        wm.links[i].tooltipMetrics![mi].queryA = v ? v.value : undefined;
                        onChange(wm);
                      }}
                      value={dataWithIds.find((p) => p.value === metric.queryA) ?? null}
                      options={dataWithIds}
                      formatOptionLabel={formatQueryOptionLabel}
                      placeholder={'Select A side query'}
                      isClearable
                      menuShouldPortal
                    />
                  </InlineField>
                  <InlineField
                    grow
                    label={`Metric ${mi + 1} Z Side Query`}
                    tooltip={sideQueryHelp(link, 'Z')}
                    style={{ width: '100%' }}
                  >
                    <Select
                      onChange={(v) => {
                        let wm = structuredClone(value);
                        wm.links[i].tooltipMetrics![mi].queryZ = v ? v.value : undefined;
                        onChange(wm);
                      }}
                      value={dataWithIds.find((p) => p.value === metric.queryZ) ?? null}
                      options={dataWithIds}
                      formatOptionLabel={formatQueryOptionLabel}
                      placeholder={'Select Z side query'}
                      isClearable
                      menuShouldPortal
                    />
                  </InlineField>
                  <InlineField grow label={`Metric ${mi + 1} Units`} style={{ width: '100%' }}>
                    <UnitPicker
                      onChange={(val) => {
                        let wm = structuredClone(value);
                        wm.links[i].tooltipMetrics![mi].units = val;
                        onChange(wm);
                      }}
                      value={metric.units}
                    />
                  </InlineField>
                  <InlineField
                    grow
                    label={`Metric ${mi + 1} Value Display Mode`}
                    tooltip={valueDisplayModeTooltip('this metric')}
                    style={{ width: '100%' }}
                  >
                    <Select
                      aria-label={`Metric ${mi + 1} Value Display Mode`}
                      options={valueDisplayModeOptions}
                      value={isValueMappingMode(metric.valueMappingMode) ? metric.valueMappingMode : PANEL_DEFAULT}
                      onChange={(v) => {
                        let wm = structuredClone(value);
                        const mode = overrideFrom(v);
                        if (mode) {
                          wm.links[i].tooltipMetrics![mi].valueMappingMode = mode;
                        } else {
                          delete wm.links[i].tooltipMetrics![mi].valueMappingMode;
                        }
                        onChange(wm);
                      }}
                      menuShouldPortal
                    />
                  </InlineField>
                  <InlineFieldRow>
                    <Button
                      variant="secondary"
                      icon="trash-alt"
                      size="sm"
                      onClick={() => {
                        let wm = structuredClone(value);
                        wm.links[i].tooltipMetrics!.splice(mi, 1);
                        onChange(wm);
                      }}
                      style={{ marginBottom: '8px' }}
                    >
                      Remove Metric {mi + 1}
                    </Button>
                  </InlineFieldRow>
                </React.Fragment>
              ))}
              <Button
                variant="secondary"
                icon="plus"
                size="sm"
                onClick={() => {
                  let wm = structuredClone(value);
                  if (!wm.links[i].tooltipMetrics) {
                    wm.links[i].tooltipMetrics = [];
                  }
                  wm.links[i].tooltipMetrics!.push({ label: '', queryA: undefined, queryZ: undefined });
                  onChange(wm);
                }}
                style={{ marginBottom: '8px' }}
              >
                Add Metric
              </Button>
              <InlineFieldRow className={styles.row}>
                <Button variant="destructive" icon="trash-alt" size="md" onClick={() => removeLink(i)} className={''}>
                  Remove Link
                </Button>
              </InlineFieldRow>
            </React.Fragment>
          );
        }
        return;
      })}

      <Button variant="secondary" icon="plus" size="md" onClick={addNewLink} className={styles.addNew}>
        Add Link
      </Button>
      <Button variant="secondary" icon="trash-alt" size="md" onClick={clearLinks} className={styles.clearAll}>
        Clear All
      </Button>
    </React.Fragment>
  );
};

const getStyles = (theme: GrafanaTheme2) => {
  return {
    nodeLabel: css`
      margin: 0px 0px;
    `,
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
    nodeSelect: css`
      margin: 0px 0px;
    `,
    bandwidthSelect: css`
      margin: 0px 0px;
    `,
    querySelect: css`
      margin: 0px 0px;
    `,
    row: css`
      margin-top: 5px;
      max-width: 100%;
      padding-top: 10px;
      border-top: 1px solid var(--in-content-button-background);
    `,
    row2: css`
      margin-top: 5px;
      max-width: 100%;
    `,
    inlineField: css``,
    fieldHint: css`
      margin: -${theme.spacing(0.25)} ${theme.spacing(0.5)} ${theme.spacing(0.5)} 0;
      text-align: right;
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
    `,
  };
};
