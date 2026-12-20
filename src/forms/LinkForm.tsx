import React, { useRef, useState } from 'react';
import { css } from '@emotion/css';
import { NEW_LINK_ARROWS, newLinkEnds } from './newItemDefaults';
import {
  Button,
  ColorPicker,
  ControlledCollapse,
  Field,
  Icon,
  IconButton,
  InlineField,
  InlineFieldRow,
  InlineLabel,
  InlineSwitch,
  Input,
  Label,
  RadioButtonGroup,
  Select,
  Tooltip,
  useStyles2,
} from '@grafana/ui';
import { GrafanaTheme2, SelectableValue, StandardEditorProps } from '@grafana/data';
import { getTemplateSrv } from '@grafana/runtime';
import { v4 as uuidv4 } from 'uuid';
import {
  Weathermap,
  Node,
  Link,
  Anchor,
  LinkSide,
  LinkTooltipMetric,
  ValueMappingMode,
  LINK_LINE_STYLES,
  LINK_TYPES,
} from 'types';
import { getLinkPresentation, isLinkType, LINE_STYLE_NAMES, LINK_TYPE_DEFAULTS, linkTypeName } from '../linkTypes';
import { ConfirmDeleteButton, countOf } from './ConfirmDeleteButton';
import { measuredAtName } from '../sideNames';
import { VALUE_DISPLAY_MODES, isValueMappingMode, valueDisplayModeLabel } from 'valueDisplayModes';
import { EditorSlider } from './EditorSlider';
import { NamedUnitPicker } from './NamedUnitPicker';
import { FormDivider, SMALL_BUTTON_SIDES } from './FormDivider';
import { joinLinkName, linkPickerNames, MiddleCut, nodeEndName, nodePickerNames } from './pickerNames';
import { UrlField } from './UrlField';
import { formatQueryOptionLabel } from './queryOptionLabel';
import { DecimalsField, ValueMappingsField } from './TooltipMetricFields';
import {
  isMissingDataMode,
  MISSING_DATA_PANEL_DEFAULT,
  missingDataOverrideOptions,
  panelMissingData,
} from 'missingData';
import { DEGRADED_COLOR, isLinkRole, isLinkStatusState, LINK_ROLES, LINK_STATUS_STATES } from 'linkStatus';
import {
  buildQueryOptions,
  chainEndLinks,
  collectQueryBindings,
  finiteOrFallback,
  finitePosition,
  formatValueText,
  decimalsOrPanel,
  getUnitFormatter,
  isWholeLinkMetric,
  linkDisplayName,
  parseOptionalFiniteNumber,
  resolveLinkChain,
  resolveScales,
  sanitizeWaypoints,
  linkUnits,
  profileLinkUnit,
  savedScaleProfiles,
  scaleForLink,
  unitSymbol,
} from 'utils';

interface Settings {
  placeholder: string;
}

interface Props extends StandardEditorProps<Weathermap, Settings> {
  /** The node selected in the node editor: a new link starts from it. */
  selectedNodeId?: string;
}

