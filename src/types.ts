import { DataFrame } from '@grafana/data';

export interface PanelOptions {
  backgroundColor: string;
  backgroundImage?: BGImageOptions;
  panelSize: AreaSize;
  zoomScale: number;
  offset: Position;
  // Opt-in wheel zoom + drag pan while VIEWING the dashboard (#306). The
  // viewer's zoom/pan stays local to their browser session and is never
  // written back into the saved panel options; double-click resets it.
  // Absent = off, preserving the existing behavior (view zoom only via
  // Shift+wheel, no migration required).
  viewZoomPan?: boolean;
  showTimestamp: boolean;
  grid: {
    enabled: boolean;
    size: number;
    guidesEnabled: boolean;
  };
}

export interface BGImageOptions {
  url: string;
  fit: string;
  // When true, the background image is drawn inside the map canvas so it pans
  // and zooms together with the nodes/links instead of staying static.
  attachToCanvas?: boolean;
}

/**
 * Layer visibility (#269). Every field is optional and absent means VISIBLE, so
 * a saved map without this block renders exactly as it always has — no
 * migration, and `needsMigration` is deliberately not extended (adding it there
 * would flag every existing dashboard for a rewrite it does not need).
 *
 * Visibility is a pure DISPLAY concern: hidden elements still resolve their
 * queries and still participate in value mapping and timeline scrubbing. That
 * keeps adjacent behaviour — notably the first-wins ordering of duplicate
 * display names (#204) — identical whether a layer is shown or hidden.
 */
export interface LayerVisibility {
  /** Device names drawn on each node. */
  nodeLabels?: boolean;
  /** The throughput value pill on each half of a link. */
  valueLabels?: boolean;
  /** Per-side interface names drawn alongside each link. */
  portLabels?: boolean;
  /** Zone outlines and their labels (#530). */
  zones?: boolean;
  /** The small letter marker on each link that has a link type (#268). */
  typeMarkers?: boolean;
}

export interface TooltipOptions {
  fontSize: number;
  // Absent on maps saved before the setting existed. The panel then draws the
  // colour that reads on the tooltip background, without saving it.
  textColor?: string;
  backgroundColor: string;
  inboundColor: string;
  outboundColor: string;
  scaleToBandwidth: boolean;
}

export interface AreaSize {
  width: number;
  height: number;
}

// How a metric value is resolved from the data points within the selected
// dashboard time range.
export type ValueMappingMode = 'last' | 'avg' | 'min' | 'max' | 'p95';

// How a reading that isn't there is drawn (#568): a query error, no series,
// or a bound series with no real sample for the moment shown.
// - 'unknown': a third state, neither up nor down. Grey, short-dashed, "no
//   data" on links and a "?" badge on nodes;
// - 'down': the behaviour before the option existed. A missing status is
//   DOWN and a missing value takes the color scale's color for 0;
// - 'lowestThreshold': a missing value takes the lowest threshold's color and
//   a missing status reads up.
// Absent on the panel means 'down', so maps saved before the option render
// as they always have; new maps save 'unknown'. Absent on a link or node
// means the panel's.
export type MissingDataMode = 'unknown' | 'down' | 'lowestThreshold';

export enum Anchor {
  Center = 0,
  Top,
  Bottom,
  Left,
  Right,
}

export interface NodeAnchor {
  numLinks: number;
  numFilledLinks: number;
}

export interface Icon {
  src: string;
  name: string;
  size: AreaSize;
  padding: {
    vertical: number;
    horizontal: number;
  };
  drawInside: boolean;
}

export interface NodeStatusValueMapping {
  value: number;
  color: string;
}

// Text shown in a tooltip metric's row instead of a reading (#557), e.g.
// 6 -> "Established". Matched exactly, after the metric's Value Display Mode.
export interface TooltipValueMapping {
  value: number;
  text: string;
}

export interface NodeTooltipMetric {
  valueMappingMode?: ValueMappingMode;
  label: string;
  query?: string;
  units?: string;
  // Decimal places for this metric only (#557), 0 to 10. Absent follows the
  // panel's settings.link.linkDecimals.
  decimals?: number;
  // Text for coded readings (#557). Absent or empty shows the number.
  valueMappings?: TooltipValueMapping[];
}

export interface Node {
  id: string;
  position: [number, number];
  label?: string;
  showLabel?: boolean;
  dashboardLink?: string;
  openInSameTab?: boolean;
  tooltipMetrics?: NodeTooltipMetric[];
  // Paint order: higher values render on top. Defaults to 0 when unset, in which
  // case nodes keep their creation order (later nodes on top), as before.
  zIndex?: number;
  anchors: {
    [Anchor.Center]: NodeAnchor;
    [Anchor.Top]: NodeAnchor;
    [Anchor.Bottom]: NodeAnchor;
    [Anchor.Left]: NodeAnchor;
    [Anchor.Right]: NodeAnchor;
  };
  useConstantSpacing: boolean;
  compactVerticalLinks: boolean;
  padding: {
    horizontal: number;
    vertical: number;
  };
  colors: {
    font: string;
    background: string;
    border: string;
    statusDown: string;
  };
  nodeIcon: Icon | null;
  useIconBoundaryForLinks?: boolean;
  isConnection: boolean;
  statusQuery?: string;
  statusValueMappingMode?: ValueMappingMode;
  statusValueMappings?: NodeStatusValueMapping[];
  nodeStatusColorTarget?: 'border' | 'background' | 'both';
  // Missing data shows as (#568), for this node's status only. Absent follows
  // the panel's settings.missingData.
  missingData?: MissingDataMode;
  // Per-node font overrides (#179): structural labels can stay small/muted
  // while important device names stand out. Fall back to the global
  // settings.fontSizing.node when unset.
  fontSize?: number;
  fontBold?: boolean;
}

export interface LinkSide {
  bandwidth: number;
  bandwidthQuery: string | undefined;
  query: string | undefined;
  labelOffset: number;
  anchor: Anchor;
  dashboardLink: string;
  portLabel?: string;
  // Slide this side's port label along the link axis (#309). Signed percentage
  // of the link length added to the default near-endpoint position: positive
  // moves it toward the midpoint, negative toward the node. Unset/0 keeps the
  // existing position, so old maps are unchanged.
  portLabelOffset?: number;
  // Move this side's port label perpendicular to the link line (#309): signed
  // pixels away from the axis in the label's natural direction (positive =
  // further from the line, negative = closer / across). Unset/0 keeps the
  // existing distance, so old maps are unchanged.
  portLabelDistance?: number;
  // Optional explicit direction label for this side (e.g. "Inbound", "Outbound",
  // "To WAN"). When set, the hover tooltip labels this side's value with it
  // instead of the end it was measured at ("at CORE-A", #596).
  directionLabel?: string;
  // A second reading on this side's label (#470), e.g. traffic next to Rx
  // power: "-23.1 dBm, 4.2 Gb/s". The series name, as for `query`. Text
  // only: the color, sign rule and no-data look follow `query`. Unset (or
  // empty) means one reading, as before.
  secondaryQuery?: string;
}

export interface LinkTooltipMetric {
  label: string;
  queryA?: string;
  queryZ?: string;
  units?: string;
  // Value Display Mode for this metric only. Absent (the default) follows the
  // panel's settings.link.valueMappingMode. For metrics whose worst reading is
  // the other end of the range, such as span loss next to receive power.
  valueMappingMode?: ValueMappingMode;
  // Decimal places for this metric only (#557), 0 to 10. Absent follows the
  // panel's settings.link.linkDecimals.
  decimals?: number;
  // Text for coded readings (#557), e.g. 2 -> "voice" for an SLA class.
  // Absent or empty shows the number.
  valueMappings?: TooltipValueMapping[];
  // What the metric is about (#557): 'side' (absent, the default) shows a
  // reading per side, each named like the tooltip's other rows; 'link' is a
  // reading of the whole link (a path's latency, a BGP session's state),
  // shown as one row with no side, from queryA (else queryZ).
  scope?: 'side' | 'link';
}