// A link tooltip metric's Scope (#557).
const METRIC_SCOPES: Array<SelectableValue<'side' | 'link'>> = [
  { label: 'Per side', value: 'side' },
  { label: 'Whole link', value: 'link' },
];
// The "no override" choice of a Value Display Mode select.
const PANEL_DEFAULT = 'panel-default';
// The "no role" choice of the Role radio (#557): saves no field.
const ROLE_NONE = 'none';
// The "default scale" choice of the Color Scale select (#469).
const DEFAULT_SCALE = 'default-scale';
// The "no type" choice of the Link Type select, and the "follow the type"
// choice of Line Style and Value Labels (#268): each saves no key.
const NO_TYPE = 'no-type';
const TYPE_DEFAULT = 'type-default';
// The Link Type choices (#268), each described by the defaults it lends.
const linkTypeOptions: Array<SelectableValue<string>> = [
  { label: 'None', value: NO_TYPE, description: 'No type: drawn as before' },
  ...LINK_TYPES.map((type) => {
    const d = LINK_TYPE_DEFAULTS[type];
    return {
      label: d.name,
      value: type,
      description: [
        `${LINE_STYLE_NAMES[d.lineStyle]} line`,
        d.singleDirection ? 'one way A → Z' : undefined,
        d.valueLabels ? undefined : 'value labels off',
        type === 'custom' ? 'named by you' : undefined,
      ]
        .filter(Boolean)
        .join(', '),
    };
  }),
];
// The "(no data)" mark of a saved second reading the data doesn't return.
const NO_DATA = '(no data)';
// How a long series name is cut in the closed second reading select (#470):
// it keeps the end, where names that share a prefix differ ("… core-b tx"
// next to "… core-b rx"), and cuts the middle.
const nameEnd = (name: string): { head: string; tail: string; gap: boolean } => {
  const MAX_TAIL = 10;
  const words = name.split(' ');
  let tail = words.pop() ?? '';
  if (tail.length > 16) {
    // One long token, e.g. a Prometheus label set: keep its last characters.
    return { head: [...words, tail.slice(0, -MAX_TAIL)].join(' '), tail: tail.slice(-MAX_TAIL), gap: false };
  }
  while (words.length > 0 && `${words[words.length - 1]} ${tail}`.length <= MAX_TAIL) {
    tail = `${words.pop()} ${tail}`;
  }
  return { head: words.join(' '), tail, gap: words.length > 0 };
};
// The second reading select's option text (#470). In the menu a long series
// name wraps, rather than widening the menu past the select and off the edge
// of the options pane. Closed, it is cut in the middle so the end stays
// visible, the full name is its title, and a "(no data)" mark stays first.
const secondReadingOptionLabel = (option: SelectableValue<string>, meta: { context: string }): React.ReactNode => {
  const label = String(option.label ?? '');
  if (meta.context === 'menu') {
    return <span style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{label}</span>;
  }
  const marked = label.startsWith(`${NO_DATA} `);
  const { head, tail, gap } = nameEnd(marked ? label.slice(NO_DATA.length + 1) : label);
  return (
    <span title={label} style={{ display: 'flex', minWidth: 0, maxWidth: '100%', whiteSpace: 'nowrap' }}>
      {marked && <span style={{ flexShrink: 0, marginRight: '0.3em' }}>{NO_DATA}</span>}
      {head && <span style={{ flexShrink: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{head}</span>}
      <span style={{ flexShrink: 0, marginLeft: head && gap ? '0.3em' : undefined }}>{tail}</span>
    </span>
  );
};
// A label above its control (#470), with the info tooltip Grafana's inline
// labels have. Used where a label beside the control would leave it too
// narrow in the options pane. Without htmlFor, the control names itself
// (NamedUnitPicker).
const StackedLabel = ({ htmlFor, text, tooltip }: { htmlFor?: string; text: string; tooltip: string }) => {
  const styles = useStyles2(getStyles);
  return (
    <Label htmlFor={htmlFor} className={styles.stackedLabel}>
      {text}
      <Tooltip placement="top" content={tooltip} theme="info">
        <Icon tabIndex={0} name="info-circle" size="sm" className={styles.stackedLabelIcon} />
      </Tooltip>
    </Label>
  );
};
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

// A link end as the map has it now: the node with its id. A link keeps
// copies of its nodes, which a rename leaves behind (#714); an end whose
// node isn't in the map is its copy.
const nodeIn = (wm: Weathermap, n: Node | undefined) => (n ? (wm.nodes.find((m) => m?.id === n.id) ?? n) : undefined);

// The segment that names `link` (#722): a link through VIA nodes is one link,
// named by its first segment, as the tooltip header and the screen reader name
// it (#557). Like the panel, this looks the end nodes up by id. A chain that
// can't be walked back to its first segment is named by `link` itself, as the
// panel then does.
const namingLink = (wm: Weathermap, link: Link) =>
  chainEndLinks(
    wm.links,
    link,
    (l) => [nodeIn(wm, l.nodes?.[0]), nodeIn(wm, l.nodes?.[1])] as const,
    (n) => !!n.isConnection
  ).A ?? link;

// A link's own name and its ends, with the end nodes' current labels. An
// unlabelled VIA end is "VIA", not blank (#722).
const linkOptionParts = (wm: Weathermap, link: Link) => {
  const ends =
    link.nodes?.length > 0
      ? `${nodeEndName(nodeIn(wm, link.nodes[0]))} <> ${nodeEndName(nodeIn(wm, link.nodes[1]))}`
      : '';
  // Each segment of a VIA chain is listed by the link's name (#722).
  const name = linkDisplayName(namingLink(wm, link));
  return { name, ends };
};

// The name for a link, with its end nodes' current labels, after the link's
// own name when it has one (#557): "VPN tunnel 1 (FW <> TGW)". The picker
// adds port labels or a number to names that repeat (linkPickerNames).
const linkOptionLabel = (wm: Weathermap, link: Link) => joinLinkName(linkOptionParts(wm, link));

// How the link tooltip names a side of `link` (#596): the side's Direction
// Label, or the end it was measured at, "at CORE-A". On a link through VIA
// nodes the tooltip reads each side from the chain's end segment (#627), so
// the name comes from there, and so does the Direction Label field that sets
// it: `from` is that segment. Like the panel, this looks the end nodes up by
// id, for their current labels; a link keeps copies of its nodes, which a
// rename leaves behind. `measured` is the name with no Direction Label set.
const tooltipSide = (wm: Weathermap, link: Link, side: 'A' | 'Z') => {
  const nodeOf = (n: Node | undefined) => nodeIn(wm, n);
  const chain = chainEndLinks(
    wm.links,
    link,
    (l) => [nodeOf(l.nodes?.[0]), nodeOf(l.nodes?.[1])] as const,
    (n) => !!n.isConnection
  );
  const from = chain[side] ?? link;
  // The tooltip lays the end segment's side over this link's.
  const data = from === link ? link.sides[side] : { ...link.sides[side], ...from.sides[side] };
  const measured = measuredAtName(nodeOf(from.nodes?.[side === 'A' ? 0 : 1])?.label, side);
  const label = data.directionLabel?.trim();
  return { from, name: label || measured, labelled: !!label, measured };
};

// How a side's second reading field names the side (#470): as the tooltip's
// second reading row names it (tooltipSide), not by a bare A or Z. That is the
// Direction Label, else the end the side is measured at, "at CORE-A", else
// "A side". On a link through VIA nodes, that end is the chain's real end, not
// the VIA. A renamed node shows its new label (#714). The label sits above the
// select, so a long name wraps instead of narrowing the select.
export const secondReadingFieldLabel = (wm: Weathermap, link: Link, sideIndex: number): string => {
  const side = sideIndex === 0 ? 'A' : 'Z';
  const { name, labelled, measured } = tooltipSide(wm, link, side);
  return labelled || measured === `${side} side` ? `Second reading, ${name}` : `Second reading ${name}`;
};

const sideQueryHelp = (wm: Weathermap, link: Link, side: 'A' | 'Z') => {
  const { from, name, labelled } = tooltipSide(wm, link, side);
  const field =
    from === link
      ? `the ${side} side's Direction Label`
      : `the ${side} side's Direction Label on the link ${linkOptionLabel(wm, from)}`;
  return labelled
    ? `Shown in the tooltip as "${name}", ${field}.`
    : `Shown in the tooltip as "${name}". Set ${field} to rename it.`;
};

export const LinkForm = (props: Props) => {
  const { value, onChange, context, selectedNodeId } = props;
  const styles = useStyles2(getStyles);
  // Where focus goes after a delete in this section: Add Link, or the
  // wrapper that explains why it is disabled.
  const addLinkButton = useRef<HTMLElement>(null);
  // Set by Add Link: the new link's A Side picker takes focus when it shows
  // (#722), and lets go of this once it has it.
  const [focusLinkId, setFocusLinkId] = useState<string | null>(null);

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

  // The second reading (#470). Cleared, the key goes, and with the last one
  // the link's second reading unit and label: the link is saved as it was
  // before.
  const handleSecondaryQueryChange = (side: 'A' | 'Z', i: number, frameName: string | undefined) => {
    let weathermap: Weathermap = structuredClone(value);
    const link = weathermap.links[i];
    if (frameName) {
      link.sides[side].secondaryQuery = frameName;
    } else {
      delete link.sides[side].secondaryQuery;
      if (!link.sides?.A?.secondaryQuery && !link.sides?.Z?.secondaryQuery) {
        delete link.secondaryUnits;
        delete link.secondaryLabel;
      }
    }
    onChange(weathermap);
  };

  const handleLabelOffsetChange = (val: number, i: number, side: 'A' | 'Z') => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.links[i].sides[side].labelOffset = val;
    onChange(weathermap);
  };

  const handleDashboardLinkChange = (raw: string, i: number, side: 'A' | 'Z') => {
    let weathermap: Weathermap = structuredClone(value);
    // Saved as typed (#722), so the field keeps it: the panel opens it only
    // through sanitizeUrl, and the field says when it can't be used.
    weathermap.links[i].sides[side].dashboardLink = raw;
    onChange(weathermap);
  };

  const addNewLink = () => {
    // From the selected (else the last) node to the next one: never a
    // self-link, so with fewer than two nodes there is nothing to add.
    const ends = newLinkEnds(value.nodes, value.links, selectedNodeId);
    if (!ends) {
      return;
    }
    let weathermap: Weathermap = structuredClone(value);
    const link: Link = {
      id: uuidv4(),
      nodes: ends,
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
      arrows: { ...NEW_LINK_ARROWS },
      showThroughputPercentage: false,
    };
    for (const end of ends) {
      const slot = weathermap.nodes[findNodeIndex(end)]?.anchors?.[Anchor.Center];
      if (slot) {
        slot.numLinks++;
      }
    }
    weathermap.links.push(link);
    onChange(weathermap);
    setCurrentLink(link);
    setFocusLinkId(link.id);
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
    setCurrentLink(null);
  };

  const [currentLink, setCurrentLink] = useState<Link | null>(null);
  // The picker shows the selected link only while it still exists, so a link
  // deleted anywhere (Clear All here, or with its node in the node editor)
  // never lingers in it.
  const selectedLink = value.links.find((l) => l.id === currentLink?.id) ?? null;

  // A connection (VIA) node takes one link in and one link out, as Add Link
  // keeps to (newLinkEnds). So a link's A Side offers a VIA that no other link
  // starts at, and its Z Side one that no other link ends at, never the
  // link's own other end (#722). Whatever the side holds now is always
  // offered, so a saved map shows its ends as saved.
  const sideOptions = (link: Link, side: 'A' | 'Z'): Node[] => {
    const slot = side === 'A' ? 0 : 1;
    const current = link.nodes?.[slot]?.id;
    const otherEnd = link.nodes?.[1 - slot]?.id;
    const taken = (n: Node) =>
      value.links.some((l) => l.id !== link.id && l.nodes?.[slot]?.id === n.id) || n.id === otherEnd;
    return value.nodes.filter((n) => n.id === current || !n.isConnection || !taken(n));
  };

  // A number-typed time column is left out (#670), unless the map is bound to it.
  const dataWithIds = buildQueryOptions(context.data, { bound: collectQueryBindings(value) });
  // Picker names that tell VIA points and parallel links apart (#722).
  const linkNames = linkPickerNames(value.links, (l) => linkOptionParts(value, l));
  const linkName = (link: Link) => linkNames.get(link?.id) ?? linkOptionLabel(value, link);
  const nodeNames = nodePickerNames(value);
  const sideNodeName = (node: Node | undefined) => (node ? (nodeNames.get(node.id) ?? nodeEndName(node)) : '');
  // The unit a link's values and bandwidth are shown in, as the panel picks it.
  const linkUnit = (link: Link) => link.units || value.settings.link.defaultUnits || 'bps';
  // The decimals the tooltip's Bandwidth row uses (#557): the link's own, else
  // the panel's.
  const bandwidthDecimals = (link: Link) => decimalsOrPanel(link.bandwidthDecimals, value.settings.link.linkDecimals);
  // The second reading select's value (#470). A saved query the current data
  // doesn't return still shows, so it can be seen and cleared, marked
  // "(no data)" like a missing scale profile. A template variable that
  // resolves to a returned series is not missing.
  const secondaryQueryValue = (query: string | undefined): SelectableValue<string> | null => {
    if (!query) {
      return null;
    }
    const found = dataWithIds.find((p) => p.value === query);
    if (found) {
      return found;
    }
    let resolved = query;
    try {
      resolved = getTemplateSrv()?.replace(query) ?? query;
    } catch {
      // No template service (tests, some hosts): use the saved text.
    }
    const returned = resolved !== query && dataWithIds.some((p) => p.value === resolved);
    // The marker leads, so a narrow select that truncates the name keeps it.
    return { label: returned ? query : `${NO_DATA} ${query}`, value: query };
  };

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
  // Color Scale choices (#469): the default scale, then each profile.
  const scaleProfiles = savedScaleProfiles(value);
  const scaleProfileOptions = (link: Link): Array<SelectableValue<string>> => {
    const options: Array<SelectableValue<string>> = [
      {
        label: 'Default (panel scale)',
        value: DEFAULT_SCALE,
        description: value.settings.scale?.title ? `Color Scale: ${value.settings.scale.title}` : 'Color Scale',
      },
      ...scaleProfiles.map((p) => ({
        label: p.name || 'Unnamed profile',
        value: p.id,
        description: [
          p.mode === 'value' ? 'Absolute Value' : 'Percentage',
          p.mode === 'value' && typeof p.unit === 'string' && p.unit !== '' ? unitSymbol(p.unit) : undefined,
          p.signedValues ? 'signed' : undefined,
        ]
          .filter(Boolean)
          .join(', '),
      })),
    ];
    const id = link.scaleProfile;
    if (typeof id === 'string' && id !== '' && !scaleProfiles.some((p) => p.id === id)) {
      options.push({
        label: 'Missing profile',
        value: id,
        description: 'Uses the Default scale until you pick another one.',
      });
    }
    return options;
  };
  // A link on a value-mode profile ignores the percentage switches (#469);
  // the same rule the panel applies.
  const scales = resolveScales(value);
  const valueOnlyProfile = (link: Link) => {
    const scale = scaleForLink(scales, link);
    return scale.key !== undefined && scale.mode === 'value';
  };
  // The unit a link without Link Units reads in from its profile, the same
  // rule the panel applies; undefined when it doesn't lend one.
  const profileUnit = (link: Link) => (link.units ? undefined : profileLinkUnit(scaleForLink(scales, link)));
  const hasSecondaryUnits = (link: Link) => typeof link.secondaryUnits === 'string' && link.secondaryUnits !== '';
  const valueDisplayModeTooltip = (what: string) =>
    `How ${what} is resolved over the dashboard time range. Panel default follows Panel Options → Value Display Mode.`;
  // Link type settings (#268) belong to the whole link: on a link through
  // VIA points every segment takes them, so its line, marker and labels
  // agree. Only what the user picks is saved; a type's defaults never are.
  const updateLinkChain = (i: number, update: (link: Link) => void) => {
    let wm = structuredClone(value);
    const chain = resolveLinkChain(wm.links, wm.links[i].id);
    wm.links.forEach((l) => {
      if (chain.has(l.id)) {
        update(l);
      }
    });
    onChange(wm);
  };
  // What Line Style and Value Labels fall back to (#268): the type's, or a
  // plain link's.
  const typeDefaultsOf = (link: Link) => getLinkPresentation({ type: link.type, typeLabel: link.typeLabel });
  const defaultWord = (link: Link) => (isLinkType(link.type) ? 'Type default' : 'Default');

  return (
    <React.Fragment>
      <h6
        style={{
          padding: '10px 0px 5px 0px',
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
        aria-label="Link to edit"
        onChange={(v) => {
          setCurrentLink(v as Link);
          setFocusLinkId(null);
        }}
        value={selectedLink}
        options={value.links}
        getOptionLabel={(link) => linkName(link as unknown as Link)}
        // A long name is cut in the middle, with the whole name on hover (#722).
        formatOptionLabel={(link) => <MiddleCut text={linkName(link as unknown as Link)} />}
        getOptionValue={(link) => link.id}
        className={styles.nodeSelect}
        placeholder={'Select a link'}
        isClearable
      ></Select>

      {value.links.map((link: Link, i) => {
        if (currentLink && link.id === currentLink.id) {
          return (
            <React.Fragment key={link.id}>
              <InlineField
                grow
                label={'Link Name'}
                tooltip={
                  'What this link is called, e.g. VPN tunnel 1. The tooltip header, screen readers and this list use it; empty names the link by its ends (A → Z).'
                }
                style={{ width: '100%' }}
              >
                <Input
                  id={`nwm-link-name-${i}`}
                  // On a link through VIA nodes, any segment shows and sets
                  // the first segment's name, the one the link is shown by
                  // (#722). The other segments' own names are left alone.
                  value={namingLink(value, link).name ?? ''}
                  onChange={(e) => {
                    let wm = structuredClone(value);
                    const name = e.currentTarget.value;
                    const id = namingLink(value, link).id;
                    const target = wm.links.find((l) => l.id === id) ?? wm.links[i];
                    if (name.trim() !== '') {
                      target.name = name;
                    } else {
                      delete target.name;
                    }
                    onChange(wm);
                  }}
                  placeholder={'e.g. VPN 1'}
                  type={'text'}
                  className={styles.nodeLabel}
                  name={'linkName'}
                />
              </InlineField>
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
                        // Controlled by the end node itself, so a rename shows
                        // here while the link is open. No end shows the
                        // placeholder.
                        value={(nodeIn(value, link.nodes?.[sideIndex]) ?? null) as unknown as SelectableValue<String>}
                        options={sideOptions(link, sName) as unknown as Array<SelectableValue<String>>}
                        getOptionLabel={(node) => sideNodeName(node as unknown as Node)}
                        formatOptionLabel={(node) => <MiddleCut text={sideNodeName(node as unknown as Node)} />}
                        getOptionValue={(node) => node.id}
                        className={styles.nodeSelect}
                        placeholder={`Select ${sName} Side`}
                        // After Add Link, focus goes to the new link's A Side
                        // picker instead of staying on the button (#722).
                        autoFocus={sName === 'A' && focusLinkId === link.id}
                        onFocus={() => setFocusLinkId(null)}
                      ></Select>
                    </InlineField>
                    {(link.nodes?.[1]?.isConnection && sName === 'Z') ||
                    (link.nodes?.[0]?.isConnection && sName === 'A') ||
                    (link.nodes?.[0]?.isConnection && link.nodes?.[1]?.isConnection) ? (
                      ''
                    ) : (
                      <InlineField
                        grow
                        label={`${sName} Side Query`}
                        labelWidth={'auto'}
                        htmlFor={`nwm-link-query-${sName}`}
                      >
                        <Select
                          // Tied to its label (htmlFor) so screen readers name
                          // the query picker.
                          inputId={`nwm-link-query-${sName}`}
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
                      // The second reading (#470), named by the side's end,
                      // its label above the select so the select keeps the
                      // pane's width.
                      <Field
                        className={styles.stackedField}
                        label={
                          <StackedLabel
                            htmlFor={`nwm-link-secondary-query-${sName}`}
                            text={secondReadingFieldLabel(value, link, sideIndex)}
                            tooltip={
                              "Optional: a second value shown after the first on this side's label, e.g. traffic next to Rx power. Text only: the link color still follows the side query. Set its unit and label under Link Options."
                            }
                          />
                        }
                      >
                        <Select
                          inputId={`nwm-link-secondary-query-${sName}`}
                          onChange={(v) => {
                            handleSecondaryQueryChange(sName, i, v ? v.value : undefined);
                          }}
                          value={secondaryQueryValue(side.secondaryQuery)}
                          options={dataWithIds}
                          className={styles.querySelect}
                          placeholder={'None'}
                          formatOptionLabel={secondReadingOptionLabel}
                          isClearable
                          menuShouldPortal
                        ></Select>
                      </Field>
                    )}
                    {(link.nodes?.[1]?.isConnection && sName === 'Z') ||
                    (link.nodes?.[0]?.isConnection && sName === 'A') ||
                    (link.nodes?.[0]?.isConnection && link.nodes?.[1]?.isConnection) ? (
                      ''
                    ) : (
                      <React.Fragment>
                        <InlineField grow label={`${sName} Bandwidth #`} style={{ width: '100%' }}>
                          <Input
                            id={`nwm-link-bandwidth-${sName}`}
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
                          bandwidthHint(side.bandwidth, linkUnit(link), bandwidthDecimals(link)) && (
                            // Not with a Bandwidth Query: the query's value is used instead.
                            <div className={styles.fieldHint} data-testid={`nwm-bandwidth-hint-${sName}`}>
                              {bandwidthHint(side.bandwidth, linkUnit(link), bandwidthDecimals(link))}
                            </div>
                          )}
                        <InlineField
                          grow
                          label={`${sName} Bandwidth Query`}
                          style={{ width: '100%' }}
                          labelWidth={'auto'}
                          htmlFor={`nwm-link-bandwidth-query-${sName}`}
                        >
                          <Select
                            inputId={`nwm-link-bandwidth-query-${sName}`}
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
                            ariaLabelForHandle={`${sName} Label Offset %`}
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
                            inputId={`nwm-link-anchor-${sName}`}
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
                        <UrlField
                          id={`nwm-link-dashboard-link-${sName}`}
                          label={`${sName} Dashboard Link`}
                          style={{ width: '100%' }}
                          value={side.dashboardLink}
                          onChange={(raw) => handleDashboardLinkChange(raw, i, sName)}
                          example="/d/abc"
                          placeholder={'Link specific dashboard'}
                          inputClassName={styles.nodeLabel}
                          name={`${sName}dashboardLink`}
                        />
                        <InlineField grow label={`${sName} Port Label`} style={{ width: '100%' }}>
                          <Input
                            id={`nwm-link-port-label-${sName}`}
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
                            ariaLabelForHandle={`${sName} Port Label Offset %`}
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
                            ariaLabelForHandle={`${sName} Port Label Distance`}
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
                        <InlineField
                          grow
                          label={`${sName} Direction Label`}
                          tooltip={
                            'Names this side in the link tooltip and its graph legend, e.g. To WAN. Left empty, the tooltip names the end the reading was measured at, as shown here.'
                          }
                          style={{ width: '100%' }}
                        >
                          <Input
                            id={`nwm-link-direction-label-${sName}`}
                            value={side.directionLabel ?? ''}
                            onChange={(e) => {
                              let weathermap: Weathermap = structuredClone(value);
                              weathermap.links[i].sides[sName].directionLabel = e.currentTarget.value || undefined;
                              onChange(weathermap);
                            }}
                            // What the tooltip shows while this is empty (#596).
                            placeholder={tooltipSide(value, link, sName).measured}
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
              {/* Link type (#268): what kind of connection this is. */}
              <InlineFieldRow className={styles.row2}>
                <InlineField
                  grow
                  label={'Link Type'}
                  style={{ width: '100%' }}
                  className={styles.shrinkField}
                  tooltip={
                    'What kind of connection this is, for the eye only. It sets defaults for the line style, direction and value labels, and adds a marker and a legend row. The settings below always win.'
                  }
                >
                  <Select
                    inputId={`nwm-link-type-${i}`}
                    options={linkTypeOptions}
                    value={isLinkType(link.type) ? link.type : NO_TYPE}
                    onChange={(v) => {
                      updateLinkChain(i, (l) => {
                        if (isLinkType(v?.value)) {
                          l.type = v.value;
                        } else {
                          delete l.type;
                        }
                        // A custom type's name goes with it.
                        if (l.type !== 'custom') {
                          delete l.typeLabel;
                        }
                      });
                    }}
                  />
                </InlineField>
              </InlineFieldRow>
              {link.type === 'custom' && (
                <InlineField
                  grow
                  label={'Type Name'}
                  style={{ width: '100%' }}
                  tooltip={'What this custom type is called in the tooltip, the legend and to screen readers.'}
                >
                  <Input
                    id={`nwm-link-type-label-${i}`}
                    value={link.typeLabel ?? ''}
                    placeholder={'e.g. Dark fiber'}
                    type={'text'}
                    className={styles.nodeLabel}
                    onChange={(e) => {
                      const label = e.currentTarget.value;
                      updateLinkChain(i, (l) => {
                        if (label.trim() !== '') {
                          l.typeLabel = label;
                        } else {
                          delete l.typeLabel;
                        }
                      });
                    }}
                  />
                </InlineField>
              )}
              <InlineFieldRow className={styles.row2}>
                <InlineField
                  grow
                  label={'Line Style'}
                  style={{ width: '100%' }}
                  className={styles.shrinkField}
                  tooltip={
                    "How the line is drawn. Default follows the link type, or solid without one. A down or Unknown link keeps its status dash, and the panel's flow animation its moving dash."
                  }
                >
                  <Select
                    inputId={`nwm-link-line-style-${i}`}
                    options={[
                      {
                        label: `${defaultWord(link)} (${LINE_STYLE_NAMES[typeDefaultsOf(link).lineStyle]})`,
                        value: TYPE_DEFAULT,
                      },
                      ...LINK_LINE_STYLES.map((style) => ({ label: LINE_STYLE_NAMES[style], value: style })),
                    ]}
                    value={
                      (LINK_LINE_STYLES as readonly string[]).includes(link.lineStyle as string)
                        ? link.lineStyle
                        : TYPE_DEFAULT
                    }
                    onChange={(v) => {
                      updateLinkChain(i, (l) => {
                        const style = LINK_LINE_STYLES.find((s) => s === v?.value);
                        if (style) {
                          l.lineStyle = style;
                        } else {
                          delete l.lineStyle;
                        }
                      });
                    }}
                  />
                </InlineField>
              </InlineFieldRow>
              <InlineFieldRow className={styles.row2}>
                <InlineField
                  grow
                  label={'Value Labels'}
                  style={{ width: '100%' }}
                  className={styles.shrinkField}
                  tooltip={
                    "Whether this link shows its value labels. Default follows the link type, or shown without one. The tooltip shows the values either way, and Panel Options → Layers → Show Value Labels hides every link's."
                  }
                >
                  <Select
                    inputId={`nwm-link-value-labels-${i}`}
                    options={[
                      {
                        label: `${defaultWord(link)} (${typeDefaultsOf(link).valueLabels ? 'Shown' : 'Hidden'})`,
                        value: TYPE_DEFAULT,
                      },
                      { label: 'Shown', value: 'shown' },
                      { label: 'Hidden', value: 'hidden' },
                    ]}
                    value={
                      typeof link.valueLabels === 'boolean' ? (link.valueLabels ? 'shown' : 'hidden') : TYPE_DEFAULT
                    }
                    onChange={(v) => {
                      updateLinkChain(i, (l) => {
                        if (v?.value === 'shown' || v?.value === 'hidden') {
                          l.valueLabels = v.value === 'shown';
                        } else {
                          delete l.valueLabels;
                        }
                      });
                    }}
                  />
                </InlineField>
              </InlineFieldRow>
              {/* Scale profiles (#469): shown once the map has a profile, or
                  when this link names one that is gone, so it can be cleared. */}
              {(scaleProfiles.length > 0 || link.scaleProfile !== undefined) && (
                <InlineFieldRow className={styles.row2}>
                  <InlineField
                    grow
                    label={'Color Scale'}
                    style={{ width: '100%' }}
                    className={styles.shrinkField}
                    tooltip={
                      'The color scale this link is colored by. Default is the panel Color Scale; profiles are set up under Scale Profiles.'
                    }
                  >
                    <Select
                      inputId="nwm-link-scale-profile"
                      options={scaleProfileOptions(link)}
                      value={
                        typeof link.scaleProfile === 'string' && link.scaleProfile !== ''
                          ? link.scaleProfile
                          : DEFAULT_SCALE
                      }
                      onChange={(v) => {
                        let wm = structuredClone(value);
                        if (v?.value && v.value !== DEFAULT_SCALE) {
                          wm.links[i].scaleProfile = v.value;
                        } else {
                          // Back on the default: no key, as before profiles.
                          delete wm.links[i].scaleProfile;
                        }
                        onChange(wm);
                      }}
                    />
                  </InlineField>
                </InlineFieldRow>
              )}
              <InlineFieldRow className={styles.row2}>
                <InlineField grow label={`Link Units`} style={{ width: '100%' }}>
                  <NamedUnitPicker
                    label="Link Units"
                    onChange={(val) => {
                      let wm = structuredClone(value);
                      wm.links[i].units = val;
                      onChange(wm);
                    }}
                    value={link.units}
                  />
                </InlineField>
              </InlineFieldRow>
              <InlineField
                grow
                label="Capacity Label"
                tooltip={
                  "What the sides' Bandwidth is when it is not bandwidth, e.g. Max-prefix limit. The tooltip names its Bandwidth row with it and shows the share as Used (%). Empty says Bandwidth and Throughput (%)."
                }
                style={{ width: '100%' }}
              >
                <Input
                  id={`nwm-link-capacity-label-${i}`}
                  value={link.capacityLabel ?? ''}
                  onChange={(e) => {
                    let wm = structuredClone(value);
                    const label = e.currentTarget.value;
                    if (label.trim() !== '') {
                      wm.links[i].capacityLabel = label;
                    } else {
                      delete wm.links[i].capacityLabel;
                    }
                    onChange(wm);
                  }}
                  placeholder={'Bandwidth'}
                  type={'text'}
                  className={styles.nodeLabel}
                  name={'capacityLabel'}
                />
              </InlineField>
              <DecimalsField
                id={`nwm-link-bandwidth-decimals-${i}`}
                label="Bandwidth Decimals"
                tooltip="Decimal places of the tooltip's Bandwidth row, e.g. 2 for a 1.25 Gb/s tunnel. Empty follows Panel Options → Link Value Decimal Places."
                value={link.bandwidthDecimals}
                onChange={(decimals) => {
                  let wm = structuredClone(value);
                  if (decimals === undefined) {
                    delete wm.links[i].bandwidthDecimals;
                  } else {
                    wm.links[i].bandwidthDecimals = decimals;
                  }
                  onChange(wm);
                }}
              />
              {/* The unit picker's placeholder is fixed ("Choose"), so say
                  here which unit the link reads in from its profile. */}
              {profileUnit(link) && (
                <div className={styles.hint} data-testid="nwm-link-units-from-profile">
                  From profile ({unitSymbol(profileUnit(link)!)}). Pick a unit to override it.
                </div>
              )}
              {/* Second reading unit (#470): shown once a side has one. Its
                  label sits above the picker: beside it, the label left the
                  picker too narrow for a unit name in the options pane. */}
              {(link.sides?.A?.secondaryQuery || link.sides?.Z?.secondaryQuery) && (
                <Field
                  className={styles.stackedField}
                  label={
                    <StackedLabel
                      text={'Second reading units'}
                      tooltip={
                        "The unit of both sides' second reading. Empty uses the link's own unit (Link Units, or its scale profile's unit)."
                      }
                    />
                  }
                >
                  <NamedUnitPicker
                    label="Second reading units"
                    onChange={(val) => {
                      let wm = structuredClone(value);
                      if (val) {
                        wm.links[i].secondaryUnits = val;
                      } else {
                        delete wm.links[i].secondaryUnits;
                      }
                      onChange(wm);
                    }}
                    value={link.secondaryUnits}
                  />
                </Field>
              )}
              {/* Like the Link Units hint above: the picker says "Choose", so
                  say which unit an unset second reading reads in. */}
              {(link.sides?.A?.secondaryQuery || link.sides?.Z?.secondaryQuery) && !hasSecondaryUnits(link) && (
                <div className={styles.hint} data-testid="nwm-link-secondary-units-from-link">
                  Same as the link ({unitSymbol(linkUnits(link, scales, value.settings.link.defaultUnits))}). Pick a
                  unit to override it.
                </div>
              )}
              {(link.sides?.A?.secondaryQuery || link.sides?.Z?.secondaryQuery) && (
                <Field
                  className={styles.stackedField}
                  label={
                    <StackedLabel
                      htmlFor={`nwm-link-secondary-label-${i}`}
                      text={'Second reading label'}
                      tooltip={
                        'What the second reading is, e.g. Traffic. The link tooltip and screen readers use it; empty says "Second reading".'
                      }
                    />
                  }
                >
                  <Input
                    id={`nwm-link-secondary-label-${i}`}
                    value={link.secondaryLabel ?? ''}
                    onChange={(e) => {
                      let wm = structuredClone(value);
                      const label = e.currentTarget.value;
                      if (label.trim() !== '') {
                        wm.links[i].secondaryLabel = label;
                      } else {
                        delete wm.links[i].secondaryLabel;
                      }
                      onChange(wm);
                    }}
                    placeholder={'e.g. Traffic'}
                    type={'text'}
                    className={styles.nodeLabel}
                    name={'secondaryLabel'}
                  />
                </Field>
              )}
              {/* A link on a value-mode scale profile always shows its value
                  (#469): a percentage of, say, an optical level means nothing.
                  The switch says so instead of doing nothing. */}
              <InlineField
                grow
                label={'Show Throughput as Percentage'}
                disabled={valueOnlyProfile(link)}
                className={valueOnlyProfile(link) ? styles.disabledField : undefined}
                tooltip={
                  valueOnlyProfile(link)
                    ? 'Not available: this link uses a scale profile in Absolute Value mode, so it always shows its value.'
                    : undefined
                }
              >
                <InlineSwitch
                  aria-label="Show Throughput as Percentage"
                  disabled={valueOnlyProfile(link)}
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
                  id={`nwm-link-offset-${i}`}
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
                      id={`nwm-link-waypoint-x-${wpIndex}`}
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
                      id={`nwm-link-waypoint-y-${wpIndex}`}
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
                    // from them can land far from the visible link. A saved
                    // position that can't be read (null, missing) is kept as
                    // saved (#339, #589) and drawn at its finite copy.
                    const drawnAt = (end: Node | undefined) => {
                      const node = wm.nodes.find((n) => n.id === end?.id) ?? end;
                      return node ? finitePosition(node.position) : undefined;
                    };
                    const aPos = drawnAt(l.nodes[0]);
                    const zPos = drawnAt(l.nodes[1]);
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
                    ariaLabelForHandle={'Corner Radius'}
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
                  id={`nwm-link-single-direction-${i}`}
                  // A type's direction (#268) shows here until the link sets its own.
                  value={link.singleDirection ?? getLinkPresentation(link).singleDirection ?? false}
                  onChange={(e) => {
                    let options = structuredClone(value);
                    options.links[i].singleDirection = e.currentTarget.checked;
                    onChange(options);
                  }}
                />
              </InlineField>
              {/* A one-way type (#268, Power) says where the switch's state
                  comes from, and a link that turned it off can go back. */}
              {isLinkType(link.type) &&
                LINK_TYPE_DEFAULTS[link.type].singleDirection &&
                (typeof link.singleDirection !== 'boolean' ? (
                  <div className={styles.hint} data-testid="nwm-link-direction-from-type">
                    One way from the {linkTypeName(link)} type.
                  </div>
                ) : link.singleDirection !== LINK_TYPE_DEFAULTS[link.type].singleDirection ? (
                  <div className={styles.hint} data-testid="nwm-link-direction-override">
                    Two-way: overrides the {linkTypeName(link)} type.{' '}
                    <Button
                      variant="secondary"
                      fill="text"
                      size="sm"
                      onClick={() => {
                        let options = structuredClone(value);
                        delete options.links[i].singleDirection;
                        onChange(options);
                      }}
                    >
                      Use type default
                    </Button>
                  </div>
                ) : null)}
              <InlineField
                grow
                label={'Traffic Animation'}
                className={styles.inlineField}
                tooltip={
                  'Animated dots along this link. Inherit follows the panel-level Animation switch; Enabled animates this link even when the panel switch is off; Disabled never animates it.'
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
                  ariaLabelForHandle={'Arrow Meeting Point (%)'}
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
                    ariaLabelForHandle="Link Stroke Width"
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
                        ariaLabelForHandle="Arrow Width"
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
                        ariaLabelForHandle="Arrow Height"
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
                        ariaLabelForHandle="Arrow Offset"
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
                      link.arrows = { ...currentLink!.arrows };
                      link.stroke = currentLink!.stroke;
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
                  inputId={`nwm-link-status-query-${i}`}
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
              <InlineField
                grow
                label="Missing Data Shows As"
                tooltip="How this link draws a reading that is not there, for its values and its status. Panel default follows Panel Options → Missing Data Shows As."
                style={{ width: '100%' }}
              >
                <Select
                  aria-label="Link Missing Data Shows As"
                  options={missingDataOverrideOptions(panelMissingData(value.settings.missingData))}
                  value={isMissingDataMode(link.missingData) ? link.missingData : MISSING_DATA_PANEL_DEFAULT}
                  onChange={(v) => {
                    let weathermap: Weathermap = structuredClone(value);
                    if (isMissingDataMode(v?.value)) {
                      weathermap.links[i].missingData = v.value;
                    } else {
                      delete weathermap.links[i].missingData;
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
                  id={`nwm-link-blink-${i}`}
                  value={link.statusBlink ?? false}
                  onChange={(e) => {
                    let weathermap: Weathermap = structuredClone(value);
                    weathermap.links[i].statusBlink = e.currentTarget.checked;
                    onChange(weathermap);
                  }}
                />
              </InlineField>
              {/*
                Status Mappings (#557): what each status reading means. A link
                without any keeps the rule it was saved with (under 1 = down).
              */}
              <p style={{ margin: '8px 0 4px', fontSize: '12px', fontWeight: 600 }}>Status Mappings</p>
              <p style={{ margin: '0 0 6px', fontSize: '11px', opacity: 0.7 }}>
                When the status value ≥ threshold, the link takes that state. The highest matching threshold wins, and a
                value below every threshold is Down. Without mappings, a value under 1 is Down.
              </p>
              {(link.statusMappings ?? []).length > 0 && (
                <div className={styles.mappingGrid}>
                  <span className={styles.mappingHead} aria-hidden>
                    Value ≥
                  </span>
                  <span className={styles.mappingHead} aria-hidden>
                    State
                  </span>
                  <span />
                  {(link.statusMappings ?? []).map((mapping, mi) => (
                    <React.Fragment key={mi}>
                      <Input
                        type="number"
                        aria-label={`Status mapping ${mi + 1} threshold`}
                        value={mapping.value}
                        onChange={(e) => {
                          let weathermap: Weathermap = structuredClone(value);
                          const m = weathermap.links[i].statusMappings![mi];
                          m.value = finiteOrFallback(e.currentTarget.valueAsNumber, m.value);
                          onChange(weathermap);
                        }}
                        width={8}
                      />
                      <Select
                        aria-label={`Status mapping ${mi + 1} state`}
                        options={LINK_STATUS_STATES}
                        value={isLinkStatusState(mapping.state) ? mapping.state : null}
                        onChange={(v) => {
                          if (!isLinkStatusState(v?.value)) {
                            return;
                          }
                          let weathermap: Weathermap = structuredClone(value);
                          weathermap.links[i].statusMappings![mi].state = v.value;
                          onChange(weathermap);
                        }}
                        width={14}
                        menuShouldPortal
                      />
                      <IconButton
                        name="trash-alt"
                        tooltip={`Remove status mapping ${mi + 1}`}
                        onClick={() => {
                          let weathermap: Weathermap = structuredClone(value);
                          weathermap.links[i].statusMappings!.splice(mi, 1);
                          // No mappings left: the link reads by the default rule
                          // again, and saves as it did before it had any.
                          if (weathermap.links[i].statusMappings!.length === 0) {
                            delete weathermap.links[i].statusMappings;
                          }
                          onChange(weathermap);
                        }}
                      />
                    </React.Fragment>
                  ))}
                </div>
              )}
              <Button
                variant="secondary"
                icon="plus"
                size="sm"
                onClick={() => {
                  let weathermap: Weathermap = structuredClone(value);
                  const existing = weathermap.links[i].statusMappings ?? [];
                  // The first Add gives the three states to start from (0 down,
                  // 0.5 degraded, 1 up); later ones add a row to edit.
                  weathermap.links[i].statusMappings =
                    existing.length === 0
                      ? [
                          { value: 0, state: 'down' },
                          { value: 0.5, state: 'degraded' },
                          { value: 1, state: 'up' },
                        ]
                      : [...existing, { value: 0, state: 'degraded' }];
                  onChange(weathermap);
                }}
                style={{ marginTop: '4px', marginBottom: '8px', ...SMALL_BUTTON_SIDES }}
              >
                Add Mapping
              </Button>
              {(link.statusMappings ?? []).some((m) => m?.state === 'degraded') && (
                <InlineLabel width={'auto'} style={{ marginBottom: '4px' }}>
                  Degraded Color:
                  <ColorPicker
                    color={link.statusDegradedColor || DEGRADED_COLOR}
                    onChange={(color) => {
                      let weathermap: Weathermap = structuredClone(value);
                      weathermap.links[i].statusDegradedColor = color;
                      onChange(weathermap);
                    }}
                  />
                </InlineLabel>
              )}
              {/*
                Primary/backup role (#557). None saves no field, so a link
                without a role saves as it always did.
              */}
              <FormDivider title="Link Role" />
              <InlineField
                label="Role"
                tooltip="A Backup link is drawn muted while idle and highlighted in blue while it carries traffic. Primary is named in the tooltip."
              >
                <RadioButtonGroup
                  // Stable id: without it @grafana/ui regenerates the radio
                  // input ids on every render (#162).
                  id={`nwm-link-role-${link.id}`}
                  options={[{ label: 'None', value: ROLE_NONE }, ...LINK_ROLES]}
                  value={isLinkRole(link.role) ? link.role : ROLE_NONE}
                  onChange={(v) => {
                    let weathermap: Weathermap = structuredClone(value);
                    if (isLinkRole(v)) {
                      weathermap.links[i].role = v;
                    } else {
                      delete weathermap.links[i].role;
                    }
                    onChange(weathermap);
                  }}
                />
              </InlineField>
              {link.role === 'backup' && (
                <InlineField
                  label="Active Above"
                  tooltip="The backup carries traffic while either side's value, in this link's units, is greater than this. Empty means 0: any traffic at all. Set it above the keepalives of a tunnel that is never quite idle."
                >
                  <Input
                    type="number"
                    aria-label="Backup Active Above"
                    placeholder="0"
                    value={link.backupActiveAbove ?? ''}
                    onChange={(e) => {
                      let weathermap: Weathermap = structuredClone(value);
                      const n = e.currentTarget.valueAsNumber;
                      if (Number.isFinite(n)) {
                        weathermap.links[i].backupActiveAbove = n;
                      } else {
                        delete weathermap.links[i].backupActiveAbove;
                      }
                      onChange(weathermap);
                    }}
                    width={20}
                  />
                </InlineField>
              )}
              <FormDivider title="Tooltip Extra Metrics" />
              {(link.tooltipMetrics ?? []).map((metric: LinkTooltipMetric, mi: number) => (
                <React.Fragment key={mi}>
                  <InlineFieldRow>
                    <InlineField grow label={`Metric ${mi + 1} Label`} style={{ width: '100%' }}>
                      <Input
                        id={`nwm-link-metric-label-${i}-${mi}`}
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
                    label={`Metric ${mi + 1} Scope`}
                    tooltip="Per side shows a reading for each side, named like the tooltip's other rows. Whole link is one reading of the link itself, such as a path's latency or a BGP session's state: one row, with no side."
                  >
                    <RadioButtonGroup
                      aria-label={`Metric ${mi + 1} Scope`}
                      options={METRIC_SCOPES}
                      value={isWholeLinkMetric(metric) ? 'link' : 'side'}
                      onChange={(scope) => {
                        let wm = structuredClone(value);
                        const m = wm.links[i].tooltipMetrics![mi];
                        if (scope === 'link') {
                          m.scope = 'link';
                          // A metric with only a Z side query keeps it as
                          // its one query.
                          if (!m.queryA && m.queryZ) {
                            m.queryA = m.queryZ;
                            delete m.queryZ;
                          }
                        } else {
                          delete m.scope;
                        }
                        onChange(wm);
                      }}
                    />
                  </InlineField>
                  <InlineField
                    grow
                    label={isWholeLinkMetric(metric) ? `Metric ${mi + 1} Query` : `Metric ${mi + 1} A Side Query`}
                    tooltip={
                      isWholeLinkMetric(metric)
                        ? 'The series of the whole link. The tooltip shows it in one row with no side.'
                        : sideQueryHelp(value, link, 'A')
                    }
                    style={{ width: '100%' }}
                    htmlFor={`nwm-link-metric-query-a-${i}-${mi}`}
                  >
                    <Select
                      // Tied to its label (htmlFor), one id per metric, so
                      // screen readers name each metric's query picker. The
                      // whole-link Query edits queryA, so it keeps this id.
                      inputId={`nwm-link-metric-query-a-${i}-${mi}`}
                      onChange={(v) => {
                        let wm = structuredClone(value);
                        const m = wm.links[i].tooltipMetrics![mi];
                        m.queryA = v ? v.value : undefined;
                        // A whole-link metric reads A, else Z. Clearing its one
                        // Query field clears the Z query kept from Per side too,
                        // so the tooltip shows nothing, as the editor does.
                        if (!v && isWholeLinkMetric(m)) {
                          delete m.queryZ;
                        }
                        onChange(wm);
                      }}
                      value={dataWithIds.find((p) => p.value === metric.queryA) ?? null}
                      options={dataWithIds}
                      formatOptionLabel={formatQueryOptionLabel}
                      placeholder={isWholeLinkMetric(metric) ? 'Select query' : 'Select A side query'}
                      isClearable
                      menuShouldPortal
                    />
                  </InlineField>
                  {!isWholeLinkMetric(metric) && (
                    <InlineField
                      grow
                      label={`Metric ${mi + 1} Z Side Query`}
                      tooltip={sideQueryHelp(value, link, 'Z')}
                      style={{ width: '100%' }}
                      htmlFor={`nwm-link-metric-query-z-${i}-${mi}`}
                    >
                      <Select
                        inputId={`nwm-link-metric-query-z-${i}-${mi}`}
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
                  )}
                  <InlineField grow label={`Metric ${mi + 1} Units`} style={{ width: '100%' }}>
                    <NamedUnitPicker
                      label={`Metric ${mi + 1} Units`}
                      onChange={(val) => {
                        let wm = structuredClone(value);
                        wm.links[i].tooltipMetrics![mi].units = val;
                        onChange(wm);
                      }}
                      value={metric.units}
                    />
                  </InlineField>
                  <DecimalsField
                    id={`nwm-link-metric-decimals-${i}-${mi}`}
                    label={`Metric ${mi + 1} Decimals`}
                    tooltip="Decimal places of this metric, e.g. 0 for a count. Empty follows Panel Options → Link Value Decimal Places."
                    value={metric.decimals}
                    onChange={(decimals) => {
                      let wm = structuredClone(value);
                      if (decimals === undefined) {
                        delete wm.links[i].tooltipMetrics![mi].decimals;
                      } else {
                        wm.links[i].tooltipMetrics![mi].decimals = decimals;
                      }
                      onChange(wm);
                    }}
                  />
                  <ValueMappingsField
                    metric={`Metric ${mi + 1}`}
                    mappings={metric.valueMappings}
                    onChange={(mappings) => {
                      let wm = structuredClone(value);
                      if (mappings === undefined) {
                        delete wm.links[i].tooltipMetrics![mi].valueMappings;
                      } else {
                        wm.links[i].tooltipMetrics![mi].valueMappings = mappings;
                      }
                      onChange(wm);
                    }}
                  />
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
                      style={{ marginBottom: '8px', ...SMALL_BUTTON_SIDES }}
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
                style={{ marginBottom: '8px', ...SMALL_BUTTON_SIDES }}
              >
                Add Metric
              </Button>
              {/* Small and outlined, spaced away from Add Link below, and it
                  asks first. */}
              <div className={styles.linkActions}>
                <ConfirmDeleteButton
                  fill="outline"
                  icon="trash-alt"
                  size="sm"
                  title="Delete link"
                  body={`Delete the link ${nodeIn(value, link.nodes?.[0])?.label || 'No label'} <> ${nodeIn(value, link.nodes?.[1])?.label || 'No label'}?`}
                  onConfirm={() => removeLink(i)}
                  focusAfterDelete={addLinkButton}
                >
                  Delete Link
                </ConfirmDeleteButton>
              </div>
            </React.Fragment>
          );
        }
        return;
      })}

      {value.nodes.length < 2 ? (
        // A link joins two nodes: until there are two, say so instead of
        // failing silently. A disabled button gets no hover or focus, so the
        // reason sits on a focusable wrapper around it.
        <Tooltip content="A link needs two nodes" placement="top">
          <span ref={addLinkButton} className={styles.disabledAddWrap} tabIndex={0} data-testid="nwm-add-link-disabled">
            <Button variant="secondary" icon="plus" size="md" className={styles.addNew} disabled>
              Add Link
            </Button>
          </span>
        </Tooltip>
      ) : (
        <Button
          ref={addLinkButton as React.RefObject<HTMLButtonElement>}
          variant="secondary"
          icon="plus"
          size="md"
          onClick={addNewLink}
          className={styles.addNew}
        >
          Add Link
        </Button>
      )}
      {/* Away from Add, and it asks first. */}
      <div className={styles.clearAllRow}>
        <ConfirmDeleteButton
          fill="outline"
          icon="trash-alt"
          size="sm"
          disabled={value.links.length === 0}
          title="Clear all links"
          body={`Clear ${countOf(value.links.length, 'link')}?`}
          confirmText="Clear all"
          onConfirm={clearLinks}
          focusAfterDelete={addLinkButton}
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
    // A select whose chosen text can be long (a profile name): the field
    // shrinks to the pane and the text is cut, instead of running past it.
    shrinkField: css`
      min-width: 0;
      & > div:last-child {
        min-width: 0;
        flex-shrink: 1;
      }
    `,
    hint: css`
      font-size: 12px;
      opacity: 0.75;
      margin: -4px 0 8px;
    `,
    // A switch that doesn't apply to this link: label and switch look
    // disabled, not only the switch.
    disabledField: css`
      opacity: 0.5;
      cursor: not-allowed;
    `,
    addNew: css`
      width: 100%;
      justify-content: center;
      margin: 10px 0px 0px;
    `,
    disabledAddWrap: css`
      display: block;
      & button {
        pointer-events: none;
      }
    `,
    clearAllRow: css`
      display: flex;
      justify-content: flex-end;
      margin: 8px 0px 10px;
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
    linkActions: css`
      display: flex;
      justify-content: flex-end;
      margin: 5px 0px 24px;
      padding-top: 10px;
      border-top: 1px solid var(--in-content-button-background);
    `,
    row2: css`
      margin-top: 5px;
      max-width: 100%;
    `,
    inlineField: css``,
    // Status Mappings (#557): one row per mapping (value, state, remove),
    // under column heads, so each row reads as one rule in a narrow pane.
    mappingGrid: css`
      display: grid;
      grid-template-columns: auto auto auto;
      justify-content: start;
      align-items: center;
      gap: ${theme.spacing(0.5)};
      margin-bottom: ${theme.spacing(0.5)};
    `,
    mappingHead: css`
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
    `,
    fieldHint: css`
      margin: -${theme.spacing(0.25)} ${theme.spacing(0.5)} ${theme.spacing(0.5)} 0;
      text-align: right;
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.bodySmall.fontSize};
    `,
    // A field with its label above (#470), spaced like the inline rows.
    stackedField: css`
      margin: 5px 0 4px;
    `,
    // Its label wraps a long node name rather than widening the pane.
    stackedLabel: css`
      overflow-wrap: anywhere;
    `,
    stackedLabelIcon: css`
      margin-left: 6px;
      vertical-align: middle;
    `,
  };
};