// A link status state (#557). Up and down are the two states every link with
// a Status Query has always had; degraded is up but short of what it should
// be (a bundle on 3 of 4 members, a path out of SLA).
export type LinkStatusState = 'up' | 'degraded' | 'down';

// One Status Mapping of a link (#557): a status reading at or above `value`
// takes `state`, the highest matching mapping winning.
export interface LinkStatusMapping {
  value: number;
  state: LinkStatusState;
}

// A link's role (#557): a primary path, or the backup that takes over when
// it fails.
export type LinkRole = 'primary' | 'backup';

export interface Link {
  id: string;
  // What this link is called (#557), e.g. "VPN tunnel 1": the tooltip's
  // header, the start of its screen-reader name and its entry in the editor's
  // link list. Unset (or blank) names it by its ends, "A → Z", as before.
  name?: string;
  nodes: [Node, Node];
  sides: {
    A: LinkSide;
    Z: LinkSide;
  };
  units: string | undefined;
  arrows: ArrowOptions;
  stroke: number;
  showThroughputPercentage: boolean;
  // Shifts the whole link sideways, perpendicular to its A->Z axis, so parallel
  // links between the same node pair can be spread apart. Combines with
  // `waypoints` (#336): the entire polyline is translated along that one axis,
  // which preserves its shape and arc length exactly. Unset/0 = no shift.
  linkOffset?: number;
  // Percentage along the A->Z line where the two directional arrows meet.
  // Defaults to 50 (the midpoint) when unset. The renderer clamps the effective
  // value to 5-95 to keep the junction from overlapping either node box, so
  // values outside that range render at the nearest bound.
  arrowMeetPercent?: number;
  tooltipMetrics?: LinkTooltipMetric[];
  statusQuery?: string;
  // Value Display Mode for the status query only; absent follows the panel's.
  statusValueMappingMode?: ValueMappingMode;
  statusDownColor?: string;
  statusBlink?: boolean;
  // Status Mappings (#557): what each status reading means. Absent or empty
  // keeps the rule every map was saved with, a value under 1 is down. With
  // mappings, the highest one at or below the reading wins and a reading
  // below every one is down. A missing reading follows missingData, as before.
  statusMappings?: LinkStatusMapping[];
  // The outline of a degraded link (#557). Absent = #FF9830.
  statusDegradedColor?: string;
  // Primary/backup role (#557). Absent = no role, drawn as always. A backup
  // is drawn muted while idle and highlighted while it carries traffic.
  role?: LinkRole;
  // A backup carries traffic (#557) while either side's value, in the link's
  // own units, is greater than this. Absent = 0: any traffic at all. Set it
  // above the keepalives of a tunnel that is never quite idle.
  backupActiveAbove?: number;
  // Missing data shows as (#568), for this link's values and status. Absent
  // follows the panel's settings.missingData.
  missingData?: MissingDataMode;
  // Render only the A->Z direction (#179): one full-length line, one arrow at
  // the Z end, and only the A-side value label. For flows that physically go
  // one way (power feeds, unidirectional replication).
  singleDirection?: boolean;
  // Traffic-flow animation override (#273). 'inherit' (or unset) follows the
  // panel-level switch; 'enabled' animates this link even when the panel
  // switch is off; 'disabled' never animates it.
  animation?: 'inherit' | 'enabled' | 'disabled';
  // Polyline bend points (#332), in panel coordinates, ordered A -> Z. The
  // link is drawn through them as one logical polyline: arrows, value labels,
  // and animation follow the path by arc length. Unset/empty = straight line,
  // so saved maps are unchanged (no migration needed). Stored UNSHIFTED —
  // linkOffset is applied at render time (see chordNormalOffset), so changing
  // the offset never rewrites saved waypoint coordinates.
  waypoints?: Position[];
  // The color scale this link uses (#469): the id of one of the map's
  // scaleProfiles. Absent, or an id that matches no profile (deleted, or a
  // hand-edited map), means the default scale: the panel-wide scale, Color
  // Scale Mode, scale unit and Signed Values, exactly as before profiles.
  scaleProfile?: string;
  // Grafana unit of both sides' second reading (#470). Unset uses the unit
  // the link's own values read in: `units`, then a value-mode profile's
  // unit, then the panel's default unit, then bps.
  secondaryUnits?: string;
  // What both sides' second reading is called (#470), e.g. "Traffic": the
  // tooltip row and the screen-reader name use it. Unset (or blank) keeps the
  // generic "Second reading" wording.
  secondaryLabel?: string;
  // Decimal places of this link's tooltip Bandwidth row and the editor's
  // bandwidth hint (#557), 0 to 10, e.g. 2 for a 1.25 Gb/s tunnel. Absent
  // follows the panel's settings.link.linkDecimals.
  bandwidthDecimals?: number;
  // What this link's capacity is (#557) when it isn't bandwidth, e.g.
  // "Max-prefix limit": the tooltip's Bandwidth row is named with it and its
  // Throughput (%) row reads "Used (%)". Unset (or blank) keeps "Bandwidth"
  // and "Throughput (%)". Wording only: coloring is unchanged.
  capacityLabel?: string;
  // Rounded corner radius in px for waypoint bends (#336). Each bend is
  // replaced by a flattened quadratic curve of this radius (clamped to half
  // of each adjacent segment). Unset/0 = sharp corners, exactly as before —
  // no migration needed. Only meaningful while waypoints are set.
  cornerRadius?: number;
  // Link type (#268): what kind of connection this is, for the eye only (no
  // cabling rules). The type lends defaults for the line style, the
  // direction and the value labels, a marker and a legend row; the link's
  // own settings below, and its Single Direction, always win. Absent (or a
  // value that names no type) draws the link exactly as before types.
  type?: LinkType;
  // What a 'custom' type is called, e.g. "Dark fiber". Ignored for the
  // built-in types.
  typeLabel?: string;
  // The link's own line style (#268). Absent uses its type's, or solid.
  lineStyle?: LinkLineStyle;
  // The link's own value label visibility (#268). Absent uses its type's,
  // or shown.
  valueLabels?: boolean;
}

// The link types (#268), in the order the editor and the legend list them.
export const LINK_TYPES = [
  'network',
  'fiber',
  'copper',
  'power',
  'management',
  'storage',
  'logical',
  'custom',
] as const;
export type LinkType = (typeof LINK_TYPES)[number];
// How a link's line is drawn (#268). Status still wins: a down or Unknown
// link keeps its own dash.
export const LINK_LINE_STYLES = ['solid', 'dashed', 'dotted', 'dash-dot'] as const;
export type LinkLineStyle = (typeof LINK_LINE_STYLES)[number];

export interface DrawnNode extends Node {
  filledLinks: number;
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  labelWidth: number;
}

export interface Position {
  x: number;
  y: number;
}

export interface DrawnLinkSide extends LinkSide {
  currentValue: number;
  // True when this side's query resolved to a reading (#461). currentValue
  // stays 0 when it did not, so signed-value maps use this flag to tell
  // "no data" (n/a, plain link color) from a real reading of 0.
  hasValue?: boolean;
  currentText: string;
  currentBandwidthText: string;
  currentValueText: string;
  currentPercentageText: string;
  // The color scale this side's value was read and is colored with (#469).
  // Render only, never saved. Kept on the side rather than the link because a
  // segment leaving a VIA shows the incoming link's A side, and the color
  // must follow the scale that value was read with.
  scale?: ResolvedScale;
  // The second reading (#470), render only: its signed value (undefined when
  // the series has no sample) and its formatted text ('n/a' then). Set only
  // on a side with a secondaryQuery; currentText already ends with it.
  secondaryValue?: number;
  secondaryText?: string;
  // The second reading's name (the link's secondaryLabel), kept on the side
  // so a VIA chain that shows another segment's side keeps its name.
  secondaryName?: string;
  // Set when this side's query is bound but has no reading and the link's
  // Missing data shows as is not Down (#568): how the side is drawn. Absent
  // otherwise, so Down maps keep exactly the side they always had.
  missingAs?: 'unknown' | 'lowestThreshold';
}
export interface DrawnLink extends Link {
  sides: {
    A: DrawnLinkSide;
    Z: DrawnLinkSide;
  };
  index: number;
  source: DrawnNode;
  target: DrawnNode;
  lineStartA: Position;
  lineEndA: Position;
  arrowCenterA: Position;
  arrowPolygonA: any;
  lineStartZ: Position;
  lineEndZ: Position;
  arrowCenterZ: Position;
  arrowPolygonZ: any;
  isDown: boolean;
  // The status query is bound but has no reading, and the link's Missing data
  // shows as is Unknown (#568). Never true together with isDown.
  statusUnknown?: boolean;
  // The status reading maps to degraded (#557). Never true together with
  // isDown or statusUnknown. Set only on a link with Status Mappings.
  statusDegraded?: boolean;
  // The status reading the state was mapped from (#557), for the tooltip's
  // status row. Set only on a link with Status Mappings and a reading.
  statusReading?: number;
  // A link with the Backup role (#557): true while it carries traffic,
  // false while it is idle. Undefined on every other link, and on a backup
  // that is down or unknown, which is drawn as such.
  backupActive?: boolean;
  // Polyline geometry (#332). pathPoints is the full drawn path
  // [lineStartA, ...waypoints, lineStartZ]; the halves are the sub-paths each
  // direction renders (A: node -> its arrow end; Z: node -> its arrow end).
  // Absent on legacy DrawnLink fixtures — consumers fall back to the straight
  // lineStart/lineEnd pairs.
  pathPoints?: Position[];
  pathPointsA?: Position[];
  pathPointsZ?: Position[];
  // The linkOffset translation already baked into the geometry above (#336).
  // Zero when the link has no offset. Editing code needs it to convert between
  // STORED waypoint coordinates and the DRAWN path: handles render at
  // `waypoint + pathOffset`, and a click on the drawn line stores
  // `point - pathOffset`. Absent on legacy DrawnLink fixtures (treat as zero).
  pathOffset?: Position;
  // The link's type and the look it resolves to (#268): getLinkPresentation.
  // Absent on legacy DrawnLink fixtures, which draw as a link without a type.
  presentation?: LinkPresentation;
}

// What a link's type and own settings resolve to (#268). Render only, never
// saved.
export interface LinkPresentation {
  // A known type, or undefined for a link without one.
  type?: LinkType;
  // What the type is called: "Fiber", or a custom type's own name.
  name?: string;
  // The letter or two drawn in the link's marker and its legend row.
  marker?: string;
  lineStyle: LinkLineStyle;
  valueLabels: boolean;
  // The type's direction, when the link sets no Single Direction of its own.
  // Undefined leaves the link's own setting as it is.
  singleDirection?: boolean;
}

export interface HoveredLink {
  link: DrawnLink;
  side: 'A' | 'Z';
  mouseX: number;
  mouseY: number;
  // The nodes each side's reading comes from (#596): the link's own ends, or
  // across a VIA the first link's A node and the last link's Z node.
  ends: { A: DrawnNode; Z: DrawnNode };
}

export interface HoveredNode {
  node: DrawnNode;
  mouseX: number;
  mouseY: number;
}

export interface ArrowOptions {
  width: number;
  height: number;
  offset: number;
}

export interface WeathermapSettings {
  link: {
    spacing: {
      horizontal: number;
      vertical: number;
    };
    stroke: {
      color: string;
    };
    label: {
      background: string;
      border: string;
      font: string;
    };
    showAllWithPercentage: boolean;
    // Signed link values (#461), for optical levels in dBm, temperatures and
    // other readings that are not throughput. On: link values keep their sign
    // in live and timeline modes, thresholds are applied low to high, and a
    // side with no data shows n/a in the plain link color instead of taking
    // the color of 0. Absent/false = the throughput behavior (negatives clamp
    // to 0), so existing maps render unchanged without a migration.
    signedValues?: boolean;
    defaultUnits?: string;
    linkDecimals?: number;
    valueMappingMode?: ValueMappingMode;
    // When enabled, a timeline slider lets the viewer scrub through the selected
    // time range and see link values as they were at that moment.
    timeline?: {
      enabled: boolean;
    };
    dynamicStroke?: {
      enabled: boolean;
      minWidth: number;
      maxWidth: number;
    };
    flowAnimation?: {
      enabled: boolean;
      speed: number;
    };
    gradientColor?: boolean;
    // Hovering a link highlights its whole VIA chain and fades unrelated
    // links (#179). Off by default.
    hoverHighlight?: boolean;
    // Hide link value labels once zoomed out this many wheel steps or more
    // (zoomScale >= threshold). 0/unset = always show (#179).
    labelHideZoom?: number;
    // Opt-in greedy de-overlap pass that nudges colliding value labels along
    // their link (#179). Off by default so existing maps render unchanged.
    labelCollision?: boolean;
    // Port labels outside parallel links (#557): a link with a Link Offset
    // draws its port labels on the side the offset moved it to, so the labels
    // of a parallel pair never land on the other link. Absent/false = every
    // port label on its usual side, as on every map saved before the option
    // (some moved a label across with a negative Port Label Distance, which
    // this would undo). New maps start with it on.
    portLabelsOutside?: boolean;
  };
  // Animation foundation (#264) + traffic-flow particles (#273). Optional:
  // an absent block means everything is off, so pre-existing maps are
  // untouched and no migration is required.
  animation?: {
    // Master switch for all animation. Default false.
    enabled: boolean;
    // No longer read: the viewer's OS prefers-reduced-motion setting always
    // applies, and the editor no longer shows the switch. Kept so maps saved
    // with it load and save unchanged.
    respectReducedMotion?: boolean;
    // Hard cap on concurrently animated links. Default 100.
    maxAnimatedLinks?: number;
    // Pause all animation while the panel is being edited. Default true.
    pauseInEditMode?: boolean;
    // Show the built-in legend explaining the animation glyphs (moving dot =
    // live traffic, ✕ = down). Rendered only on a panel with animation on, so
    // a panel without animation never shows it; while animation is paused it
    // keeps only the ✕ row. Default true.
    showLegend?: boolean;
  };
  fontSizing: {
    node: number;
    link: number;
    // Minimum Label Size (#545): node and link labels are never drawn smaller
    // than this many screen pixels, however small the map is drawn. Absent
    // (every map saved before 1.8.3), 0 or not a number = off, so saved maps
    // render as they always have; new maps save 9 (labelFloor.ts).
    minOnScreen?: number;
  };
  colorScaleMode?: 'percent' | 'value';
  panel: PanelOptions;
  tooltip: TooltipOptions;
  scale: TrafficPanelSettings;
  // Show/hide categories of map content without deleting any of it (#269).
  // Absent = every layer visible, so existing maps are unchanged.
  layers?: LayerVisibility;
  // Missing data shows as (#568) for every link and node that doesn't set its
  // own. Absent = 'down', the behaviour of maps saved before the option.
  missingData?: MissingDataMode;
  // Optional built-in legend explaining status colors (#179), positioned in
  // panel percent coordinates like the utilization scale.
  statusLegend?: {
    enabled: boolean;
    position: Position;
    items: Array<{ color: string; label: string; id?: string }>;
    // List the link types the map uses under the status rows (#268).
    // Absent = off.
    linkTypes?: boolean;
  };
}

export interface Threshold {
  percent: number;
  color: string;
}

export interface TrafficPanelSettings {
  position: Position;
  size: AreaSize;
  title: string;
  fontSizing: {
    title: number;
    threshold: number;
  };
  // Optional explicit font color (#278). Unset keeps the automatic contrast
  // against the panel background color — which cannot account for background
  // images or light map content underneath the scale.
  fontColor?: string;
  // Optional background box behind the scale (#278). Unset = transparent,
  // exactly as before.
  backgroundColor?: string;
  // Optional Grafana unit id (e.g. 'bps', 'binbps', 'Bps') used to format the
  // Absolute Value scale legend labels through getValueFormat, so a threshold
  // of 500000000 renders as "500 Mb/s" instead of a raw number (#327). Unset =
  // raw numbers, exactly as before. Ignored in Percentage mode.
  scaleUnit?: string;
  // Show Scale Legend (#800). false = the color legend is not drawn at all:
  // not the default scale's block, a scale profile's, or the compact bar. The
  // links keep their colors. Absent = shown, as on every map saved before it.
  showLegend?: boolean;
}

// A named color scale for links that are not traffic, or that need their own
// thresholds (#469): optical receive power in dBm next to traffic, LR and ZR
// optics, PON classes. A link picks one with Link.scaleProfile. The default
// scale (panel-wide `scale`, `settings.colorScaleMode`,
// `settings.scale.scaleUnit`, `settings.link.signedValues`) is not stored
// here; scaleProfiles holds only the extra ones.
export interface ScaleProfile {
  // Generated, never shown. Links refer to the profile by it.
  id: string;
  // Shown in the editor and the link's Color scale dropdown.
  name: string;
  // Absent = 'percent', the same default as settings.colorScaleMode.
  mode?: 'percent' | 'value';
  // Same shape as Weathermap.scale: `percent` holds the value in value mode.
  // Always applied low to high, whatever order they are saved in.
  thresholds: Threshold[];
  // Grafana unit id for the legend labels in value mode, like scaleUnit.
  unit?: string;
  // Like settings.link.signedValues, for the links on this profile.
  signedValues?: boolean;
  // title absent = the profile name; show absent = shown while a link uses it,
  // and the map's color legend is on (settings.scale.showLegend).
  legend?: { title?: string; show?: boolean };
}

// A color scale as the panel applies it (#469): the default one or a
// profile, read once per options change. Render only, never saved.
export interface ResolvedScale {
  // The profile id; undefined for the default scale.
  key: string | undefined;
  thresholds: Threshold[];
  mode: 'percent' | 'value';
  unit?: string;
  signed: boolean;
  title: string;
  showLegend: boolean;
}

export interface Weathermap {
  version: number;
  id: string;
  nodes: Node[];
  links: Link[];
  scale: Threshold[];
  // Extra color scales (#469). Absent or empty = every link uses the default
  // scale, as on every map saved before profiles.
  scaleProfiles?: ScaleProfile[];
  settings: WeathermapSettings;
  // Zones (#530), drawn in list order: a later zone draws on top.
  zones?: Zone[];
}

export interface SimpleOptions {
  weathermap: Weathermap;
}

export interface DataFrameWithId extends DataFrame {
  id: string;
}

/**
 * A labelled box around a group of nodes (#530): a site, a building, a network
 * segment. Drawn by the panel under the links and nodes. Every field but `id`
 * and `label` is optional, and a map without `zones` has none, so maps saved
 * before zones existed render exactly as before (no migration).
 */
export interface Zone {
  id: string;
  label: string;
  // A fit zone: a box around these nodes (plus padding) that follows them
  // when they move. Unknown ids are ignored.
  nodes?: string[];
  // A fixed zone, in map coordinates, for an outline with no nodes (a campus
  // boundary, a room). Used only when `nodes` is empty.
  area?: { x: number; y: number; width: number; height: number };
  // Space between the member nodes and a fit zone's outline. Default 24. On
  // the label's side it is at least the label's line, so the label never
  // covers a node.
  padding?: number;
  style?: {
    line?: 'dashed' | 'dotted' | 'solid'; // default dashed
    // Outline and label color. Default: a grey that reads on the map
    // background, light on dark maps and dark on light ones.
    color?: string;
    fill?: string; // optional tint, default none
    labelPosition?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'; // default top-left
  };
  // Status roll-up, off by default: the outline takes statusDownColor and the
  // label gets a ✕ when a member node is down, or a link with both ends in
  // the zone is down.
  showStatus?: boolean;
  statusDownColor?: string; // default #d32f2f, as for links
  // Clicking the zone opens this, like a node's dashboard link.
  dashboardLink?: string;
  openInSameTab?: boolean;
}
