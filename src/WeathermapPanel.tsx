import React, { useEffect, useId, useLayoutEffect, useState, useRef, useMemo } from 'react';
import {
  dateTimeFormat,
  FieldType,
  getTimeZone,
  GrafanaTheme2,
  LoadingState,
  locationUtil,
  PanelProps,
} from '@grafana/data';
import {
  Anchor,
  DrawnLink,
  DrawnLinkSide,
  DrawnNode,
  Link,
  LinkSide,
  LinkTooltipMetric,
  Node,
  SimpleOptions,
  Position,
  Weathermap,
  WeathermapSettings,
  HoveredLink,
  HoveredNode,
  NodeTooltipMetric,
  ResolvedScale,
  ValueMappingMode,
} from 'types';
import { isValueMappingMode } from 'valueDisplayModes';
import { tooltipLeft, tooltipNudge, tooltipTransform } from './tooltipPlacement';
import { css, cx, keyframes } from '@emotion/css';
import { Button, ThemeContext, useStyles2, useTheme2 } from '@grafana/ui';
import { getTemplateSrv, locationService } from '@grafana/runtime';
import {
  MAP_FONT_FAMILY,
  measureText,
  finitePosition,
  contrastTextOn,
  getSolidFromAlphaColor,
  nearestMultiple,
  calculateRectangleAutoWidth,
  calculateRectangleAutoHeight,
  needsMigration,
  normalizeWeathermap,
  resolveTooltipTextColor,
  isNewerSchema,
  CURRENT_VERSION,
  getTimeField,
  inTimeOrder,
  getValueSeries,
  formatValueText,
  isDrawableLink,
  handleVersionedStateUpdates,
  resolveLinkChain,
  spreadLabels,
  LabelPlacement,
  hasUsableLink,
  sanitizeUrl,
  sanitizeImageSource,
  safeCssColor,
  safeCssNumber,
  timeRangeEndsNow,
  isLayerVisible,
  templatedStrings,
  aggregateFieldValues,
  sampleAtTime,
  seriesTimes,
  timeAxisMemo,
  valueAtTime,
  addViaToLink,
  removeVia,
  chainEndLinks,
  clampUtilization,
  utilizationToSpeed,
  utilizationToDotCount,
  rebindLegacyQueryNames,
  pathBends,
  pathTotalLength,
  pointAtPathLength,
  pointAtPathPercent,
  directionAtPathLength,
  subPath,
  polygonAreaInBox,
  pathToSvg,
  pathToPoints,
  sanitizeWaypoints,
  roundPathCorners,
  nearestSegmentIndex,
  capacityName,
  chordNormalOffset,
  decimalsOrPanel,
  isWholeLinkMetric,
  linkDisplayName,
  mappedMetricText,
  translatePoint,
  translatePath,
  pathGradientStops,
  resolveScales,
  scaleForLink,
  sortThresholds,
  linkUnits,
  opaqueOver,
  fitLegendStack,
  secondReadingLabel,
  secondReadingOpacity,
  secondReadingUnits,
  splitSecondReading,
  SECOND_READING_SEPARATOR,
  getUnitFormatter,
  nodeAnchorStrokes,
  nodeDrawnBoxes,
  clearOfBoxes,
  labelHitsBoxes,
  labelReach,
  LabelHalf,
  Box,
  toReading,
  mappedStatusText,
  nodeStatus,
  realSampleTimes,
  SampleTimes,
} from 'utils';
import {
  DOWN_DASH,
  failedRefIds,
  isFailedFrame,
  noDataText,
  drawnMissingData,
  returnedNothing,
  resolveMissingData,
  StatusOptions,
  UNKNOWN_DASH,
  UNKNOWN_TEXT,
  unknownColor,
  unrecognizedText,
  mapBackgroundColor,
} from './missingData';
import {
  activeBackupHaloColor,
  backupCarriesTraffic,
  DEGRADED_COLOR,
  DEGRADED_GLYPH,
  degradedOutlineColor,
  readableOn,
  IDLE_BACKUP_OPACITY,
  isLinkRole,
  linkRoleText,
  linkStatusLabel,
  linkStatusMappings,
  linkStatusState,
} from './linkStatus';
import { withBundledPluginPaths } from './legacyPluginPaths';
import MapNode from './components/MapNode';
import { EditPanelButton } from './components/EditPanelButton';
import { TimelineSlider } from './components/TimelineSlider';
import { EDIT_ONLY, VIEW_ONLY, registerExportSvg, unregisterExportSvg } from './exportSvgRegistry';
import { listenerRemover, useBound, useCallsLatest, useCallsLatestMethods } from './latestCall';
import ColorScale, {
  keyboardScroll,
  LEGEND_STACK_LABEL,
  legendBlockOf,
  legendBlockShows,
  legendStackFocus,
} from 'components/ColorScale';
import {
  Box as LegendBox,
  Collapsed,
  coversTurn,
  overlaysAround,
  screenScaleOf,
  Shift,
  shiftTransform,
  useLegendSpots,
} from 'legendPlacement';
import { MapContent, turnsOf } from 'legendContent';
import { legendCardTheme } from 'legendCard';
import { mapOnScreen, mapShiftOf } from 'mapOnScreen';
import CompactColorScale from 'components/CompactColorScale';
import { mapBoxToPanel, showsCompactLegend } from 'compactLegend';
import { flooredFont, labelFloor, mapScale, minLabelSize } from 'labelFloor';
import { isUntouchedStarterMap, STARTER_HINT } from './forms/newItemDefaults';
import {
  Around,
  boxIndex,
  BoxIndex,
  boxShape,
  growLabels,
  GrowItem,
  nearestClearAlong,
  NO_ROOM,
  Shape,
  shapeBounds,
  shapeBoxes,
  shapesOverlap,
} from 'labelGrowth';
import {
  arrowObstacle,
  clearLabels,
  clearLabelsAgain,
  GAP as CLEAR_GAP,
  TOUCH as CLEAR_TOUCH,
  inTheWayOf,
  Label as ClearLabel,
  clearMemo,
  ClearMemo,
  memoFrom,
  nearAnyOf,
  workBudget,
  labelTrouble,
  lineObstacles,
  Obstacle,
  overlapDepth,
  PlacedLabel,
  shapeDepth,
  Trouble,
  uncoveredStretches,
  worseOff,
} from 'labelClearance';
import { LinkTooltipGraph } from './components/LinkTooltipGraph';
import { useTouchZoomPan } from './components/useTouchZoomPan';
import { getLinkGraphSeries } from './components/linkGraphSeries';
import { measuredAtName } from './sideNames';
import { A11yHandlers, isA11yLinkStart, LinkFocusRing, linkChainFrom, MapA11yLayer } from './components/MapA11yLayer';
import { mapLabel } from './a11y';
import { MapZoneLabels, MapZones, MapZonesA11y } from './components/MapZones';
import { DrawnZone, layoutZones, overlayMapBoxes, registerDrawnZones, unregisterDrawnZones } from './zones';
import { getLinkPresentation, lineStyleDash, linkTypeLegendRows } from './linkTypes';

// Link animations used to be emitted as raw <style> tags holding global
// `@keyframes link-flow-forward` / `link-blink` rules. A global animation name
// is shared by every stylesheet on the page, so a second plugin defining an
// animation of the same name on the same dashboard would silently redefine
// ours (or we would redefine theirs), depending on which mounted last.
//
// Emotion's keyframes() hashes the rule body into a unique name
// (`animation-<hash>`) and inserts the @keyframes into its own stylesheet as
// soon as this module loads, so the name below can be used directly in the
// inline `animation` shorthand and cannot collide with anything.
const linkFlowForwardAnimation = keyframes`
  from { stroke-dashoffset: 15; }
  to { stroke-dashoffset: 0; }
`;

const linkBlinkAnimation = keyframes`
  0%, 100% { opacity: 1; }
  50% { opacity: 0.15; }
`;

// The animation legend's inline style: lifted above the timeline bar (#677),
// and shifted off the corner timestamp (#711) or another overlay (#544) if it
// covers one. None when neither applies, so it renders exactly as before.
function animationLegendStyle(timelineHeight: number, shift?: Shift): React.CSSProperties | undefined {
  const style: React.CSSProperties = {};
  if (timelineHeight > 0) {
    style.bottom = `calc(1% + ${timelineHeight}px)`;
  }
  if (shift) {
    style.transform = shiftTransform(shift);
  }
  return Object.keys(style).length > 0 ? style : undefined;
}

// A legend's inline style, hidden behind the Legend button (#722) when
// `hidden`; as it was otherwise.
function withHidden<T extends object>(style: T | undefined, hidden: boolean): T | React.CSSProperties | undefined {
  return hidden ? { ...style, visibility: 'hidden' } : style;
}

// Whether a link takes part in traffic animation (#264/#273): the panel
// switch, or the link's own override.
function animationEligible(wm: Weathermap, link: Pick<Link, 'animation'>): boolean {
  const override = link.animation ?? 'inherit';
  return (wm.settings.animation?.enabled ?? false) ? override !== 'disabled' : override === 'enabled';
}

// Whether a bound series has a real reading for the moment shown (#568):
// not from a failed query, and with a real sample. `strict` is the signed
// link values' reading, where a scrubbed time before the first sample is none.
// `evenIfFailed` counts a failed query's samples: Missing Data Shows As Down
// reads them as it always has.
type HasReading = (name: string, strict: boolean, evenIfFailed?: boolean) => boolean;

// Resolves one series with a per-metric Value Display Mode override.
type ValueWithMode = (
  name: string,
  override: ValueMappingMode | undefined,
  preserveNegative: boolean
) => number | undefined;

// Resolve template variables in an optional saved string (#565). Saved
// options are hand-editable, so anything that isn't a non-empty string is
// returned as it is.
const interpolateField = <T,>(value: T, interpolate: (s: string) => string): T =>
  typeof value === 'string' && value !== '' ? (interpolate(value) as unknown as T) : value;

// A copy of a tooltip metric list with its label, queries and units resolved
// (#565). The tooltips read these drawn copies, never the saved options.
function interpolateMetrics<
  T extends { label?: string; query?: string; queryA?: string; queryZ?: string; units?: string },
>(metrics: T[] | undefined, interpolate: (s: string) => string): T[] | undefined {
  if (!Array.isArray(metrics)) {
    return metrics;
  }
  const keys = ['label', 'query', 'queryA', 'queryZ', 'units'] as const;
  return metrics.map((m) => {
    if (!m || typeof m !== 'object') {
      return m;
    }
    const copy = { ...m };
    keys.forEach((k) => {
      if (k in copy) {
        copy[k] = interpolateField(copy[k], interpolate);
      }
    });
    // The text of its value mappings (#557).
    const mappings: unknown = (copy as { valueMappings?: unknown }).valueMappings;
    if (Array.isArray(mappings)) {
      (copy as { valueMappings?: unknown }).valueMappings = mappings.map((v) =>
        v && typeof v === 'object' ? { ...v, text: interpolateField(v.text, interpolate) } : v
      );
    }
    return copy;
  });
}

// Calculate node position, width, etc.
function generateDrawnNode(d: Node, i: number, wm: Weathermap, interpolate: (s: string) => string): DrawnNode {
  let toReturn: DrawnNode = { ...d } as DrawnNode;
  toReturn.index = i;
  // Saved positions are hostile input (#339): a missing or null position used
  // to throw here and take down the whole panel, and a non-finite one seeded
  // NaN into every coordinate derived from it. Normalize both the drawn x/y
  // and the DrawnNode's own position so downstream editing math agrees.
  const [posX, posY] = finitePosition(toReturn.position);
  toReturn.position = [posX, posY];
  toReturn.x = posX;
  toReturn.y = posY;

  // Resolve Grafana template variables ($var) at draw time
  if (toReturn.label !== undefined) {
    toReturn.label = interpolate(toReturn.label);
  }
  if (toReturn.statusQuery) {
    toReturn.statusQuery = interpolate(toReturn.statusQuery);
  }
  if (toReturn.dashboardLink) {
    toReturn.dashboardLink = interpolate(toReturn.dashboardLink);
  }
  // Tooltip metrics too (#565): label, query and units.
  if (Array.isArray(toReturn.tooltipMetrics)) {
    toReturn.tooltipMetrics = interpolateMetrics(toReturn.tooltipMetrics, interpolate);
  }

  toReturn.labelWidth = measureText(
    toReturn.label ? toReturn.label : '',
    toReturn.fontSize ?? wm.settings.fontSizing.node
  ).width;
  toReturn.anchors = {
    0: { numLinks: toReturn.anchors[0].numLinks, numFilledLinks: 0 },
    1: { numLinks: toReturn.anchors[1].numLinks, numFilledLinks: 0 },
    2: { numLinks: toReturn.anchors[2].numLinks, numFilledLinks: 0 },
    3: { numLinks: toReturn.anchors[3].numLinks, numFilledLinks: 0 },
    4: { numLinks: toReturn.anchors[4].numLinks, numFilledLinks: 0 },
  };
  return toReturn;
}

// Minimum Label Size (#545): a value label drawn at font `fs`, placed clear
// of `boxes` (its node, and the port label at that end), `pad` apart.
interface GrownValueLabel {
  fs: number;
  boxes: Box[];
  pad: number;
}

// What Minimum Label Size (#545) draws larger: by node index, a node's font;
// by `${link index}:${side}`, a value label's font and centre, and a port
// label's font, point and baseline. Labels not listed are drawn as laid out.
interface LabelGrowth {
  nodes: Map<number, number>;
  values: Map<string, { fs: number; at: Position }>;
  ports: Map<string, { fs: number; pos: Position; textY: number }>;
}

// How far along `path` (0 to 1) the point on it nearest `p` is.
function pathFractionOf(path: Position[], p: Position): number {
  let best = { dist: Infinity, at: 0 };
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const t =
      len > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len ** 2)) : 0;
    const dist = Math.hypot(a.x + t * (b.x - a.x) - p.x, a.y + t * (b.y - a.y) - p.y);
    if (dist < best.dist) {
      best = { dist, at: walked + t * len };
    }
    walked += len;
  }
  return walked > 0 ? best.at / walked : 0;
}

// Minimum Label Size (#545): a port label a value label grows into moves
// from its line by up to this many times its font size, the most #480 moves
// one with the option off.
const PORT_LIFT_EMS = 4;

// Minimum Label Size (#722): a link's value labels grown leave at least this
// many screen pixels of its line showing in one piece, or an arrowhead's
// length where that is more (see showsItsLine).
const LINE_SHOWS_PX = 6;
// The one lookup a port label makes as it settles at a size (lookupWithin,
// #722) is this share of the gap wider than where it can go, so that a box
// worked out to the same edge another way falls within it.
const LOOK_SLACK = 1e-6;

// The last growth worked out (labelGrowth in the panel), by the drawn-nodes
// array it was worked out for: a panel's nodes are a new array whenever they
// change, and an old one is dropped with its entry.
const labelGrowthCache = new WeakMap<DrawnNode[], { key: unknown[]; growth: LabelGrowth }>();

// How many times the link labels are cleared again round labels that must
// stay, before nothing is moved at all (labelLayout, #722), and how near a
// label left worse off, in map units, the labels that moved are looked for:
// further out each time none is found.
const LABEL_PASSES = 8;
const LABEL_REACH = [2, 40, 160, Infinity];

// What clearing the value labels, and the port labels, found for each label
// the first time round (labelClearance.ts), kept for the next layout.
interface LayoutMemos {
  pills: ClearMemo;
  ports: ClearMemo;
}
// What every pass of one layout found: the first, and each one after it in
// turn. The layouts the rule for links side by side is weighed against look
// in these (inLineOrder in the panel, #722).
interface LayoutFound {
  first?: LayoutMemos;
  rounds: LayoutMemos[];
}
// And how often the rule may be left out for more links, and the labels laid out again, before it is left out for all.
const ORDER_ROUNDS = 2;
// How far round a label the rule placed again the labels are weighed.
const ORDER_REACH = LABEL_REACH[1];
// The short cuts the port label placement and the rule's weighing take
// (#722): each move of a port label checked only against the boxes it
// sweeps, a held label not looked at again, only the labels that can
// differ weighed, each label's problem worked out once a layout. Each gives
// what the long way gives; with `on` false (for a test) all go the long way.
export const orderFastPaths = { on: true };
// The label layout last worked out (labelLayout in the panel, #722), with
// what it was worked out from, by panel: a panel's nodes and links are new
// arrays on every data refresh, and the layout outlives them when nothing it
// is worked out from has changed.
const labelLayoutCache = new WeakMap<
  object,
  {
    key: unknown[];
    pass: unknown;
    worked: {
      signature: number[];
      links: number[][];
      pass: unknown;
      memos: LayoutMemos;
      rounds: LayoutMemos[];
      wider?: ClearMemo;
    };
  }
>();

// What the legends keep clear of (legendContent in the panel, #557), kept the
// same way: the last worked out, by the drawn-nodes array it was worked out
// for.
const legendContentCache = new WeakMap<DrawnNode[], { key: unknown[]; content: MapContent }>();

// A node drawn in another font size (#545): its label, and so its box, grow.
function grownNode(n: DrawnNode, size: number): DrawnNode {
  return { ...n, fontSize: size, labelWidth: measureText(n.label ?? '', size).width };
}

// Every node of the map, drawn.
function generateDrawnNodes(wm: Weathermap | undefined, interpolate: (s: string) => string): DrawnNode[] {
  return wm ? wm.nodes.map((d, i) => generateDrawnNode(d, i, wm, interpolate)) : [];
}

// Where a drag has put nodes, by node index, and the options it was made on
// (movedNodes in the panel).
interface MovedNodes {
  on: object;
  at: Map<number, Position>;
}

// One template string through the panel's replaceVariables, or the global
// template service on hosts without one: the same lookup as the panel's
// `interpolate`, usable outside the component (#566).
function resolveTemplate(replaceVariables: ((s: string) => string) | undefined, s: string): string {
  return replaceVariables ? replaceVariables(s) : (getTemplateSrv()?.replace(s) ?? s);
}

// Format link values as the proper prefix of bits
const getlinkValueFormatter = (fmt_id: string) => getUnitFormatter(fmt_id);
// A value label's text: one text run as before, or, when the side shows a
// second reading (#470), the first reading followed by a dimmed run holding
// the separator and the second reading. A DOWN label has no second run. The
// dimmed run is the label's own font color at `opacity` (see
// secondReadingOpacity): opacity rather than a lighter weight or a theme
// color, so the glyphs keep the width the pill is measured with, and it
// works on any label colors a map sets.
const valueLabelContent = (side: DrawnLinkSide, opacity: number): React.ReactNode => {
  const { first, second } = splitSecondReading(side);
  if (second === undefined) {
    return first;
  }
  return (
    <>
      {first}
      <tspan data-testid="link-second-reading" fillOpacity={opacity}>
        {`${SECOND_READING_SEPARATOR}${second}`}
      </tspan>
    </>
  );
};

// When the in-panel notice moves beside the color scale's title (#668), it
// keeps the first clear of the title's text and the second clear of the
// panel's far edge, and is never narrowed below the third.
const NOTICE_TITLE_GAP = 8;

// The notice's width rule. The starter hint (#722) runs on one line where the
// panel has room, up to 560 px, and wraps on a narrow panel. Other notices
// keep theirs, so a saved dashboard's notice is drawn as before.
const noticeWidth = (level: 'error' | 'info' | 'hint') =>
  level === 'hint' ? 'width: max-content; max-width: min(560px, 90%);' : 'max-width: 90%;';
const NOTICE_EDGE_GAP = 8;
const NOTICE_MIN_WIDTH = 160;
// A notice line where the browser doesn't give one in px: 12 px text at 1.5.
const NOTICE_LINE = 18;

// First path segments of Grafana's own pages. Only these get Grafana's
// sub-path: a root-relative link to another app on the same host (say
// /netbox/dcim/devices/1 next to Grafana at /grafana) must keep opening there,
// as it always has.
// Room kept between the stack of legend blocks and the panel's edges, and
// above the bottom overlays (#469).
const LEGEND_GAP = 8;
// The button that shows the legends hidden on a small panel (#722).
const LEGEND_BUTTON_TEXT = 'Legend';

const GRAFANA_ROUTES = new Set([
  'a',
  'admin',
  'alerting',
  'connections',
  'd',
  'd-solo',
  'dashboard',
  'dashboards',
  'datasources',
  'explore',
  'goto',
  'library-panels',
  'org',
  'playlists',
  'plugins',
  'profile',
  'public-dashboards',
  'search',
]);

/**
 * Resolve a saved drill-down link to a Grafana page against Grafana's
 * configured sub-path (e.g. /d/site under /grafana becomes /grafana/d/site),
 * whether saved root-relative or bare. A link that already carries the
 * sub-path, absolute URLs, query- or fragment-only links and paths to anything
 * other than a Grafana page are returned unchanged.
 */
export const withGrafanaSubPath = (link: string): string => {
  if (/^[a-z][a-z0-9+.-]*:/i.test(link) || /^[?#]/.test(link) || link.startsWith('//')) {
    return link;
  }
  const path = link.startsWith('/') ? link : `/${link}`;
  const firstSegment = path.slice(1).split(/[/?#]/, 1)[0];
  return GRAFANA_ROUTES.has(firstSegment) ? locationUtil.assureBaseUrl(path) : link;
};

// Broken saved VIA chains can be visited during both rendering and hover.
// Keep one diagnostic per node and direction for this page, including panel
// remounts: a node missing both its input and output reports each once.
const warnedConnectionNodes = new Set<string>();
const warnMissingConnection = (node: DrawnNode, direction: 'input' | 'output') => {
  const key = `${node.id}:${direction}`;
  if (!warnedConnectionNodes.has(key)) {
    warnedConnectionNodes.add(key);
    console.warn(`Connection node "${node.label}" missing ${direction} connection.`);
  }
};

// The links feeding a segment that leaves a VIA (connection) node (#201):
// walk back through consecutive VIAs to the chain's first link. Null when the
// segment doesn't start at a VIA. Exactly one link when the chain is whole:
// the one whose A side the segment shows. Any other count is a broken or
// merging chain, where the segment keeps its own data.
const viaInputs = (d: DrawnLink, links: DrawnLink[], isVia: (n: DrawnNode) => boolean): DrawnLink[] | null => {
  if (!isVia(d.source)) {
    return null;
  }
  let prev = links.filter((l) => l.target.id === d.source.id);
  // A chain has fewer hops than there are links; a loop of VIAs is cut off.
  for (let hop = 0; prev.length === 1 && isVia(prev[0].source) && hop < links.length; hop++) {
    const from = prev[0].source.id;
    prev = links.filter((l) => l.target.id === from);
  }
  return prev;
};

// A backup link (#557): active while it carries traffic, idle otherwise. One
// that is down or unknown is drawn as such, with neither. It is judged by the
// readings drawn on it (#722): a segment leaving a VIA shows its chain's A
// side, not its own empty one. A link through VIAs is one link, so all its
// segments agree: active when any of them carries traffic, neither when any
// is down or unknown. Sets backupActive on the freshly drawn links.
const setBackupRoles = (links: DrawnLink[], isVia: (n: DrawnNode) => boolean) => {
  // Each chain's backup segments, keyed by its first link.
  const chains = new Map<DrawnLink, Array<{ d: DrawnLink; a: DrawnLinkSide }>>();
  for (const d of links) {
    if (d.role !== 'backup') {
      continue;
    }
    const inputs = viaInputs(d, links, isVia);
    const first = inputs?.length === 1 ? inputs[0] : d;
    chains.set(first, [...(chains.get(first) ?? []), { d, a: first.sides.A }]);
  }
  chains.forEach((segments) => {
    if (segments.some(({ d }) => d.isDown || d.statusUnknown)) {
      return;
    }
    const active = segments.some(({ d, a }) =>
      // The resolved direction: a type such as Power makes a link one-way
      // without setting singleDirection on the saved link (#268).
      backupCarriesTraffic(d.singleDirection ? [a] : [a, d.sides.Z], d.backupActiveAbove)
    );
    segments.forEach(({ d }) => (d.backupActive = active));
  });
  return links;
};

// The Timeline Slider's steps from the start of the time range to its end
// (see scrubToStep and where the slider is drawn).
const TIMELINE_STEPS = 500;
// Below this panel width the Timeline Slider bar's time label has a line of
// its own, above the track (#722). On one line the label (at least 128 px),
// the Live button, the gaps and the bar's padding take about 220 px: on a
// phone the track was left a third of the bar. From 560 px up the track has
// at least 60% of it on one line.
const TIMELINE_ONE_LINE_FROM = 560;

// The keyboard handlers the memoized layer is given (see a11yHandlers).
const A11Y_HANDLERS = ['focus', 'blur', 'escape', 'activate'] as const;

// Marks a background image probe as no longer wanted. Bound to the probe's
// state for the effect's cleanup.
function cancelProbe(probing: { cancelled: boolean }) {
  probing.cancelled = true;
}

// The panel's wrapper as last drawn, and the elements it was in when React
// last ran the panel's layout cleanup (see drawnWrapper): the wrapper itself,
// its parent, and so on up to the top of the tree. These are DOM nodes;
// `Node` in this file is a node of the map.
interface DrawnWrapper {
  el: Element | null;
  tree: globalThis.Node[];
}

// Notes the elements the wrapper is in, up to the top of the tree: the
// document, or the element nothing is above when the panel is drawn off the
// page. A layout cleanup: React runs those before it takes anything out of
// the page, so on an unmount this is the tree the wrapper was in until then.
function noteTopOfTree(drawn: { current: DrawnWrapper }) {
  const tree: globalThis.Node[] = [];
  for (let at: globalThis.Node | null = drawn.current.el; at; at = at.parentNode) {
    tree.push(at);
  }
  drawn.current.tree = tree;
}

// Empties the panel's wrapper when the panel was unmounted and its page was
// removed with it (see drawnWrapper). Only then: React also runs cleanups on
// a panel that stays mounted (StrictMode runs every effect twice on mount,
// and a tree React hides has its effects cleaned up), and its elements must
// stay, or the panel is blank and the next element React puts in front of
// one it still counts on throws. "Off the page" is not enough to tell the
// two apart: a mounted panel is off the page too, while the container it was
// rendered into, or the target of a portal, is not attached yet. What tells
// them apart is whether anything was taken out. An unmount removes the
// topmost element it unmounts from its parent, so the wrapper is no longer
// in the tree it was in, and the top of its tree now is that element, one of
// those it was in. Cleanups run on a mounted panel remove nothing. Other
// code that moves the panel's page into an element of its own between
// React's two rounds of cleanups leaves the wrapper under an element it was
// not in, and that is not an unmount either (#722). And nothing that is on
// the page is emptied, whatever tree it was in.
function emptyOnceRemoved(drawn: { current: DrawnWrapper }) {
  const { el, tree } = drawn.current;
  drawn.current.tree = [];
  const top = el?.getRootNode();
  if (el && top && !el.isConnected && top !== tree[tree.length - 1] && tree.includes(top)) {
    el.replaceChildren();
  }
}

// Clears the timer a ref holds. Bound to the ref for an unmount cleanup.
function clearTimer(timer: { current: ReturnType<typeof setTimeout> | undefined }) {
  clearTimeout(timer.current);
}

// Each edge of the legend stack fades while blocks are hidden past it: the
// bottom until the stack is scrolled to its end, the top once it is scrolled
// at all. Declared here and bound to the stack's ref in the panel, so the
// handler holds no render (#722).
function markScrollFade(stackRef: React.RefObject<HTMLDivElement | null>) {
  const el = stackRef.current;
  if (!el) {
    return;
  }
  const mark = (name: string, on: boolean) => (on ? el.setAttribute(name, 'true') : el.removeAttribute(name));
  mark('data-more-above', el.scrollTop > 1);
  mark('data-more-below', el.scrollHeight - el.clientHeight - el.scrollTop > 1);
  keyboardScroll(el);
}

/**
 * Weathermap panel component.
 */

export const WeathermapPanel: React.FC<PanelProps<SimpleOptions>> = (props: PanelProps<SimpleOptions>) => {
  const { options, data, width: width2, height: height2, onOptionsChange, timeRange } = props;
  // The dashboard's time zone, as other panels use it. getTimeZone() alone
  // gives the user's profile zone and ignores a dashboard set to, say, UTC.
  const timeZone = getTimeZone({ timeZone: props.timeZone });
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  // Template variables resolve through the panel's own replaceVariables: it
  // carries the panel's scoped variables, so each copy of a repeated panel
  // gets its own value. The global template service only knows the
  // dashboard-wide value. It stays as the fallback for hosts without one.
  const { replaceVariables } = props;
  const interpolate = (s: string): string =>
    replaceVariables ? replaceVariables(s) : (getTemplateSrv()?.replace(s) ?? s);
  // The legend title can carry a variable (#565). The saved settings object
  // is passed on unchanged when the title resolves to itself.
  const legendSettings = (settings: WeathermapSettings): WeathermapSettings => {
    const title = settings.scale?.title;
    const resolved = interpolateField(title, interpolate);
    return resolved === title ? settings : { ...settings, scale: { ...settings.scale, title: resolved } };
  };
  // A scale profile's legend title (#469) resolves its variables the same way.
  const legendScale = (scale: ResolvedScale): ResolvedScale => {
    const resolved = interpolateField(scale.title, interpolate);
    return resolved === scale.title ? scale : { ...scale, title: resolved };
  };
  // SVG ids are global to the page. Repeated or duplicated panels carry the
  // same link ids, so without a per-panel prefix one panel's url(#…) paints
  // with another panel's gradient or grid pattern.
  const reactId = useId();
  const svgIdPrefix = `wm-${props.id}-${reactId.replace(/[^A-Za-z0-9_-]/g, '')}`;
  const svgId = (name: string) => `${svgIdPrefix}-${name}`;
  // Render from a normalized — and, when the saved schema is older or the map
  // is partial, locally migrated — copy, so the first render is already safe
  // even before the migrated options are persisted below.
  // Typed as the original `options.weathermap` was: non-null for the type
  // system, guarded by truthiness checks at runtime (it is undefined when the
  // panel has no saved weathermap yet).
  // Icon paths saved by the original knightss27 plugin are drawn from this
  // plugin's copy of the same icon (#722), before anything else reads the map.
  const withPaths = useMemo(() => withBundledPluginPaths(options.weathermap), [options.weathermap]);
  const savedWm = useMemo(() => {
    const normalized = normalizeWeathermap(withPaths);
    if (normalized && needsMigration(normalized)) {
      return handleVersionedStateUpdates(JSON.parse(JSON.stringify(normalized)), theme);
    }
    return normalized;
  }, [withPaths, theme]) as Weathermap;

  // Dashboards imported from the original knightss27 plugin carry query
  // bindings under the display names that plugin computed, which this fork's
  // naming scheme no longer produces — every link's queries silently show as
  // unbound (#331). When the current data contains an unambiguous match for a
  // stored legacy name, render from a rewritten copy immediately and persist
  // it below; once saved, this returns null on every subsequent data refresh.
  // The rewrite is destructive once persisted, so it only ever runs against a
  // COMPLETE data snapshot: while queries are still loading or any errored,
  // data.series is a partial namespace in which the alias ambiguity guards
  // can't be trusted (a missing frame's name can make a colliding legacy
  // alias look safe).
  const dataComplete =
    data.state === LoadingState.Done && !data.error && (data.errors === undefined || data.errors.length === 0);
  // A map saved by a newer plugin release is shown as saved: no migration
  // write-back and no legacy rebind, so this older release can't downgrade it.
  const newerSchema = isNewerSchema(options.weathermap);
  const reboundWm = useMemo(
    () =>
      savedWm && !newerSchema && dataComplete && data.series.length > 0
        ? rebindLegacyQueryNames(savedWm, data.series)
        : null,
    [savedWm, newerSchema, dataComplete, data]
  );
  const wm = (reboundWm ?? savedWm) as Weathermap;
  // The tooltip settings the tooltip graph draws with. A map saved without a
  // tooltip text colour gets one that reads on its tooltip background, in
  // memory only: wm, which is written back, keeps none. Memoized so the
  // graph is not drawn again on every mouse move.
  const savedTooltip = wm?.settings?.tooltip;
  const tooltipSettings = useMemo(
    () =>
      savedTooltip && !savedTooltip.textColor
        ? { ...savedTooltip, textColor: resolveTooltipTextColor(savedTooltip, theme) }
        : savedTooltip,
    [savedTooltip, theme]
  );

  // Check for editing-related feature set
  const isEditMode = locationService.getSearch().has('editPanel');

  // Persist the migrated options only after commit: calling onOptionsChange
  // during render is illegal in React (it updates the panel wrapper while this
  // component renders). The render above already uses the migrated copy, so
  // nothing is visually stale while the write is pending. Once it lands,
  // options.weathermap.version === CURRENT_VERSION and this effect goes quiet.
  // Only in the panel editor (#575): a write from a dashboard someone is only
  // viewing changes the dashboard, and Grafana's pre-Scenes dashboards (11.0)
  // then ask an Editor to save changes they never made, on every visit. Viewed,
  // the map is drawn from the migrated copy and its saved form is left alone.
  const needsMigrationPersist = Boolean(
    options.weathermap && (needsMigration(options.weathermap) || withPaths !== options.weathermap) && !newerSchema
  );
  // The map this panel last wrote back. Grafana hands a write back as the
  // panel's new options: if those are exactly what was written and there is
  // nothing new to add, the migration could not finish that map, and writing
  // it again would only start the next round of an endless loop (#584). A
  // rebind that became possible since (the queries finished loading after
  // the migration was written) is new, and is written once.
  const lastWrite = useRef<string | null>(null);
  useEffect(() => {
    if (isEditMode && (needsMigrationPersist || reboundWm)) {
      const next = JSON.stringify(wm);
      const handedBack = lastWrite.current !== null && JSON.stringify(options.weathermap) === lastWrite.current;
      if (handedBack && (!reboundWm || next === lastWrite.current)) {
        return;
      }
      lastWrite.current = next;
      onOptionsChange({ weathermap: wm });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditMode, needsMigrationPersist, reboundWm, wm]);

  // A viewer's zoom and pan live in LOCAL state: they are never written into
  // the saved panel options (viewers may not even have edit rights, and one
  // viewer's view is not dashboard content). This holds for every view-mode
  // gesture: the opt-in plain wheel and drag (#306), and Shift+wheel and
  // Shift/Ctrl/Cmd/middle-button drag. Only edit mode saves them, which is how
  // an editor sets the default view. Rendering uses saved zoomScale + this
  // local delta, and the pan offset state below; both go back to the saved
  // view when it changes.
  const viewZoomPanEnabled = wm ? (wm.settings.panel.viewZoomPan ?? false) : false;
  const viewInteractions = viewZoomPanEnabled && !isEditMode;
  const [viewZoomDelta, setViewZoomDelta] = useState(0);
  const savedZoomScale = wm ? wm.settings.panel.zoomScale : 0;
  const renderedZoomScale = savedZoomScale + viewZoomDelta;

  // The Timeline Slider bar sits on the panel's bottom edge. The map is drawn
  // in the height above it, so the bar never covers the bottom of the map
  // (#616). Its height is measured after each render, before paint (below).
  // Without the bar it is 0 and the map fills the panel exactly as before.
  const [timelineHeight, setTimelineHeight] = useState(0);

  // Minimum Label Size (#545): the map's scale on screen right now (its
  // Viewbox, zoom, and the panel's map area), and the font, in map units,
  // that draws a label at the setting's size at that scale. 0, and nothing
  // changes, when the setting is off (every map saved before it) or the
  // scale already draws every label that size. Labels grow toward it after
  // the map is laid out (labelGrowth, below).
  const labelScale = wm
    ? mapScale(wm.settings.panel.panelSize, Math.pow(1.2, renderedZoomScale), {
        width: width2,
        height: Math.max(0, height2 - timelineHeight),
      })
    : 0;
  const labelFloorUnits = wm ? labelFloor(minLabelSize(wm.settings.fontSizing.minOnScreen), labelScale) : 0;

  const [draggedNode, setDraggedNode] = useState(null as unknown as DrawnNode);
  // The nodes selected for a group drag, by node id (#576). Positions in the
  // node list change when a node is removed, so an index would point at
  // another node.
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  // Is this node being dragged, on its own or as part of the selection?
  const isNodeDragged = (d: DrawnNode) =>
    Boolean(draggedNode) && (draggedNode.id === d.id || selectedNodeIds.includes(d.id));

  // Background image health (#344). A background that 404s, is refused, or is
  // rejected by the sanitizer renders as nothing at all — the map draws its
  // nodes on an empty canvas with no hint that the art is missing, which is a
  // genuinely baffling failure when the background IS the frame (a rack
  // elevation, a floor plan). Probe it and report in EDIT MODE only, so a
  // transient failure never puts a banner on a wall display.
  const bgConfiguredSrc = wm?.settings?.panel?.backgroundImage?.url ?? '';
  // Memoized because an embedded background can be megabytes: sanitizing strips
  // whitespace and regex-matches the whole string, and this renders on every
  // live data refresh. Keyed on the raw source, so it runs once per change
  // rather than once (previously five times) per render.
  const bgSafeSrc = useMemo(() => sanitizeImageSource(bgConfiguredSrc), [bgConfiguredSrc]);
  // The probe's answer, tagged with the source it answered for. The status is
  // derived from it during render, so a source that changed since the probe
  // ran reads 'ok' until its own probe answers: an OLD failure is never
  // reported against a NEW source, which matters most for a valid-but-slow
  // image. The tag is a small object made once per source, not the source
  // itself, so a removed embedded image is not kept alive by this state.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new key whenever the source changes
  const bgProbeKey = useMemo(() => ({}), [bgSafeSrc]);
  const [bgProbe, setBgProbe] = useState<{ key: object; failed: boolean } | null>(null);
  // A background drawn on the canvas that fails to load is not drawn at all
  // (#722): Chrome draws its broken-image icon in its place, stretched over
  // the whole map, and in view mode nothing said why. The edit-mode notice
  // below still says so. A new source is tried afresh.
  const [bgBroken, setBgBroken] = useState<object | null>(null);
  const bgImageStatus: 'ok' | 'failed' | 'rejected' =
    !isEditMode || !bgConfiguredSrc
      ? 'ok'
      : !bgSafeSrc
        ? // Non-empty source that the sanitizer refused (bad scheme, or a data
          // URI of a type we do not accept): never even attempted.
          'rejected'
        : bgProbe?.key === bgProbeKey && bgProbe.failed
          ? 'failed'
          : 'ok';
  useEffect(() => {
    if (!isEditMode || !bgConfiguredSrc || !bgSafeSrc) {
      return;
    }
    const probing = { cancelled: false };
    const probe = new Image();
    probe.onload = () => {
      if (!probing.cancelled) {
        setBgProbe({ key: bgProbeKey, failed: false });
      }
    };
    probe.onerror = () => {
      if (!probing.cancelled) {
        setBgProbe({ key: bgProbeKey, failed: true });
      }
    };
    probe.src = bgSafeSrc;
    // Bound, not a closure made here: the cleanup is kept until the image
    // changes, and a closure would keep this render's data update (#722).
    return cancelProbe.bind(null, probing);
  }, [isEditMode, bgConfiguredSrc, bgSafeSrc, bgProbeKey]);

  // In-flight waypoint drag (#336): state drives the handle/preview render,
  // wpDragRef is the commit source of truth (event closures can be stale),
  // and wpPointerRef tracks the captured pointer with a FLOAT position
  // accumulator so zoomed-in sub-pixel deltas never stall on rounding.
  const [wpDrag, setWpDrag] = useState<{ linkId: string; wps: Position[] } | null>(null);
  const wpDragRef = useRef<{ linkId: string; wps: Position[] } | null>(null);
  const wpPointerRef = useRef<{
    linkId: string;
    wi: number;
    pointerId: number;
    lastX: number;
    lastY: number;
    accX: number;
    accY: number;
  } | null>(null);

  // Timeline slider (#158): when scrubbing, holds the selected timestamp (ms).
  // null means "live" — resolve values with the normal value-mapping mode.
  const timelineEnabled = Boolean(wm?.settings?.link?.timeline?.enabled);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  // Clamp the scrub position into the current dashboard range so the label and
  // the resolved data stay in sync even after the time range changes.
  const timeFromMs = timeRange.from.valueOf();
  const timeToMs = timeRange.to.valueOf();
  const effectiveScrub = scrubTime === null ? null : Math.min(timeToMs, Math.max(timeFromMs, scrubTime));
  const useTimeline = timelineEnabled && effectiveScrub !== null;
  // What the Timeline Slider's handle does: its step, as a time in the range
  // of this render. The Slider is given one function for as long as it is
  // mounted, which runs the latest of these through a ref, and not a closure
  // made here: Grafana's Slider keeps callbacks of its own first render (the
  // number box's blur handler in 11.6, the change-complete handler in 12.4
  // and 13.4), and with them the onChange of that render, which as a closure
  // kept the panel's first data update for as long as the slider was shown
  // (#722).
  const scrubToStep = (step: number) =>
    setScrubTime(Math.round(timeFromMs + (step / TIMELINE_STEPS) * (timeToMs - timeFromMs)));
  const scrubToStepRef = useRef(scrubToStep);
  useLayoutEffect(() => {
    scrubToStepRef.current = scrubToStep;
  });
  const onTimelineChange = useCallsLatest(scrubToStepRef);

  // The map's color scales (#469): the default scale, read from the
  // panel-wide fields exactly as before, and any scale profiles. Each link
  // resolves its scale once, in generateDrawnLink, and its sides keep a
  // reference to it.
  //
  // Signed values (#461): optical levels (dBm) and other non-throughput
  // readings keep their sign and their "no data" state. The lookup below
  // assigns the LAST threshold at or under the value, which assumes ascending
  // order: a signed default scale and every profile are sorted, and an
  // unsigned default keeps its saved order, so existing maps render exactly
  // as before.
  const scales = useMemo(() => resolveScales(wm), [wm]);

  function getScaleColor(current: number, max: number, scale: ResolvedScale) {
    const defaultColor = getSolidFromAlphaColor(wm.settings.link.stroke.color, wm.settings.panel.backgroundColor);
    let assignedColor = defaultColor;

    if (scale.mode === 'value') {
      scale.thresholds.forEach((threshold) => {
        if (threshold.percent <= current) {
          assignedColor = threshold.color;
        }
      });
    } else {
      if (max === 0) {
        return defaultColor;
      }
      const percent = (current / max) * 100;
      scale.thresholds.forEach((threshold) => {
        if (threshold.percent <= percent) {
          assignedColor = threshold.color;
        }
      });
    }

    return assignedColor;
  }

  // Missing data (#568): the grey that unknown links and nodes are drawn in,
  // read against the map's own background.
  const unknownStroke = unknownColor(theme, wm?.settings?.panel?.backgroundColor);

  // A half of a link drawn as unknown: its status has no reading, or its own
  // side has none, on a link whose missing data shows as Unknown. DOWN wins.
  const halfUnknown = (d: DrawnLink, side: 'A' | 'Z') =>
    !d.isDown && (Boolean(d.statusUnknown) || d.sides[side].missingAs === 'unknown');

  // A link's line style (#268): its own, else its type's, else solid (no
  // dash). Its status still wins: the line halves use it only while neither
  // down nor Unknown. Scaled to the link's set width, so both halves match.
  const lineStyleOf = (d: DrawnLink) => lineStyleDash(d.presentation?.lineStyle ?? 'solid', d.stroke);
  // A degraded link's outline (#557): a band along both edges of the line,
  // set off from it by a gap in the map's background. Its color is the
  // Degraded Color made to read against the map, or the map's contrast color
  // where that is too close to the line's own (degradedOutlineColor): an
  // amber band around an orange line would not read as one. Drawn under the
  // line, around the wider of its two halves; it takes no hover. The ! badges
  // say degraded without color.
  const mapBackdrop = mapBackgroundColor(theme, wm?.settings?.panel?.backgroundColor);
  // The colors a link's line is drawn in: each half's, A's only on a
  // single-direction link.
  const linkLineColors = (d: DrawnLink) =>
    d.singleDirection ? [getSideColor(d.sides.A)] : [getSideColor(d.sides.A), getSideColor(d.sides.Z)];
  // The width of a link's line: the wider of its two halves.
  const linkLineWidth = (d: DrawnLink) =>
    Math.max(
      getLinkStroke(d.sides.A.currentValue, d.sides.A.bandwidth, d.stroke),
      d.singleDirection ? 0 : getLinkStroke(d.sides.Z.currentValue, d.sides.Z.bandwidth, d.stroke)
    );
  // A backup link carrying traffic (#557): a translucent blue halo along its
  // whole path, under the line and any degraded outline. It takes no hover.
  const activeBackupHalo = (d: DrawnLink) => (
    <polyline
      data-testid="link-backup-halo"
      pointerEvents="none"
      points={pathToPoints(d.pathPoints ?? [d.lineStartA, d.lineStartZ])}
      fill="none"
      stroke={activeBackupHaloColor(linkLineColors(d), mapBackdrop)}
      strokeOpacity={0.45}
      strokeWidth={linkLineWidth(d) + 10}
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  );
  const degradedOutline = (d: DrawnLink) => {
    const points = pathToPoints(d.pathPoints ?? [d.lineStartA, d.lineStartZ]);
    const width = linkLineWidth(d);
    return (
      <g pointerEvents="none" data-testid="link-degraded-outline">
        <polyline
          points={points}
          fill="none"
          stroke={degradedOutlineColor(d.statusDegradedColor || DEGRADED_COLOR, linkLineColors(d), mapBackdrop)}
          strokeWidth={width + 6}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <polyline
          points={points}
          fill="none"
          stroke={mapBackdrop}
          strokeWidth={width + 2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </g>
    );
  };

  // Color of one direction of a link, from the scale its value was read
  // with. On a signed scale a side with no reading (missing series, all-null
  // data, no sample yet at the scrubbed time) keeps the plain link color, so
  // it never looks like a real reading of 0 (#461). A side whose missing data
  // shows as Unknown is grey, and as Lowest threshold takes the lowest
  // threshold of that same scale (#568): the link's profile (#469), or the
  // default.
  function getSideColor(side: DrawnLinkSide) {
    const scale = side.scale ?? scales.fallback;
    if (side.missingAs === 'unknown') {
      return unknownStroke;
    }
    if (side.missingAs === 'lowestThreshold') {
      return (
        sortThresholds(scale.thresholds)[0]?.color ??
        getSolidFromAlphaColor(wm.settings.link.stroke.color, wm.settings.panel.backgroundColor)
      );
    }
    if (scale.signed && !side.hasValue) {
      return getSolidFromAlphaColor(wm.settings.link.stroke.color, wm.settings.panel.backgroundColor);
    }
    return getScaleColor(side.currentValue, side.bandwidth, scale);
  }

  function getLinkStroke(currentValue: number, bandwidth: number, fixedStroke: number): number {
    const ds = wm.settings.link.dynamicStroke;
    if (!ds?.enabled || bandwidth === 0) {
      return fixedStroke;
    }
    const pct = Math.min(1, Math.max(0, currentValue / bandwidth));
    return ds.minWidth + (ds.maxWidth - ds.minWidth) * pct;
  }

  // Get a point a percentage of the way between two nodes
  function getPercentPoint(source: Position, target: Position, percent: number): Position {
    const newX = target.x + (source.x - target.x) * percent;
    const newY = target.y + (source.y - target.y) * percent;
    return { x: newX, y: newY };
  }

  // Find the points that create the two other points of a triangle for the arrow's tip
  function getArrowPolygon(_p1: any, _p2: any, height: number, width: number) {
    let h = height;
    let w = width / 2;
    let vec1 = { x: _p2.x - _p1.x, y: _p2.y - _p1.y };
    let length = Math.sqrt(vec1.x * vec1.x + vec1.y * vec1.y);
    if (!isFinite(length) || length === 0) {
      // Overlapping endpoints have no direction; fall back to a fixed unit
      // vector so the SVG never receives NaN coordinates.
      vec1 = { x: 1, y: 0 };
    } else {
      vec1.x = vec1.x / length;
      vec1.y = vec1.y / length;
    }
    let vec2 = { x: -vec1.y, y: vec1.x };
    let v1 = { x: _p2.x - h * vec1.x + w * vec2.x, y: _p2.y - h * vec1.y + w * vec2.y };
    let v2 = { x: _p2.x - h * vec1.x - w * vec2.x, y: _p2.y - h * vec1.y - w * vec2.y };
    return { p1: v1, p2: v2 };
  }

  // What the map's template variables resolve to right now (#566). The drawn
  // nodes and links hold interpolated strings (labels, drill-down links,
  // queries), so they are rebuilt when this changes, not only when the
  // options or data do: Grafana 12.4 renders the panel again after a
  // variable change with the same options and data (and possibly the same
  // replaceVariables function), when no query uses the variable.
  const mapTemplates = useMemo(() => (wm ? Array.from(new Set(templatedStrings([wm.nodes, wm.links]))) : []), [wm]);
  // Resolved once per render from Grafana, which passes a new props object
  // (on 12.4 a variable change sends only a new renderCounter), and not on
  // the panel's own hover, drag and pan renders, which keep the same props.
  const variablesKey = useMemo(
    () => mapTemplates.map((s) => resolveTemplate(props.replaceVariables, s)).join('\u0000'),
    [mapTemplates, props]
  );

  // The drawn nodes and links are worked out while rendering, from what they
  // are built from, and kept until one of those changes (#722). They were
  // state before, set while rendering when the options, the data or a
  // dragged node changed. React answers a state change made in a render by
  // throwing that pass of the panel away and running it again, so every data
  // refresh and every move of a drag laid the zones out, cleared the labels'
  // boxes and placed the down markers twice.
  //
  // The nodes as saved: built again when the options, the data or the
  // resolved template variables (variablesKey, #566) change, and on no other
  // render (a hover, a pan, a move of a drag: #553).
  const savedNodes = useMemo(
    () => generateDrawnNodes(wm, interpolate),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wm follows the options and the data; interpolate is new on every render, and what it resolves to is variablesKey
    [options, data, variablesKey]
  );
  // Where a drag has put nodes since the options were saved, by node index,
  // on top of the saved positions: until the drop is saved the options still
  // hold the old ones. It applies to the options it was made on (`on`, new
  // each time the options change), so the positions of the next options are
  // drawn as soon as they arrive, with nothing to clear here. A data refresh
  // rebuilds the saved nodes and leaves it alone: the node stays under the
  // pointer.
  //
  // movedNodesRef is what the handlers read and add to (two moves can arrive
  // between two renders, and a drop before the render of the last move); the
  // state is what a render draws.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new object for each options object, which is all it is for
  const optionsEpoch = useMemo(() => ({}), [options]);
  const [movedNodes, setMovedNodes] = useState<MovedNodes | null>(null);
  const movedNodesRef = useRef<MovedNodes | null>(null);
  const nodes = useMemo(() => {
    const at = movedNodes && movedNodes.on === optionsEpoch ? movedNodes.at : null;
    return at
      ? savedNodes.map((n) => {
          const moved = at.get(n.index);
          return moved ? { ...n, x: moved.x, y: moved.y } : n;
        })
      : savedNodes;
  }, [savedNodes, movedNodes, optionsEpoch]);

  // To be used to calculate how many links we've drawn
  const tempNodes = nodes.slice();

  // A waypoint drag's preview (#336): the waypoints of one link as dragged,
  // drawn in place of its saved ones, from the first move until the options
  // change (the drop saves them) or the drag is canceled. Kept apart from
  // wpDrag, which ends with the drag: the dropped line stays where it was
  // dropped until the saved one arrives.
  const [wpPreview, setWpPreview] = useState<{ on: object; linkId: string; wps: Position[] } | null>(null);

  const wrapperRef = useRef<HTMLDivElement>(null);
  // When the panel is unmounted, its elements are taken out of the page that
  // was removed with it (#722). React drops a removed page as one piece and
  // leaves its elements attached to each other, so anything that still holds
  // one element of the page holds all of it, the whole map included. Grafana
  // does hold removed pages: the editor after a change, a dashboard left
  // while one of its toolbar buttons was still in a CSS transition (its
  // react-aria transition map keeps the element). Each then kept a complete
  // map, 3,300 elements on a 100-node map, where a Time series panel on the
  // same page kept none of its plot, because uPlot removes its own elements
  // when it is destroyed. The panel does the same. The wrapper last drawn is
  // remembered here, because React has already cleared wrapperRef by the time
  // the unmount cleanup runs, and with it the elements it was in, by which
  // that cleanup knows an unmount from cleanups run on a panel that
  // stays mounted (emptyOnceRemoved).
  const drawnWrapper = useRef<DrawnWrapper>({ el: null, tree: [] });
  const noteWrapperTree = useBound(noteTopOfTree, drawnWrapper);
  useLayoutEffect(() => {
    drawnWrapper.current.el = wrapperRef.current;
    return noteWrapperTree;
  });
  useEffect(() => emptyOnceRemoved.bind(null, drawnWrapper), []);
  // Screen pixels per CSS pixel of the panel, across and down: 1 unless an
  // ancestor scales it (a CSS transform: scale() or zoom, as kiosk and TV
  // setups use). Pointers report where they are and how far they moved in
  // screen pixels (clientX, movementX); the map and its overlays are laid out
  // in the panel's CSS pixels.
  const panelScale = () => (wrapperRef.current ? screenScaleOf(wrapperRef.current) : { x: 1, y: 1 });

  // A pointer move, in screen pixels, in map units: corrected for the zoom,
  // the aspect ratio and the panel's scale on screen, so what is dragged
  // keeps up with the pointer.
  function getScaledMousePos(pos: { x: number; y: number }): { x: number; y: number } {
    const zoomAmt = Math.pow(1.2, renderedZoomScale);
    const scaled = panelScale();
    return {
      x: (pos.x / scaled.x) * zoomAmt * aspectMultiplier,
      y: (pos.y / scaled.y) * zoomAmt * aspectMultiplier,
    };
  }

  // How much extra y-offset the icon adds above the node rect top (for Top anchor)
  function getIconTopExtra(d: DrawnNode): number {
    if (!d.nodeIcon || d.nodeIcon.drawInside || !d.useIconBoundaryForLinks) {
      return 0;
    }
    const rectH = calculateRectangleAutoHeight(d, wm);
    if (d.label && d.label.length > 0) {
      return d.nodeIcon.size.height + d.nodeIcon.padding.vertical + 1;
    }
    return Math.max(0, d.nodeIcon.size.height / 2 - rectH / 2);
  }

  // How much extra x-offset the icon adds beyond the rect edge (for Left/Right anchors)
  function getIconWidthExtra(d: DrawnNode): number {
    if (!d.nodeIcon || d.nodeIcon.drawInside || !d.useIconBoundaryForLinks) {
      return 0;
    }
    return Math.max(0, d.nodeIcon.size.width / 2 - calculateRectangleAutoWidth(d, wm) / 2);
  }

  // Calculate the position of a link given the node and side information
  function getMultiLinkPosition(d: DrawnNode, side: LinkSide): Position {
    // Set initial x and y values for links. Defaults to center x of the node, and the middle y.
    let x = d.x;
    let y = d.y;

    // Set x and y to the rounded value if we are using the grid
    x = wm.settings.panel.grid.enabled && isNodeDragged(d) ? nearestMultiple(d.x, wm.settings.panel.grid.size) : x;
    y = wm.settings.panel.grid.enabled && isNodeDragged(d) ? nearestMultiple(d.y, wm.settings.panel.grid.size) : y;

    // The maximum link width on this anchor point, from the map's stroke
    // index (#722). With no link there it is -Infinity, which corrupts
    // coordinates — default to 0 so positions stay finite.
    const anchorStroke = nodeAnchorStrokes(wm, d.id)[side.anchor];
    const maxLinkWidth = anchorStroke === -Infinity ? 0 : anchorStroke;

    // Change x values for left/right anchors
    if (side.anchor === Anchor.Left || side.anchor === Anchor.Right) {
      const iconWidthExtra = getIconWidthExtra(d);
      // Align left/right, extending to icon edge when useIconBoundaryForLinks is set
      if (side.anchor === Anchor.Left) {
        x -= calculateRectangleAutoWidth(d, wm) / 2 - maxLinkWidth / 2 + iconWidthExtra;
      } else {
        x += calculateRectangleAutoWidth(d, wm) / 2 - maxLinkWidth / 2 + iconWidthExtra;
      }
      // Calculate vertical alignments given # of links
      if (!d.compactVerticalLinks && d.anchors[side.anchor].numLinks > 1) {
        const linkHeight = maxLinkWidth + wm.settings.link.spacing.vertical;
        const fullHeight =
          linkHeight * d.anchors[side.anchor].numLinks - wm.settings.link.spacing.vertical - maxLinkWidth;
        y -= fullHeight / 2;
        y +=
          (d.anchors[side.anchor].numFilledLinks + 1) * maxLinkWidth +
          d.anchors[side.anchor].numFilledLinks * wm.settings.link.spacing.vertical -
          maxLinkWidth;
      }
    } else if (side.anchor !== Anchor.Center) {
      if (d.useConstantSpacing) {
        // To be used with constant-spacing
        const maxWidth =
          maxLinkWidth * (d.anchors[side.anchor].numLinks - 1) +
          wm.settings.link.spacing.horizontal * (d.anchors[side.anchor].numLinks - 1);
        x +=
          -maxWidth / 2 + d.anchors[side.anchor].numFilledLinks * (maxLinkWidth + wm.settings.link.spacing.horizontal);
      } else {
        // To be used with auto-spacing
        const paddedWidth = d.labelWidth + d.padding.horizontal * 2;
        x +=
          -paddedWidth / 2 +
          (d.anchors[side.anchor].numFilledLinks + 1) *
            (paddedWidth / (nodes[d.index].anchors[side.anchor].numLinks + 1));
      }
      // Add height if we are at the bottom;
      if (side.anchor === Anchor.Bottom) {
        y += calculateRectangleAutoHeight(d, wm) / 2 - maxLinkWidth / 2;
      } else if (side.anchor === Anchor.Top) {
        y -= calculateRectangleAutoHeight(d, wm) / 2;
        y += maxLinkWidth / 2;
        y -= getIconTopExtra(d);
      }
    }
    // Mark that we've drawn another link
    d.anchors[side.anchor].numFilledLinks++;
    return { x, y };
  }

  // Calculate link positions / text / colors / etc.
  // Build the drawable links, skipping partial saved links (#392) and any
  // whose endpoint nodes are missing (#198).
  function generateDrawnLinks(
    linkList: Link[],
    frameMap: Map<string, number>,
    signedMap: Map<string, number | undefined>,
    withMode?: ValueWithMode,
    hasReading?: HasReading
  ): DrawnLink[] {
    // Reset the per-anchor fill counters once per pass. Resetting inside
    // generateDrawnLink at index 0 was skipped whenever the first saved link
    // could not be drawn, so the counters kept growing across renders and
    // bundled links drifted further apart on every redraw.
    tempNodes.forEach((n) => {
      n.anchors = {
        0: { numLinks: n.anchors[0].numLinks, numFilledLinks: 0 },
        1: { numLinks: n.anchors[1].numLinks, numFilledLinks: 0 },
        2: { numLinks: n.anchors[2].numLinks, numFilledLinks: 0 },
        3: { numLinks: n.anchors[3].numLinks, numFilledLinks: 0 },
        4: { numLinks: n.anchors[4].numLinks, numFilledLinks: 0 },
      };
    });
    const drawnLinks = linkList.filter(isDrawableLink).flatMap((d, i) => {
      const drawn = generateDrawnLink(d, i, frameMap, signedMap, withMode, hasReading);
      return drawn ? [drawn] : [];
    });
    // Once every link has its readings: a segment past a VIA reads its
    // chain's (#722).
    return setBackupRoles(drawnLinks, (n) => !!tempNodes[n.index]?.isConnection);
  }

  function generateDrawnLink(
    d: Link,
    i: number,
    frameMap: Map<string, number>,
    signedMap: Map<string, number | undefined>,
    withMode?: ValueWithMode,
    hasReading?: HasReading
  ): DrawnLink | null {
    // Callers pass drawable links only; keep the guard so a partial saved
    // link (#392) can never reach the dereferences below.
    if (!isDrawableLink(d)) {
      return null;
    }
    let toReturn: DrawnLink = { ...d, sides: { A: { ...d.sides.A }, Z: { ...d.sides.Z } } } as DrawnLink;
    toReturn.index = i;
    // Link type (#268): the look the link's type and its own settings resolve
    // to. The type's direction applies only where the link sets none.
    toReturn.presentation = getLinkPresentation(d);
    if (toReturn.presentation.singleDirection !== undefined) {
      toReturn.singleDirection = toReturn.presentation.singleDirection;
    }

    // Resolve Grafana template variables ($var) in all query and link strings
    (['A', 'Z'] as const).forEach((side) => {
      if (toReturn.sides[side].bandwidthQuery) {
        toReturn.sides[side].bandwidthQuery = interpolate(toReturn.sides[side].bandwidthQuery!);
      }
      if (toReturn.sides[side].query) {
        toReturn.sides[side].query = interpolate(toReturn.sides[side].query!);
      }
      // The second reading (#470). Saved JSON is hand-editable: anything but
      // a non-empty string is no second reading. The drawn side always has
      // the key (undefined then), like the reading fields below, so a VIA
      // chain that shows another link's side (withSideData) takes all of it.
      const secondaryQuery: unknown = toReturn.sides[side].secondaryQuery;
      toReturn.sides[side].secondaryQuery =
        typeof secondaryQuery === 'string' && secondaryQuery !== '' ? interpolate(secondaryQuery) : undefined;
      if (toReturn.sides[side].dashboardLink) {
        toReturn.sides[side].dashboardLink = interpolate(toReturn.sides[side].dashboardLink);
      }
      // Port and direction labels are user text too (#565).
      if (toReturn.sides[side].portLabel) {
        toReturn.sides[side].portLabel = interpolateField(toReturn.sides[side].portLabel, interpolate);
      }
      if (toReturn.sides[side].directionLabel) {
        toReturn.sides[side].directionLabel = interpolateField(toReturn.sides[side].directionLabel, interpolate);
      }
    });
    if (toReturn.statusQuery) {
      toReturn.statusQuery = interpolate(toReturn.statusQuery);
    }
    // Link units and tooltip metrics (#565), and the second reading's unit
    // and name (#470).
    if (toReturn.units) {
      toReturn.units = interpolateField(toReturn.units, interpolate);
    }
    toReturn.secondaryUnits = interpolateField(toReturn.secondaryUnits, interpolate);
    toReturn.secondaryLabel = interpolateField(toReturn.secondaryLabel, interpolate);
    // The link's name and its capacity's (#557).
    toReturn.name = interpolateField(toReturn.name, interpolate);
    toReturn.capacityLabel = interpolateField(toReturn.capacityLabel, interpolate);
    if (Array.isArray(toReturn.tooltipMetrics)) {
      toReturn.tooltipMetrics = interpolateMetrics(toReturn.tooltipMetrics, interpolate);
    }

    // The link's color scale (#469): its profile, or the default.
    const scale = scaleForLink(scales, d);
    // A link on a value-mode profile without Link Units of its own reads in
    // the profile's Scale Unit (an optical profile in dBm). Links on the
    // default scale keep today's chain: Link Units, Default Link Units, bps.
    // The tooltip rows and graph use the same rule (linkUnits).
    const linkValueFormatter = getlinkValueFormatter(linkUnits(toReturn, scales, wm.settings.link.defaultUnits));
    // The second reading's unit (#470): its own, or the link's, through the
    // same chain (secondReadingUnits).
    const secondaryFormatter = getlinkValueFormatter(
      secondReadingUnits(toReturn, scales, wm.settings.link.defaultUnits)
    );
    const linkDecimals = wm.settings.link.linkDecimals;
    const signedValues = scale.signed;
    // A value-mode profile's link shows its value even with "Toggle all as
    // Percentage" on: a percentage of an optical level means nothing, and no
    // saved map has a profile yet. The default scale keeps today's rule.
    const valueOnly = scale.key !== undefined && scale.mode === 'value';
    // Missing data shows as (#568): the link's own choice, else the panel's.
    const missingData = resolveMissingData(d.missingData, panelMissing);

    // Set the link's source and target node. A link referencing a node that no
    // longer exists (hand-edited JSON, partial provisioning) is skipped by the
    // callers rather than crashing the panel on the dereferences below.
    toReturn.source = nodes.filter((n) => n.id === toReturn.nodes[0]?.id)[0];
    toReturn.target = nodes.filter((n) => n.id === toReturn.nodes[1]?.id)[0];
    if (!toReturn.source || !toReturn.target) {
      return null;
    }

    // For each of our A/Z sides
    for (let s = 0; s < 2; s++) {
      const side: 'A' | 'Z' = s === 0 ? 'A' : 'Z';

      // Check if we have a query to run for this side's bandwidth
      if (toReturn.sides[side].bandwidthQuery) {
        const bwValue = frameMap.get(toReturn.sides[side].bandwidthQuery!);
        toReturn.sides[side].bandwidth = bwValue !== undefined ? bwValue : 0;
      }

      toReturn.sides[side].scale = scale;
      // Set the display value to zero, just in case nothing exists
      toReturn.sides[side].currentValue = 0;
      toReturn.sides[side].hasValue = false;
      toReturn.sides[side].currentText = 'n/a';
      toReturn.sides[side].currentValueText = 'n/a';
      // No reading, or no bandwidth to divide by: "n/a", never "n/a%".
      toReturn.sides[side].currentPercentageText = 'n/a';
      toReturn.sides[side].currentBandwidthText = 'n/a';
      toReturn.sides[side].secondaryValue = undefined;
      toReturn.sides[side].secondaryText = undefined;
      // What this side's second reading is called, carried with the side, so
      // a VIA chain that shows another segment's side shows its name too.
      toReturn.sides[side].secondaryName = toReturn.sides[side].secondaryQuery
        ? secondReadingLabel(toReturn)
        : undefined;

      // Check if we have a query to run for this side's throughput
      if (toReturn.sides[side].query) {
        // Signed maps (#461) read the unclamped value, which is undefined when
        // the series has no usable sample; throughput maps keep the clamped
        // value (negatives and all-null series resolve to 0), as before.
        const frameValue = signedValues
          ? signedMap.get(toReturn.sides[side].query!)
          : frameMap.get(toReturn.sides[side].query!);

        if (frameValue !== undefined) {
          toReturn.sides[side].currentValue = frameValue;
          toReturn.sides[side].hasValue = true;

          // Get the text formatted to KiB/MiB/etc.
          let scaledSideValue = linkValueFormatter(toReturn.sides[side].currentValue, linkDecimals);
          toReturn.sides[side].currentValueText = formatValueText(scaledSideValue);

          // Get the percentage througput text
          toReturn.sides[side].currentPercentageText =
            toReturn.sides[side].bandwidth > 0
              ? `${((toReturn.sides[side].currentValue / toReturn.sides[side].bandwidth) * 100).toFixed(linkDecimals ?? 2)}%`
              : 'n/a';
        }
      }

      // Missing data shows as (#568): a bound side with no reading is drawn
      // as the link's choice says, not as a real reading of 0. Down keeps
      // exactly the side it always had. Under Unknown, a scrubbed time before
      // the series' first sample has no reading either (strict), as for a
      // signed side; Lowest threshold reads the first sample there, as always.
      const sideQuery = toReturn.sides[side].query;
      if (
        missingData !== 'down' &&
        sideQuery &&
        hasReading &&
        !hasReading(sideQuery, signedValues || missingData === 'unknown')
      ) {
        toReturn.sides[side].currentValue = 0;
        toReturn.sides[side].hasValue = false;
        toReturn.sides[side].currentValueText = missingData === 'unknown' ? UNKNOWN_TEXT : 'n/a';
        // No reading: "n/a", never "n/a%" (#695).
        toReturn.sides[side].currentPercentageText = 'n/a';
        toReturn.sides[side].missingAs = missingData;
      }

      // Display throughput % when necessary. A signed side with no reading
      // stays a plain "n/a" (#461), whichever text the link shows.
      if (toReturn.sides[side].missingAs === 'unknown') {
        toReturn.sides[side].currentText = UNKNOWN_TEXT;
      } else if (signedValues && !toReturn.sides[side].hasValue) {
        toReturn.sides[side].currentText = 'n/a';
      } else if (!valueOnly && (toReturn.showThroughputPercentage || wm.settings.link.showAllWithPercentage)) {
        toReturn.sides[side].currentText = toReturn.sides[side].currentPercentageText;
      } else {
        toReturn.sides[side].currentText = toReturn.sides[side].currentValueText;
      }

      // The second reading (#470) follows the first on the same line. It is
      // always read signed (a missing series or a scrubbed time before its
      // first sample is n/a) and never drives the color, so it needs neither
      // the throughput clamp nor the percentage form. The label stays one
      // line, so everything that measures currentText (the pill, the
      // collision solver, node and port-label clearance, down badges)
      // measures both readings. A down link still reads DOWN (below).
      if (toReturn.sides[side].secondaryQuery) {
        const secondaryQuery = toReturn.sides[side].secondaryQuery!;
        // A failed query's series holds no reading (#568), for the second
        // reading as for the first, except where missing data shows as Down.
        const secondaryValue =
          missingData !== 'down' && hasReading && !hasReading(secondaryQuery, true)
            ? undefined
            : signedMap.get(secondaryQuery);
        const secondaryText =
          secondaryValue === undefined ? 'n/a' : formatValueText(secondaryFormatter(secondaryValue, linkDecimals));
        toReturn.sides[side].secondaryValue = secondaryValue;
        toReturn.sides[side].secondaryText = secondaryText;
        toReturn.sides[side].currentText =
          `${toReturn.sides[side].currentText}${SECOND_READING_SEPARATOR}${secondaryText}`;
      }

      // The link's own Bandwidth Decimals, else the panel's (#557).
      let scaledBandwidth = linkValueFormatter(
        toReturn.sides[side].bandwidth,
        decimalsOrPanel(d.bandwidthDecimals, linkDecimals)
      );
      toReturn.sides[side].currentBandwidthText = formatValueText(scaledBandwidth);
    }

    // Calculate positions for links and arrow polygons. Not included above to help with typing.
    // (Fill counters are reset once per pass in generateDrawnLinks.)
    toReturn.lineStartA = getMultiLinkPosition(tempNodes[toReturn.source.index], toReturn.sides.A);
    toReturn.lineStartZ = getMultiLinkPosition(tempNodes[toReturn.target.index], toReturn.sides.Z);

    // Persisted waypoints are hostile-input territory (hand-edited JSON):
    // sanitize before any arc-length math so NaN never reaches the SVG.
    const waypoints = sanitizeWaypoints(d.waypoints);
    const hasWaypoints = waypoints.length > 0;

    // linkOffset (#336): translate the WHOLE path — endpoints AND bend points —
    // along the chord normal, rather than offsetting each segment with miter
    // joins. See chordNormalOffset for why: a translation cannot self-intersect
    // and preserves arc length, so a bundle of parallel links keeps its arrows,
    // labels and animation in step. The chord is measured BEFORE shifting, so
    // every link in the bundle moves along the same axis. With no waypoints
    // this is exactly the previous two-endpoint behavior.
    const pathOffset = chordNormalOffset(toReturn.lineStartA, toReturn.lineStartZ, d.linkOffset);
    const isOffset = pathOffset.x !== 0 || pathOffset.y !== 0;
    if (isOffset) {
      toReturn.lineStartA = translatePoint(toReturn.lineStartA, pathOffset);
      toReturn.lineStartZ = translatePoint(toReturn.lineStartZ, pathOffset);
    }
    toReturn.pathOffset = pathOffset;
    const drawnWaypoints = isOffset ? translatePath(waypoints, pathOffset) : waypoints;

    // The full drawn path (#332): straight links are the two-point path, for
    // which every arc-length computation below reduces to the old chord math.
    // Optional rounded corners (#336): bends flatten to a dense polyline, so
    // every arc-length consumer below works unchanged. Handles keep editing
    // the RAW waypoints — rounding is render-only derivation.
    const cornerRadius = Number.isFinite(d.cornerRadius) ? Math.max(0, d.cornerRadius!) : 0;
    const rawPath: Position[] = [toReturn.lineStartA, ...drawnWaypoints, toReturn.lineStartZ];
    const pathPoints: Position[] = hasWaypoints && cornerRadius > 0 ? roundPathCorners(rawPath, cornerRadius) : rawPath;
    const totalLen = pathTotalLength(pathPoints);

    // The point where the two directional arrows meet. Defaults to the midpoint
    // (50%) but can be shifted along the path via arrowMeetPercent (#62).
    // Clamped to keep the junction from overlapping either node box.
    const meetPercent = Math.min(95, Math.max(5, d.arrowMeetPercent ?? 50)) / 100;
    const meetDist = totalLen * meetPercent;

    let distEndA = Math.max(0, meetDist - toReturn.arrows.offset - toReturn.arrows.height);
    toReturn.lineEndA = pointAtPathLength(pathPoints, distEndA);

    if (tempNodes[toReturn.target.index].isConnection) {
      distEndA = totalLen;
      toReturn.lineEndA = toReturn.lineStartZ;
    }

    // Arrow orientation uses the chord of the arrow's own FOOTPRINT (the
    // path point one arrow-height behind the tip -> the tip), not the tip's
    // containing segment. On straight paths this is identical; on polylines
    // it keeps the arrowhead visually attached when its footprint crosses a
    // bend, and it is unambiguous when the tip lands exactly on a joint.
    const aCenterDist = Math.max(0, meetDist - toReturn.arrows.offset);
    toReturn.arrowCenterA = pointAtPathLength(pathPoints, aCenterDist);
    toReturn.arrowPolygonA = getArrowPolygon(
      pointAtPathLength(pathPoints, Math.max(0, aCenterDist - toReturn.arrows.height)),
      toReturn.arrowCenterA,
      toReturn.arrows.height,
      toReturn.arrows.width
    );

    const distEndZ = Math.min(totalLen, meetDist + toReturn.arrows.offset + toReturn.arrows.height);
    toReturn.lineEndZ = pointAtPathLength(pathPoints, distEndZ);
    const zCenterDist = Math.min(totalLen, meetDist + toReturn.arrows.offset);
    toReturn.arrowCenterZ = pointAtPathLength(pathPoints, zCenterDist);
    // The Z arrow travels against the path direction (Z -> meet), so its
    // footprint extends toward Z (further along the path).
    toReturn.arrowPolygonZ = getArrowPolygon(
      pointAtPathLength(pathPoints, Math.min(totalLen, zCenterDist + toReturn.arrows.height)),
      toReturn.arrowCenterZ,
      toReturn.arrows.height,
      toReturn.arrows.width
    );

    // Single-direction links (#179): one full-length A line ending in one
    // arrow at the Z node edge. VIA middle segments (connection targets) are
    // already full-length with no arrows, so only final segments change.
    if (toReturn.singleDirection && !tempNodes[toReturn.target.index].isConnection) {
      distEndA = Math.max(0, totalLen - toReturn.arrows.height);
      toReturn.lineEndA = pointAtPathLength(pathPoints, distEndA);
      toReturn.arrowCenterA = { ...toReturn.lineStartZ };
      toReturn.arrowPolygonA = getArrowPolygon(
        pointAtPathLength(pathPoints, distEndA),
        toReturn.lineStartZ,
        toReturn.arrows.height,
        toReturn.arrows.width
      );
    }

    // The rendered halves: A draws node -> its arrow end, Z draws node -> its
    // arrow end (reversed so index 0 is at the Z node, mirroring lineStartZ).
    toReturn.pathPoints = pathPoints;
    toReturn.pathPointsA = subPath(pathPoints, 0, distEndA);
    toReturn.pathPointsZ = subPath(pathPoints, distEndZ, totalLen).reverse();

    // Looked up by the resolved name, as the side queries are: the saved one
    // may hold template variables ($dev status) that name no series (#612).
    if (toReturn.statusQuery) {
      const sv =
        withMode && d.statusValueMappingMode
          ? withMode(toReturn.statusQuery, d.statusValueMappingMode, false)
          : frameMap.get(toReturn.statusQuery);
      // The same key the value above is read with. Under Unknown, a scrubbed
      // time before the series' first sample has no reading (strict), as for
      // node status; Lowest threshold reads the first sample there.
      //
      // Whether there is a reading is settled before Status Mappings see it
      // (#722): with none, sv is a stand-in 0 (or undefined), not a reading,
      // and a mapping such as 0 -> Up must not turn it into a healthy link.
      // Missing Data Shows As decides it, mappings or not: Down is down (as
      // the no-mappings rule always read that 0), Unknown is unknown and
      // Lowest threshold is up.
      if (hasReading && !hasReading(toReturn.statusQuery, missingData === 'unknown', missingData === 'down')) {
        toReturn.isDown = missingData === 'down';
        if (missingData === 'unknown') {
          toReturn.statusUnknown = true;
        }
      } else if (sv === undefined) {
        toReturn.isDown = true;
      } else {
        // Status Mappings (#557): what the reading means. Without any, a
        // value under 1 is down, as it always was.
        const mappings = linkStatusMappings(d.statusMappings);
        const state = linkStatusState(sv, mappings);
        toReturn.isDown = state === 'down';
        if (mappings.length > 0) {
          toReturn.statusReading = sv;
          toReturn.statusDegraded = state === 'degraded';
        }
      }
    } else {
      toReturn.isDown = false;
    }

    // A down link cannot carry traffic, so a throughput/utilization number is
    // meaningless (and usually just the last stale counter). Label both sides
    // DOWN instead — the tooltip still exposes the raw values for debugging.
    // Only a configured status query sets isDown, so maps without one keep
    // their value labels. Shown with or without traffic animation: the down
    // state is static (DOWN labels, dashed line, ✕ badges); only the dots and
    // the optional blink move.
    if (toReturn.isDown) {
      toReturn.sides.A.currentText = 'DOWN';
      toReturn.sides.Z.currentText = 'DOWN';
    }

    // A backup link's role is set in generateDrawnLinks, once a segment past
    // a VIA can read its chain's A side (#722).

    return toReturn;
  }

  // Build the data-frame value maps once per data/mode change instead of once per link.
  // Key: display name (from getDataFrameName).
  // dataFrameMap clamps negatives (throughput, bandwidth, link status).
  // rawFrameMap keeps them (tooltip extra metrics such as RSSI, #370).
  // signedFrameMap is rawFrameMap for signed link values (#461), except that
  // a scrubbed time before a series' first sample is "no data" rather than
  // that later sample.
  //
  // valueWithMode resolves one series with a link's own Value Display Mode
  // (a tooltip metric's or the status query's override). With no override, or
  // an unknown one, it is the map lookup above; so it is while the timeline is
  // scrubbed, because a scrubbed value is the sample at that time in every
  // mode. A series with no time axis reads as it does live then, override
  // included (#676).
  const linkValueMappingMode = wm?.settings?.link?.valueMappingMode;
  const { dataFrameMap, signedFrameMap, valueWithMode, seriesWithData, hasReading, failedSeries } = useMemo(() => {
    const mode = linkValueMappingMode;
    const values = new Map<string, number>();
    const rawValues = new Map<string, number | undefined>();
    const signedLinkValues = new Map<string, number | undefined>();
    const seriesValues = new Map<string, Array<number | null | undefined>>();
    // The series that have at least one reading (#569), for the no-data
    // notice. A reading is what value resolution accepts (toReading): a
    // finite number, a numeric string or a boolean. A frame with no value
    // field (Prometheus answers an empty result with one frame with no
    // fields) or a series of nulls has none.
    const withData = new Set<string>();
    const anyReading = (fieldValues: unknown[]) => fieldValues.some((v) => toReading(v) !== undefined);
    // Series whose query failed (#568): they hold no reading, except where
    // missing data shows as Down, which reads them as it always has.
    const failedNames = new Set<string>();
    const failed = failedRefIds(data);
    const scrubbing = useTimeline && effectiveScrub !== null;
    // One data update works its time axes out once (#707), scrubbed or live.
    const memo = timeAxisMemo(data);
    // Series read as they are live even while the timeline is scrubbed.
    const readLive = new Set<string>();
    data.series.forEach((frame) => {
      // A frame with fewer than two fields has no series unless its one field
      // is a number: a query that matched nothing has no fields, and a time
      // column alone has no value. A single value field with no time column
      // (a Reduce transformation's output) is a series. Node status reads it,
      // so node tooltip metrics, which read this map, do too (#626).
      if (frame.fields.length < 2 && frame.fields[0]?.type !== FieldType.number) {
        return;
      }
      const frameFailed = isFailedFrame(frame, failed);
      try {
        // The frame's time axis, found once for all its series (#707).
        const time = getTimeField(frame, memo);
        // Wide frames carry one bindable series per value field (#260).
        for (const { name, field } of getValueSeries(frame, data.series)) {
          const fieldValues = field.values as Array<number | null | undefined>;
          // While scrubbed, a series reads the sample at the selected time on
          // its frame's time axis. One with no time axis has no history: it
          // reads its live value at every moment, as node status does. That is
          // a table with no time column (#676), and a single value field, which
          // getTimeField would hand back as its own time axis (#626, #665).
          const times = scrubbing ? seriesTimes(frame, field, time) : undefined;
          // The time to read the series at, or null to read it as it is live.
          const at = times ? effectiveScrub : null;
          // Live, the series is read in time order: its last sample is the
          // latest, whichever way the rows run (#722).
          const liveValues = at !== null ? fieldValues : inTimeOrder(frame, field, memo, time);
          const resolvedValue =
            at !== null ? valueAtTime(times, fieldValues, at, memo) : aggregateFieldValues(liveValues, mode);
          // Preserve missing extra metrics as undefined (n/a), while keeping
          // genuine zero and signed readings (#370, #373).
          const rawValue =
            at !== null
              ? sampleAtTime(times, fieldValues, at, { memo })
              : aggregateFieldValues(liveValues, mode, { preserveNegative: true });
          const signedValue = at !== null ? sampleAtTime(times, fieldValues, at, { strict: true, memo }) : rawValue;
          // Duplicate display names (#204): keep the FIRST series' value. The
          // query dropdown de-duplicates by first occurrence (buildQueryOptions)
          // and node status resolution takes the first match, so a last-wins
          // overwrite here silently resolved a different series than the one
          // the user picked. TODO: true disambiguation needs a stable
          // frame/field id in the stored link config, not just a display name.
          if (!values.has(name)) {
            values.set(name, resolvedValue);
            rawValues.set(name, rawValue);
            signedLinkValues.set(name, signedValue);
            seriesValues.set(name, liveValues);
            if (at === null) {
              readLive.add(name);
            }
            if (anyReading(fieldValues)) {
              withData.add(name);
            }
            if (frameFailed) {
              failedNames.add(name);
            }
          }
        }
      } catch (e) {
        console.warn('Network Weathermap: Error while attempting to access query data.', e);
      }
    });
    // preserveNegative picks the map it stands in for: rawFrameMap (tooltip
    // metrics) or dataFrameMap (status).
    const valueWithMode = (
      name: string,
      override: ValueMappingMode | undefined,
      preserveNegative: boolean
    ): number | undefined => {
      const series = seriesValues.get(name);
      if (!isValueMappingMode(override) || (scrubbing && !readLive.has(name)) || !series) {
        return preserveNegative ? rawValues.get(name) : values.get(name);
      }
      return preserveNegative
        ? aggregateFieldValues(series, override, { preserveNegative: true })
        : aggregateFieldValues(series, override);
    };
    // Every Value Display Mode has a value exactly when the series has a real
    // sample, so the raw reading answers for all of them.
    const hasReading: HasReading = (name, strict, evenIfFailed) =>
      (evenIfFailed === true || !failedNames.has(name)) &&
      (strict ? signedLinkValues.get(name) : rawValues.get(name)) !== undefined;
    return {
      dataFrameMap: values,
      rawFrameMap: rawValues,
      signedFrameMap: signedLinkValues,
      valueWithMode,
      seriesWithData: withData,
      hasReading,
      failedSeries: failedNames as ReadonlySet<string>,
    };
  }, [data, linkValueMappingMode, useTimeline, effectiveScrub]);

  // The series the map is bound to, and whether any of them has a reading
  // (#569), for the no-data notice: link sides, their second readings (#532),
  // bandwidth and status, link and node tooltip metrics, and node status, with
  // template variables resolved as the panel resolves them. Worked out when the
  // map, the data or the resolved template variables (variablesKey, #566)
  // change, not on every render: hovering renders the panel on each mouse
  // move. A variable change can come with the same options, data and
  // replaceVariables function. `names` is the list itself, for the last-seen
  // times below.
  const boundSeries = useMemo(() => {
    const resolve = (s: string): string => resolveTemplate(replaceVariables, s);
    const bound = new Set<string>();
    const bind = (name: unknown) => {
      if (typeof name === 'string' && name !== '') {
        bound.add(resolve(name));
      }
    };
    wm?.links?.forEach((l) => {
      // Optional reads: partial saved links (#392) may lack a side.
      (['A', 'Z'] as const).forEach((side) => {
        bind(l?.sides?.[side]?.query);
        bind(l?.sides?.[side]?.secondaryQuery);
        bind(l?.sides?.[side]?.bandwidthQuery);
      });
      bind(l?.statusQuery);
      l?.tooltipMetrics?.forEach((m) => {
        bind(m?.queryA);
        bind(m?.queryZ);
      });
    });
    wm?.nodes?.forEach((n) => {
      bind(n?.statusQuery);
      n?.tooltipMetrics?.forEach((m) => bind(m?.query));
    });
    return {
      expected: bound.size > 0,
      withData: Array.from(bound).some((name) => seriesWithData.has(name)),
      names: bound as ReadonlySet<string>,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- replaceVariables can resolve anew with the same identity (#566)
  }, [wm, seriesWithData, replaceVariables, variablesKey]);

  // Missing data (#568): what node status needs besides the node and the
  // data, shared by the drawn nodes, their accessible names and the legend.
  // On a map saved before the option, Unknown while its queries return
  // nothing at all, else Down (drawnMissingData, #722).
  const panelMissing = drawnMissingData(
    wm?.settings?.missingData,
    boundSeries.expected && returnedNothing(data.series ?? [])
  );
  const statusOptions = useMemo<StatusOptions>(
    () => ({ missingData: panelMissing, failedRefIds: failedRefIds(data) }),
    [panelMissing, data]
  );

  // Whether anything on the map can be drawn as unknown. Maps that show
  // missing data as Down (every map saved before the option) do none of the
  // work below.
  const canBeUnknown = useMemo(
    () =>
      panelMissing === 'unknown' ||
      Boolean(wm?.links?.some((l) => l?.missingData === 'unknown')) ||
      Boolean(wm?.nodes?.some((n) => n?.missingData === 'unknown')),
    [panelMissing, wm]
  );

  // The tooltip of an unknown link or node says since when there has been no
  // data (#568). The moment shown is the scrubbed time, or the range's end.
  const momentShown = useTimeline && effectiveScrub !== null ? effectiveScrub : timeToMs;
  const sampleTimes = useMemo(
    () =>
      canBeUnknown ? realSampleTimes(data.series, momentShown, timeAxisMemo(data)) : new Map<string, SampleTimes>(),
    [canBeUnknown, data, momentShown]
  );
  // The latest real sample of each binding in any response so far, so a data
  // source that goes down while the map is open still says since when. Read
  // once per data snapshot (a refresh may reuse the series list, #707).
  //
  // A time is carried over to the next snapshot only for a series that can
  // still be asked about (#722): one in that snapshot, one the map is bound
  // to (boundSeries; a bound series that stopped reporting is the one the
  // time is kept for), or one the open tooltip is about, which may be of the
  // map as it was before an edit or a variable change. The tooltip asks for
  // nothing else: the status and side series of the link or node it is on
  // (noDataSince), each bound when it opened. Before, a time was kept for
  // good for every series name ever seen, and the list grew without end on a
  // dashboard whose series names change. The hover state is declared here
  // because it is read here.
  const [hoveredLink, setHoveredLink] = useState(null as unknown as HoveredLink);
  const [hoveredNode, setHoveredNode] = useState(null as unknown as HoveredNode);
  // readFrom is the data update the times were last read from. It is in a
  // WeakSet so that the times don't keep it in memory: while nothing can be
  // unknown the times are not brought up to date, and a plain reference to
  // the update drawn when the option was changed stayed until the panel
  // unmounted (#722). Held weakly, the update is still known for as long as
  // it is the panel's data, so when the option comes back on the times are
  // read again only if the data is new. Reading them again from the same
  // update, in the middle of a run of edits, dropped the times of whatever
  // was unbound at that moment: "No data since 14:32" was lost after Missing
  // data was set to Down, a link unbound, and both put back.
  //
  // The times are kept in one object for as long as the panel is mounted,
  // and brought up to date in it once the render that read new data is
  // drawn (#722): a render with new data works the times out and goes on
  // with them. They were state set in that render, and React ran the whole
  // panel again for it, on every refresh of a map that can show Unknown.
  const [seenSoFar] = useState<{ readFrom: WeakSet<object>; times: Map<string, number> }>(() => ({
    readFrom: new WeakSet(),
    times: new Map(),
  }));
  let lastSeen = seenSoFar;
  if (canBeUnknown && !seenSoFar.readFrom.has(data)) {
    const now = realSampleTimes(data.series, Infinity, timeAxisMemo(data));
    const inTooltip: unknown[] = [
      hoveredLink?.link?.statusQuery,
      hoveredLink?.link?.sides?.A?.query,
      hoveredLink?.link?.sides?.Z?.query,
      hoveredNode?.node?.statusQuery,
    ];
    const times = new Map<string, number>();
    seenSoFar.times.forEach((seen, name) => {
      if (now.has(name) || boundSeries.names.has(name) || inTooltip.includes(name)) {
        times.set(name, seen);
      }
    });
    now.forEach(({ last }, name) => {
      if (last !== undefined && last > (times.get(name) ?? -Infinity)) {
        times.set(name, last);
      }
    });
    lastSeen = { readFrom: new WeakSet([data]), times };
  }
  // Before the browser paints and before anything can render the panel
  // again, so the next render finds this data read.
  useLayoutEffect(() => {
    seenSoFar.readFrom = lastSeen.readFrom;
    seenSoFar.times = lastSeen.times;
  });
  // What the tooltip of an unknown link or node says about one binding: since
  // when it has had no data, or, for a series that came back with samples of
  // which none is a reading (text that is no status word, NaN), what it holds.
  const noDataSince = (name: string | undefined): string => {
    const now = name ? sampleTimes.get(name) : undefined;
    let last = now?.last;
    const seen = name ? lastSeen.times.get(name) : undefined;
    if (last === undefined && seen !== undefined && seen >= timeFromMs && seen <= momentShown) {
      last = seen;
    }
    if (last === undefined && now?.other !== undefined && name !== undefined && !failedSeries.has(name)) {
      return unrecognizedText(now.other);
    }
    const day = (ms: number) => dateTimeFormat(ms, { timeZone, format: 'YYYY-MM-DD' });
    return noDataText(last, now?.next, (ms) =>
      dateTimeFormat(ms, { timeZone, format: day(ms) === day(momentShown) ? 'HH:mm' : 'YYYY-MM-DD HH:mm' })
    );
  };

  // The selection keeps only nodes that still exist (#576), so a node
  // removed and later restored (an undo, a reload) is not selected again.
  // State that follows the options, set while rendering: React runs the
  // panel again for it, only when a selected node has gone.
  if (wm && selectedNodeIds.length > 0) {
    const kept = selectedNodeIds.filter((id) => wm.nodes.some((n) => n.id === id));
    if (kept.length !== selectedNodeIds.length) {
      setSelectedNodeIds(kept);
    }
  }

  // Whether a node's status is unknown (#568), for its tooltip and the
  // legend. Worked out only where asked: for the node under the pointer, and
  // for the legend only when it is on.
  const nodeScrub = useTimeline ? effectiveScrub : null;
  // With the data snapshot's time-axis memo, so scrubbing works each time
  // axis out once (#707).
  const nodeStatusOptions = { ...statusOptions, memo: timeAxisMemo(data) };
  const nodeIsUnknown = (node: DrawnNode) =>
    canBeUnknown && nodeStatus(node, data.series, nodeScrub, nodeStatusOptions).state === 'unknown';

  // The drawn links: built again when the options, data, nodes or resolved
  // values (and which of them have a reading, #568) change, or a waypoint
  // drag's preview does, in the render that draws them. Each drawn link
  // addresses its ends by index into `nodes`, so links and nodes are always
  // of the same render: links of an old node list drawn against a new one
  // point one node off after a removed node, and past the end of the list
  // for the last node, which crashed the panel on Remove Node. A template
  // variable change rebuilds the nodes above, so it rebuilds the links too.
  // The zones' status roll-up (src/zones.ts) caches its answers per `links`
  // array, so it relies on this rebuild happening on every data, timeline
  // scrub, options and node change: keep those in the list below.
  //
  // Values only in that list, no function made in a render (#722): React
  // keeps the list for the next render, and a function made in a render
  // keeps that render's whole scope alive, so each render held the one
  // before and every data update stayed in memory (45 MB a refresh on a
  // 500-node map). hasReading comes from the same memo as the value maps, so
  // a new dataFrameMap stands for it.
  const wpPreviewed = wpPreview && wpPreview.on === optionsEpoch ? wpPreview : null;
  const links = useMemo(
    (): DrawnLink[] => {
      if (!wm) {
        return [];
      }
      // A waypoint drag's preview is built as the saved links are, with
      // what has a reading: without it a series with no reading read n/a
      // on every link while a waypoint was dragged, not as Missing Data
      // Shows As says.
      const shown = wpPreviewed
        ? wm.links.map((l) => (l.id === wpPreviewed.linkId ? { ...l, waypoints: wpPreviewed.wps } : l))
        : wm.links;
      return generateDrawnLinks(shown, dataFrameMap, signedFrameMap, valueWithMode, hasReading);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above: the values the links are built from, and no function
    [options, data, nodes, dataFrameMap, signedFrameMap, wpPreviewed]
  );

  const zoom = (e: WheelEvent) => {
    // Use the dominant scroll axis so macOS Shift+scroll (which the OS remaps to
    // horizontal/deltaX) and trackpad gestures still zoom reliably.
    const scroll = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (scroll === 0) {
      return;
    }
    const delta = scroll > 0 ? 1 : -1;

    if (!isEditMode) {
      if (viewZoomPanEnabled) {
        // Viewer-local zoom (#306): consume the wheel event (the panel is an
        // interactive canvas here, not a page-scroll region) and keep the
        // delta out of the saved options.
        e.preventDefault();
        setViewZoomDelta((prev) => prev + delta);
        return;
      }
      // Without the opt-in, view mode zooms only via Shift+wheel, and only
      // for this viewer: it never writes the dashboard.
      if (e.shiftKey) {
        setViewZoomDelta((prev) => prev + delta);
      }
      return;
    }

    onOptionsChange({
      weathermap: {
        ...wm,
        settings: {
          ...wm.settings,
          panel: { ...wm.settings.panel, zoomScale: wm.settings.panel.zoomScale + delta },
        },
      },
    });
  };

  // The wheel listener is attached natively and non-passively: React roots
  // register wheel passively, so preventDefault() from the JSX onWheel prop
  // cannot reliably stop the dashboard page from scrolling while zooming.
  const zoomHandlerRef = useRef(zoom);
  useLayoutEffect(() => {
    zoomHandlerRef.current = zoom;
  });
  const svgElRef = useRef<SVGSVGElement | null>(null);
  // Kept for the panel's lifetime, so not a closure: one made in this render
  // would keep the first render's data update alive (#722).
  const nativeWheel = useCallsLatest(zoomHandlerRef);
  const setSvgRef = (el: SVGSVGElement | null) => {
    if (svgElRef.current === el) {
      return;
    }
    if (svgElRef.current) {
      svgElRef.current.removeEventListener('wheel', nativeWheel);
    }
    svgElRef.current = el;
    if (el) {
      el.addEventListener('wheel', nativeWheel, { passive: false });
    }
  };

  // Expose this panel's SVG to the Export editor while in panel edit mode, so
  // ExportForm gets the element from this ref instead of searching the global
  // document by id. Runs after every render: registering is a Map set, and it
  // keeps the entry pointing at the element actually mounted right now.
  const exportSvgId = wm && isEditMode ? wm.id : undefined;
  useEffect(() => {
    const el = svgElRef.current;
    if (!exportSvgId || !el) {
      return;
    }
    registerExportSvg(exportSvgId, el);
    return () => unregisterExportSvg(exportSvgId, el);
  });

  const [isDragging, setDragging] = useState(false);
  // The offset when the current pointer gesture started. Mouse-up persists the
  // offset only if the gesture actually moved the map: a plain click must not
  // write the panel options (it would also save back a locally repaired map).
  const gestureStartOffset = useRef<{ x: number; y: number } | null>(null);

  // The Timeline Slider bar's height (timelineHeight, above).
  const timelineRef = useRef<HTMLDivElement>(null);
  // Measures after every render: whether the bar shows, and how tall it is,
  // depend on the options, the time range and the theme. State is set only
  // when the height changes, so this settles after one extra render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    // In CSS pixels, the pixels the map's height is given in: the bar's box
    // is on screen, and under a scaled ancestor (transform: scale(), zoom) a
    // screen pixel isn't a CSS pixel. Rounded down, so a fraction of a pixel
    // of the map stays under the bar rather than leaving a seam between them;
    // a thousandth of a pixel is allowed for the division's rounding error.
    const bar = timelineRef.current;
    const panel = bar?.parentElement;
    const next = bar && panel ? Math.floor(bar.getBoundingClientRect().height / screenScaleOf(panel).y + 0.001) : 0;
    if (next !== timelineHeight) {
      setTimelineHeight(next);
    }
  });
  const mapHeight = Math.max(0, height2 - timelineHeight);

  const aspectX = wm ? wm.settings.panel.panelSize.width / width2 : 1;
  const aspectY = wm ? wm.settings.panel.panelSize.height / mapHeight : 1;
  const aspectMultiplier = Math.max(aspectX, aspectY);

  const [offset, setOffset] = useState(wm ? wm.settings.panel.offset : { x: 0, y: 0 });

  // Resync the pan offset when the saved options change externally (dashboard
  // reload, editor edit, another session saving). Without this the local state
  // keeps the offset from mount forever. Skipped mid-drag so an incoming
  // update cannot yank the map out from under the user; in edit mode the
  // drag's own mouse-up persists the final offset back into the options.
  // A viewer's local zoom and pan go back to the saved view whenever the saved
  // offset or zoom changes, and when the panel switches between view and edit
  // mode, so an editor always starts from the saved view.
  const savedOffsetX = wm ? wm.settings.panel.offset.x : 0;
  const savedOffsetY = wm ? wm.settings.panel.offset.y : 0;
  const [offsetSyncedTo, setOffsetSyncedTo] = useState({
    x: savedOffsetX,
    y: savedOffsetY,
    zoom: savedZoomScale,
    isEditMode,
  });
  if (
    offsetSyncedTo.x !== savedOffsetX ||
    offsetSyncedTo.y !== savedOffsetY ||
    offsetSyncedTo.zoom !== savedZoomScale ||
    offsetSyncedTo.isEditMode !== isEditMode
  ) {
    setOffsetSyncedTo({ x: savedOffsetX, y: savedOffsetY, zoom: savedZoomScale, isEditMode });
    setViewZoomDelta(0);
    if (!isDragging) {
      setOffset((prev) =>
        prev.x === savedOffsetX && prev.y === savedOffsetY ? prev : { x: savedOffsetX, y: savedOffsetY }
      );
    }
  }

  // The map is drawn in a group moved by mapShift, in map units: it centres
  // the zoomed map on the panel, then pans it. The svg's viewBox shows the
  // map zoomed by mapZoom.
  const mapZoom = Math.pow(1.2, renderedZoomScale);
  const mapUnitsWide = wm ? wm.settings.panel.panelSize.width : 0;
  const mapUnitsHigh = wm ? wm.settings.panel.panelSize.height : 0;
  const mapShift = mapShiftOf({ width: mapUnitsWide, height: mapUnitsHigh }, mapZoom, offset);
  // Where the map is on screen right now (see mapOnScreen). Made in every
  // render, not kept while the map's size, zoom and pan stay the same: kept,
  // it kept the data update of the render that made it (#722).
  const { x: mapShiftX, y: mapShiftY } = mapShift;
  const mapScreen = () =>
    svgElRef.current
      ? mapOnScreen(
          svgElRef.current.getBoundingClientRect(),
          { width: width2, height: mapHeight },
          { width: mapUnitsWide * mapZoom, height: mapUnitsHigh * mapZoom },
          { x: mapShiftX, y: mapShiftY }
        )
      : null;

  const drag = (e: React.MouseEvent<SVGSVGElement, MouseEvent>) => {
    if (e.ctrlKey || e.metaKey || e.buttons === 4 || e.shiftKey || (viewInteractions && e.buttons === 1)) {
      e.nativeEvent.preventDefault();
      // movementX/Y are in screen pixels, as the nodes' drags are.
      const moved = getScaledMousePos({ x: e.nativeEvent.movementX, y: e.nativeEvent.movementY });

      setOffset((prev) => {
        return {
          x: prev.x + moved.x,
          y: prev.y + moved.y,
        };
      });
    }
  };

  // Back to the saved view: double-click, or a double tap.
  const resetViewerView = () => {
    setViewZoomDelta(0);
    setOffset({ x: savedOffsetX, y: savedOffsetY });
  };

  // Touch pan and pinch zoom for viewers, with View Mode Zoom & Pan on
  // (#573). With it off nothing is bound, so a touch scrolls the page as
  // before. The view the gesture has built so far is kept here rather than
  // read from state, which may not have rendered between two touchmoves.
  const touchView = useRef<{ offset: { x: number; y: number }; zoomDelta: number } | null>(null);
  useTouchZoomPan({
    ref: svgElRef,
    enabled: viewInteractions,
    onStep: ({ from, to, scale }) => {
      const svg = svgElRef.current;
      if (!svg) {
        return;
      }
      if (!touchView.current) {
        // A tooltip opened by a tap would be left behind as the map moves.
        setHoveredLink(null as unknown as HoveredLink);
        setHoveredNode(null as unknown as HoveredNode);
      }
      const start = touchView.current ?? { offset, zoomDelta: viewZoomDelta };
      // Zoom levels are powers of 1.2, as with the wheel: spreading the
      // fingers 1.2 times as far apart is one wheel step in.
      const zoomDelta = start.zoomDelta - Math.log(scale) / Math.log(1.2);
      // Map units per CSS pixel of the panel before and after this step, as
      // the mouse drag uses them.
      const before = Math.pow(1.2, savedZoomScale + start.zoomDelta) * aspectMultiplier;
      const after = Math.pow(1.2, savedZoomScale + zoomDelta) * aspectMultiplier;
      // The map is drawn centred in the svg, so measure from its centre: the
      // map point that was under the fingers at `from` ends up under `to`.
      // The fingers are in screen pixels: under a scaled panel each is
      // `scale` screen pixels to a CSS pixel.
      const r = svg.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const scaled = panelScale();
      const next = {
        offset: {
          x: start.offset.x + ((to.x - cx) * after - (from.x - cx) * before) / scaled.x,
          y: start.offset.y + ((to.y - cy) * after - (from.y - cy) * before) / scaled.y,
        },
        zoomDelta,
      };
      touchView.current = next;
      setOffset(next.offset);
      setViewZoomDelta(next.zoomDelta);
    },
    onEnd: () => {
      touchView.current = null;
    },
    onDoubleTap: resetViewerView,
  });

  // The notice over the map is centred at the top, up to about half the
  // map's width. On a narrow panel it can reach the color scale's title at
  // the top left (#668), and a long one, such as a query error, the scale's
  // first labels (#722). There it moves beside them instead: it starts 8 px
  // past the text of the title and the labels it reached and keeps its
  // width, or widens into the room up to 8 px from the panel's far edge.
  // The legends stay where the map puts them: the notice only shows while a
  // query fails or returns nothing, and moving them for it would move the
  // saved map. Only a notice wider than that room is narrowed, never below
  // 160 px, with long words broken to fit. The move is undone if the notice
  // would then cover a scale label it didn't, or grow by more than a line. A
  // notice that already clears the title and the labels keeps its usual
  // layout and no inline style. Measured only when the notice, the scale,
  // where the legend is put or the panel's size change, not on each hover
  // render. Set on the element here, before paint, rather than through
  // state: one pass, with no render to undo.
  const noticeLayout = useRef('');
  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const notice = wrapper?.querySelector<HTMLElement>('[data-testid="weathermap-data-notice"]');
    const title = wrapper?.querySelector<HTMLElement>('[data-testid="color-scale"] > :first-child');
    // The scale's text is its title and its labels. Where the legend is put
    // is in its inline style: a legend moved to fit the panel (#620), or the
    // compact legend where it docks (#545), which can change after the
    // notice was placed.
    const key =
      notice && title?.textContent
        ? JSON.stringify([
            notice.textContent,
            title.parentElement?.textContent,
            width2,
            height2,
            wm?.settings?.scale ?? null,
            title.parentElement?.getAttribute('style') ?? null,
            title.closest('[data-testid="color-scale-stack"]')?.getAttribute('style') ?? null,
          ])
        : '';
    if (key === noticeLayout.current) {
      return;
    }
    noticeLayout.current = key;
    if (!wrapper || !notice) {
      return;
    }
    const placed = ['left', 'right', 'transform', 'maxWidth', 'overflowWrap'] as const;
    const reset = () => placed.forEach((name) => (notice.style[name] = ''));
    // Measured where it usually is, and left there once the scale it moved
    // beside is no longer drawn (#800).
    reset();
    if (!title) {
      return;
    }
    // A label's text, not its row: the rows run the scale's full width.
    const textBox = (el: HTMLElement) => {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(el);
      return typeof range.getBoundingClientRect === 'function'
        ? range.getBoundingClientRect()
        : el.getBoundingClientRect();
    };
    // The boxes are on screen; the notice is placed in the panel's CSS
    // pixels, which a scaled ancestor makes `scale` screen pixels each.
    const scale = screenScaleOf(wrapper);
    // A length on screen in CSS pixels, without the float noise the division
    // leaves (90.00000000000001 would round up a whole pixel).
    const css = (length: number) => Math.round((length / scale.x) * 1000) / 1000;
    const text = textBox(title);
    const at = notice.getBoundingClientRect();
    const covers = (box: DOMRect, label: DOMRect) =>
      label.top < box.bottom && label.bottom > box.top && label.left < box.right && label.right > box.left;
    const labels = Array.from(wrapper.querySelectorAll<HTMLElement>('[data-testid="scale-item"] > :last-child')).map(
      textBox
    );
    const meets =
      text.top < at.bottom &&
      text.bottom > at.top &&
      text.left < at.right + NOTICE_TITLE_GAP * scale.x &&
      text.right > at.left - NOTICE_TITLE_GAP * scale.x;
    // The scale's labels it covers where it is: a notice clear of the title
    // can still cover the first of them (#722).
    const covered = labels.filter((label) => covers(at, label));
    if (!meets && covered.length === 0) {
      return;
    }
    // Beside the title and those labels, on whichever side of the notice they
    // are: from their text to the panel's far edge.
    const beside = meets ? [text, ...covered] : covered;
    const from = { left: Math.min(...beside.map((b) => b.left)), right: Math.max(...beside.map((b) => b.right)) };
    const panel = wrapper.getBoundingClientRect();
    const onLeft = from.left + from.right <= at.left + at.right;
    const offset = Math.ceil(css(onLeft ? from.right - panel.left : panel.right - from.left) + NOTICE_TITLE_GAP);
    const room = Math.floor(css(panel.width) - offset - NOTICE_EDGE_GAP);
    // Too little room to read. A notice already narrower than 160 px only
    // needs its own width.
    if (room < Math.min(NOTICE_MIN_WIDTH, Math.ceil(css(at.width)))) {
      return;
    }
    notice.style.left = onLeft ? `${offset}px` : 'auto';
    notice.style.right = onLeft ? 'auto' : `${offset}px`;
    notice.style.transform = 'none';
    notice.style.maxWidth = `${room}px`;
    // A word longer than the room, such as a URL in a query error, breaks to
    // fit. Text that fits breaks where it did.
    notice.style.overflowWrap = 'anywhere';
    // Narrowed, it is taller. Keep the move only if it covers no scale label
    // the notice didn't cover before and grew by at most about a line;
    // otherwise it would trade the title for the labels under it, or for
    // more of the map.
    const moved = notice.getBoundingClientRect();
    const style = notice.ownerDocument.defaultView?.getComputedStyle(notice);
    const px = (value?: string) => (value?.endsWith('px') ? parseFloat(value) : NaN);
    const line = px(style?.lineHeight) || px(style?.fontSize) * 1.5 || NOTICE_LINE;
    if (
      (moved.bottom - at.bottom) / scale.y > line * 1.5 ||
      labels.some((label) => covers(moved, label) && !covers(at, label))
    ) {
      reset();
    }
  });

  // VIA-chain data resolution: return a copy of `link` whose given side
  // carries `src`'s data (everything except the per-segment labelOffset and
  // anchor). The rendered DrawnLink state objects must never be mutated —
  // hover and render both resolve chain data on the fly, and an in-place
  // write here would permanently rewrite the segment's own side data (#201).
  const withSideData = (link: DrawnLink, side: 'A' | 'Z', src: LinkSide): DrawnLink => {
    const merged = { ...link.sides[side] } as unknown as Record<string, unknown>;
    const source = src as unknown as Record<string, unknown>;
    for (let key in source) {
      if (key !== 'labelOffset' && key !== 'anchor') {
        merged[key] = source[key];
      }
    }
    return { ...link, sides: { ...link.sides, [side]: merged as unknown as LinkSide } };
  };

  // Whether the hovered link's tooltip draws a graph, known before the
  // tooltip is first measured. Keyed on the link's queries, not on the
  // hovered object, which is new on every pointer move.
  const hoveredQueryA = hoveredLink?.link.sides.A.query;
  const hoveredQueryZ = hoveredLink?.link.sides.Z.query;
  const linkTooltipHasGraph = useMemo(
    () => getLinkGraphSeries(data.series, hoveredQueryA, hoveredQueryZ).length > 0,
    [data, hoveredQueryA, hoveredQueryZ]
  );
  const linkDismissTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelLinkDismiss = () => clearTimeout(linkDismissTimer.current);
  // Bound, not a closure made here: this cleanup is kept until the panel
  // unmounts, and a closure would keep the first render's data update (#722).
  useEffect(() => clearTimer.bind(null, linkDismissTimer), []);

  const handleLinkHover = (d: DrawnLink, side: 'A' | 'Z', e: React.MouseEvent<SVGElement>) => {
    if (e.shiftKey) {
      return;
    }
    openLinkTooltip(d, side, e.clientX, e.clientY);
  };

  // Opens the link tooltip at a point in client coordinates: the cursor on
  // hover, the link itself on keyboard focus. On a link through VIA nodes the
  // tooltip shows the whole chain: the A data and the start node come from its
  // first link, the Z data and the end node from its last, so the header names
  // the chain's real ends, not a hidden VIA (#627).
  const openLinkTooltip = (d: DrawnLink, side: 'A' | 'Z', clientX: number, clientY: number) => {
    // The nodes each side's reading comes from, which the tooltip names (#596).
    const ends = { A: d.source, Z: d.target };
    // The link editor resolves the same segments to name the sides (#697).
    const own = d;
    const chain = chainEndLinks(
      links,
      own,
      (l) => [l.source, l.target] as const,
      (n) => !!tempNodes[n.index]?.isConnection
    );
    if (!chain.A) {
      warnMissingConnection(own.source, 'input');
    } else if (chain.A !== own) {
      d = { ...withSideData(d, 'A', chain.A.sides.A), source: chain.A.source };
      ends.A = chain.A.source;
    }
    if (!chain.Z) {
      warnMissingConnection(own.target, 'output');
    } else if (chain.Z !== own) {
      d = { ...withSideData(d, 'Z', chain.Z.sides.Z), target: chain.Z.target };
      ends.Z = chain.Z.target;
    }
    // A chain is named by its first link (#557), as the screen reader names it.
    if (chain.A && chain.A !== own) {
      d = { ...d, name: chain.A.name };
    }

    let mouseX = clientX;
    let mouseY = clientY;
    if (wrapperRef.current) {
      // The tooltip is placed in the panel's CSS pixels; the pointer is on
      // screen.
      const rect = wrapperRef.current.getBoundingClientRect();
      const scaled = panelScale();
      mouseX = (clientX - rect.left) / scaled.x;
      mouseY = (clientY - rect.top) / scaled.y;
    }
    cancelLinkDismiss();
    setHoveredLink({ link: d, side, mouseX, mouseY, ends });
  };

  const handleLinkHoverLoss = (e: React.MouseEvent<SVGElement>) => {
    if (e.shiftKey) {
      return;
    }
    const tooltip = linkTooltipRef.current;
    if (tooltip && e.relatedTarget instanceof window.Node && tooltip.contains(e.relatedTarget)) {
      return;
    }
    // Give the pointer time to cross the gap between the link and its chart.
    if (tooltip && linkTooltipHasGraph && e.relatedTarget instanceof Element) {
      cancelLinkDismiss();
      linkDismissTimer.current = setTimeout(() => setHoveredLink(null as unknown as HoveredLink), 250);
      return;
    }
    setHoveredLink(null as unknown as HoveredLink);
  };

  // The pointer leaving the tooltip itself, which takes the pointer when it
  // has a chart (#450). Shift keeps a tooltip open here as it does on the
  // link, so a frozen tooltip survives the pointer crossing its chart.
  const handleLinkTooltipLeave = (e: React.MouseEvent<HTMLElement>) => {
    if (e.shiftKey) {
      return;
    }
    setHoveredLink(null as unknown as HoveredLink);
  };

  // Hover highlight (#179): when enabled, hovering a link keeps its whole VIA
  // chain at full opacity and fades every other link and value label.
  const hoverChain =
    wm?.settings?.link?.hoverHighlight && hoveredLink ? resolveLinkChain(wm.links, hoveredLink.link.id) : null;
  const hoverFade = (d: DrawnLink) => (hoverChain && !hoverChain.has(d.id) ? 0.12 : 1);
  // An idle backup link (#557) is muted, on top of any hover fade.
  const linkOpacity = (d: DrawnLink) => hoverFade(d) * (d.backupActive === false ? IDLE_BACKUP_OPACITY : 1);
  // Value pills only take the hover fade: an idle backup's line, arrows and
  // dots say it is idle, and its readings stay at full contrast to be read.
  const valueLabelOpacity = hoverFade;

  // Zoom-dependent labels (#179): hide value labels once zoomed out past the
  // configured number of wheel steps.
  const labelHideZoom = wm?.settings?.link?.labelHideZoom ?? 0;
  // Layer visibility (#269) folds into the same switch rather than adding a
  // second one, so the two reasons a value label can be hidden stay in one
  // place. Port labels have no zoom rule, so they read the layer directly.
  const hideValueLabels =
    (labelHideZoom > 0 && renderedZoomScale >= labelHideZoom) || !isLayerVisible(wm, 'valueLabels');
  const showPortLabels = isLayerVisible(wm, 'portLabels');

  // Hiding a layer removes hover surfaces from under the cursor, and an element
  // that disappears mid-hover never fires its mouseout — which would strand an
  // open tooltip with no way to dismiss it. Drop any hover state whenever the
  // layer settings change (#269). Compared during render rather than in an
  // effect, so the stale tooltip is never painted for a frame.
  const layersKey = JSON.stringify(wm?.settings?.layers ?? {});
  const [renderedLayersKey, setRenderedLayersKey] = useState(layersKey);
  if (layersKey !== renderedLayersKey) {
    setRenderedLayersKey(layersKey);
    setHoveredLink(null as unknown as HoveredLink);
  }

  // Show Scale Legend (#800): off, the color legend has no blocks, so none of
  // its forms (the full legend, the stack, the compact bar) is drawn, and with
  // no element to measure the other legends and the zone labels don't keep
  // clear of it. Only a saved false hides it.
  const scaleLegendOn = wm?.settings?.scale?.showLegend !== false;
  // Legend blocks for the scale profiles drawn links use (#469), in profile
  // order. Empty on every map without profiles in use.
  const profilesInUse = new Set(links.map((l) => scaleForLink(scales, l).key));
  const profileLegends = scaleLegendOn
    ? Array.from(scales.byId.values()).filter((sc) => sc.showLegend && profilesInUse.has(sc.key))
    : [];
  // The default scale's block shows while a drawn link uses it, and on any
  // map whose links use no profile (links or not), exactly as before. When
  // every link is on a profile, its thresholds color nothing, so it would only
  // contradict the blocks that do (#588).
  const showDefaultLegend = scaleLegendOn && (profilesInUse.size === 0 || profilesInUse.has(undefined));
  // The blocks of the full legend's stack (worked out only with profiles in
  // use), each with what ColorScale is given. A block with nothing to show,
  // no band and no title, draws nothing (#722), and with no block to draw
  // there is no stack: an empty one would still be laid over the map, for the
  // other legends to keep clear of.
  const stackBlocks =
    wm && profileLegends.length > 0
      ? [
          ...(showDefaultLegend
            ? [{ id: 'default', block: { thresholds: wm.scale, settings: legendSettings(wm.settings) } }]
            : []),
          ...profileLegends.map((scale) => ({
            id: `profile ${scale.key}`,
            block: { thresholds: scale.thresholds, settings: wm.settings, scale: legendScale(scale) },
          })),
        ].filter(({ block }) => {
          const { title, bands } = legendBlockOf(block);
          return legendBlockShows(title, bands);
        })
      : [];
  const legendTop = safeCssNumber(wm?.settings?.scale?.position?.y, 0);
  const legendLeft = safeCssNumber(wm?.settings?.scale?.position?.x, 0);
  // The stack's backing: the panel background color, so links and labels
  // under the legend don't cross its text. An image background keeps its
  // color part.
  // A transparent or half-transparent panel color is blended over the theme
  // background, so the backing really hides what is under it.
  const panelBackground = wm?.settings?.panel?.backgroundColor ?? '';
  const legendBacking = opaqueOver(
    safeCssColor(
      panelBackground.startsWith('image') ? panelBackground.split('|', 3)[1] : panelBackground,
      theme.colors.background.primary
    ),
    theme.colors.background.primary
  );
  // The stack is fitted into the panel and its bottom fade (data-more-below,
  // a cue that overlay scrollbars don't give) is set on the DOM after each
  // commit and on scroll, never through React state: a state update here
  // would render the whole panel twice for every hover, drag or pan.
  const legendStackRef = useRef<HTMLDivElement>(null);
  // The corner timestamp, one of the overlays the stack keeps clear of.
  const timestampRef = useRef<HTMLElement | null>(null);
  // Marks the stack's edge fades (markScrollFade). Bound, not a closure made
  // here, so the stack's scroll handler doesn't keep the first render's data
  // update alive (#722).
  const markLegendFade = useBound(markScrollFade, legendStackRef);
  // Fitted with the corner timestamp and the animation legend under it,
  // where the legend placement below puts them.
  const fitStack = (animationLegend: LegendBox | undefined, timestamp: LegendBox | undefined) => {
    const stack = legendStackRef.current;
    const panel = wrapperRef.current;
    if (stack && panel) {
      fitLegendStack(
        stack,
        panel,
        legendTop,
        legendLeft,
        LEGEND_GAP,
        [timestamp, animationLegend],
        screenScaleOf(panel)
      );
    }
  };
  // How far a label's second reading is dimmed (#470), from the map's own
  // label colors: as far as it keeps 4.5:1 against the pill.
  const secondOpacity = secondReadingOpacity(
    wm?.settings?.link?.label?.font ?? '',
    wm?.settings?.link?.label?.background ?? '',
    wm?.settings?.panel?.backgroundColor ?? '',
    theme.colors.background.primary
  );

  // VIA-chain data collection for rendering (#201): a segment leaving a
  // connection node displays the incoming link's A-side data. Resolved once
  // per render into copies — the drawn-links state itself is never mutated.
  // Multi-VIA chains show the origin link's data on every segment regardless
  // of segment order in the links array. A backup's role reads the same
  // walk (setBackupRoles).
  const resolvedLinks = links.map((d) => {
    const inputs = viaInputs(d, links, (n) => !!tempNodes[n.index]?.isConnection);
    if (inputs === null) {
      return d;
    }
    if (inputs.length === 1) {
      return withSideData(d, 'A', inputs[0].sides.A);
    }
    warnMissingConnection(d.source, 'input');
    return d;
  });

  // Link labels never sit inside their own node's box (#476): nodes are
  // painted over links, so a label there is hidden. A label that already
  // clears its node keeps its position, so maps without the problem don't
  // change. Each node's boxes are measured once per render.
  const nodeBoxCache = new Map<number, Box[]>();
  // The node as drawn: while it is dragged with the grid on, MapNode and its
  // links (getMultiLinkPosition) snap it to the grid.
  const atDrawnPosition = (d: DrawnNode): DrawnNode =>
    wm.settings.panel.grid.enabled && isNodeDragged(d)
      ? {
          ...d,
          x: nearestMultiple(d.x, wm.settings.panel.grid.size),
          y: nearestMultiple(d.y, wm.settings.panel.grid.size),
        }
      : d;
  const boxesOf = (n: DrawnNode): Box[] => {
    let boxes = nodeBoxCache.get(n.index);
    if (!boxes) {
      boxes = nodeDrawnBoxes(atDrawnPosition(tempNodes[n.index] ?? n), wm);
      nodeBoxCache.set(n.index, boxes);
    }
    return boxes;
  };
  // Every node's boxes, in node order, and a grid of them (#722): a label is
  // checked against the nodes near it, not every node of the map. The boxes
  // the grid gives are those of the whole list a label can meet, in the same
  // order, so what is worked out from them is unchanged.
  const nodeBoxGrid: { boxes: Box[] | null; index: BoxIndex | null } = { boxes: null, index: null };
  const nodeBoxesNear = (query: Box): Box[] => {
    if (!nodeBoxGrid.boxes || !nodeBoxGrid.index) {
      nodeBoxGrid.boxes = tempNodes.flatMap((n) => boxesOf(n));
      nodeBoxGrid.index = boxIndex(nodeBoxGrid.boxes);
    }
    const boxes = nodeBoxGrid.boxes;
    return nodeBoxGrid.index.near(query).map((k) => boxes[k]);
  };
  // A pill's width for keeping clear: of its text with every digit as wide
  // as a 0, so a refresh that changes the digits, not how many there are,
  // moves nothing; never narrower than it is drawn.
  const steadyPillWidth = (text: string, fs: number) =>
    Math.max(measureText(text, fs).width, measureText(text.replace(/[0-9]/g, '0'), fs).width) + fs * 1.5;
  // Where a value label sits, as a fraction of the way from `start` (its
  // node's end) to `end`: `fraction`, moved further along the link only as
  // far as it takes to clear `node`, and never past `maxFraction`. Its pill
  // is taken as wide as the clearance step takes it (steadyPillWidth): one
  // pushed off its node stays where it is when only its digits change.
  const valueLabelFraction = (
    node: DrawnNode,
    start: Position,
    end: Position,
    fraction: number,
    text: string,
    maxFraction: number,
    grown?: GrownValueLabel
  ): number => {
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length === 0) {
      return fraction;
    }
    const fs = grown?.fs ?? wm.settings.fontSizing.link;
    const pad = grown?.pad ?? 0;
    const dir = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
    const from = fraction * length;
    const t = clearOfBoxes(
      start,
      dir,
      from,
      { hw: steadyPillWidth(text, fs) / 2 + pad, hh: fs + pad },
      grown?.boxes ?? boxesOf(node),
      Math.max(fraction, maxFraction) * length
    );
    return t === from ? fraction : t / length;
  };
  // The same on a polyline (#625), in percent of the path's length, with
  // `path` running from the label's node. The label moves along the path,
  // round a bend if it has to: its pill is drawn level wherever it sits, so
  // unlike a port label it does not turn with the path. A label already
  // clear of the node keeps its percent exactly, so it is drawn where it was.
  const polylineValueLabelPercent = (
    node: DrawnNode,
    path: Position[],
    percent: number,
    text: string,
    maxPercent: number,
    grown?: GrownValueLabel
  ): number => {
    const length = pathTotalLength(path);
    if (length === 0) {
      return percent;
    }
    const fs = grown?.fs ?? wm.settings.fontSizing.link;
    const pad = grown?.pad ?? 0;
    const half = { hw: steadyPillWidth(text, fs) / 2 + pad, hh: fs + pad };
    const nodeBoxes = grown?.boxes ?? boxesOf(node);
    const from = (percent / 100) * length;
    let t = from;
    for (let i = 1, start = 0; i < path.length; i++) {
      const len = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
      if (len > 0 && t <= start + len) {
        const dir = { x: (path[i].x - path[i - 1].x) / len, y: (path[i].y - path[i - 1].y) / len };
        const at = t - start;
        const clear = clearOfBoxes(path[i - 1], dir, at, half, nodeBoxes, Infinity);
        if (clear === at) {
          break;
        }
        if (clear <= len) {
          t = start + clear;
          break;
        }
        // Clear only past the bend: carry on from it along the next piece.
        t = start + len;
      }
      start += len;
    }
    t = Math.min(t, Math.max(from, (Math.max(percent, maxPercent) / 100) * length));
    return t === from ? percent : (100 * t) / length;
  };
  // Distance along a straight link at which a port label clears its node. The
  // label is drawn as the renderer draws it: text rotated by `angle` degrees,
  // its baseline `textY` px across the link from its point. A label already
  // moved off the link (portLabelDistance) is checked where it really is.
  const portLabelDistance = (
    node: DrawnNode,
    start: Position,
    dir: Position,
    dist: number,
    text: string,
    angle: number,
    textY: number,
    maxDist: number
  ) => {
    const fs = wm.settings.fontSizing.link;
    const cos = Math.cos((angle * Math.PI) / 180);
    const sin = Math.sin((angle * Math.PI) / 180);
    // About 1 em tall, the glyphs' middle 0.3 em above the baseline.
    const half = { hw: measureText(text, fs).width / 2 + 1, hh: fs / 2, u: { x: cos, y: sin } };
    const across = textY - 0.3 * fs;
    const origin = { x: start.x - across * sin, y: start.y + across * cos };
    const t = clearOfBoxes(origin, dir, dist, half, boxesOf(node), maxDist);
    if (t === dist) {
      return dist;
    }
    // Keep the new spot only if all of the text is clear of every node. With
    // no room on the link it would run under the far node, or a node the link
    // passes beneath: it would lose the end of its name or read as that
    // node's port. Leave it where it was.
    const at = { x: origin.x + dir.x * t, y: origin.y + dir.y * t };
    return labelHitsBoxes(at, half, nodeBoxesNear(labelReach(at, half))) ? dist : t;
  };
  // The same on a polyline (#618), with `path` running from the label's node
  // and `dist` measured along it. The label moves along the straight piece
  // of the path it is on, and only as far as all of its text stays on that
  // piece: never round a bend. Its text runs along the A-to-Z path, turned to
  // stay upright, and a turned Z label has its baseline mirrored, so `isZ`
  // says the path runs backwards from Z.
  const polylinePortLabelDistance = (
    node: DrawnNode,
    path: Position[],
    dist: number,
    text: string,
    textY: number,
    isZ: boolean
  ) => {
    for (let i = 1, from = 0; i < path.length; i++) {
      const len = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
      if (len > 0 && dist <= from + len) {
        const dir = { x: (path[i].x - path[i - 1].x) / len, y: (path[i].y - path[i - 1].y) / len };
        const raw = (Math.atan2(isZ ? -dir.y : dir.y, isZ ? -dir.x : dir.x) * 180) / Math.PI;
        const flipped = raw > 90 || raw < -90;
        const halfWidth = measureText(text, wm.settings.fontSizing.link).width / 2 + 1;
        const t = portLabelDistance(
          node,
          path[i - 1],
          dir,
          dist - from,
          text,
          flipped ? raw + 180 : raw,
          isZ && flipped ? -textY : textY,
          len - halfWidth
        );
        return from + t;
      }
      from += len;
    }
    return dist;
  };

  // A link drawn through VIA points, or bent through waypoints (#722). A
  // value label is laid out a set way along its link. On such a link the
  // arrowheads are on one piece of it, which may be short, and the piece a
  // label is on may start at a VIA point or a bend, with no node to keep the
  // label off: where it is laid out can be on the link's own arrowhead, or on
  // the point between its arrowheads where its two colours meet. The pill is
  // opaque, and hides which way the traffic runs and where each side's colour
  // ends. A label laid out on them is laid out back along its piece, toward
  // its own end of the link, at the nearest spot clear of them, when that
  // piece has one that is clear of every node, of every other value label
  // where that is laid out, and of every other link's line and arrowhead: it
  // never goes round a bend or past a VIA point for it, never under a node,
  // and never from its own arrowhead onto something else. With no such spot
  // it stays where it is. So does a label that is on another value label
  // where it is laid out (which of the two moves, and where, is the
  // clearance step's to say, as it was), every label that is not on its
  // arrowheads, and every label of a straight link between two nodes: that
  // is drawn as it always was, its labels where Label Offset puts them.
  //
  // So is a link with a Label Offset that is not from 0 to 100, every piece
  // of it. The editor's slider stops at 100; dashboard JSON can hold any
  // number, and one over 100 lays a label out in the other label's half of
  // the link, or past the end of a straight piece. There the clearance step
  // moves labels a long way, into the room this would have given another
  // label, and a label ends on a node or on its arrowheads that was clear
  // of both.
  //
  // Worked out once for every label, in link order, A before Z, so a label
  // keeps clear of where an earlier one went.
  type LaidOutSide = { path: Position[]; whole: number; along: number; text: string };
  const laidOutOn = (d: DrawnLink, side: 'A' | 'Z'): LaidOutSide => {
    const bent = d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : undefined;
    const text = `${d.sides[side].currentText}`;
    if (side === 'A') {
      const node = tempNodes[d.source.index] ?? d.source;
      const pct = (tempNodes[d.target.index].isConnection ? 1 : 0.5) * d.sides.A.labelOffset;
      return bent
        ? { path: bent, whole: 100, along: polylineValueLabelPercent(node, bent, pct, text, 50), text }
        : {
            path: [d.lineStartA, d.lineStartZ],
            whole: 1,
            along: valueLabelFraction(node, d.lineStartA, d.lineStartZ, pct / 100, text, 0.5),
            text,
          };
    }
    const node = tempNodes[d.target.index] ?? d.target;
    const pct = 0.5 * d.sides.Z.labelOffset;
    const back = bent ? [...bent].reverse() : undefined;
    return back
      ? { path: back, whole: 100, along: polylineValueLabelPercent(node, back, pct, text, 50), text }
      : {
          path: [d.lineStartZ, d.lineStartA],
          whole: 1,
          along: valueLabelFraction(node, d.lineStartZ, d.lineStartA, pct / 100, text, 0.5),
          text,
        };
  };
  // The pill as the clearance step takes it: as drawn, border included,
  // every digit as wide as a 0.
  const steadyPillHalf = (text: string, fs: number): LabelHalf => ({
    hw: steadyPillWidth(text, fs) / 2 + 1,
    hh: fs + 1,
  });
  const pillCorners = (at: Position, half: LabelHalf): Position[] => [
    { x: at.x - half.hw, y: at.y - half.hh },
    { x: at.x + half.hw, y: at.y - half.hh },
    { x: at.x + half.hw, y: at.y + half.hh },
    { x: at.x - half.hw, y: at.y + half.hh },
  ];
  // Whether a link is drawn through VIA points or bent through waypoints,
  // and ends in arrowheads of its own.
  const routedToArrowheads = (d: DrawnLink): boolean => {
    const target = tempNodes[d.target.index];
    return (
      ((d.pathPoints !== undefined && d.pathPoints.length > 2) ||
        tempNodes[d.source.index]?.isConnection === true ||
        target?.isConnection === true) &&
      // A link that ends at a VIA point has no arrowheads, and one to itself is not drawn.
      !!target &&
      !target.isConnection &&
      d.nodes[0].id !== d.nodes[1].id
    );
  };
  // The part of the map the panel shows at its saved zoom and pan, in map
  // units: a label that moves stays inside it. Not the view's own pan or
  // zoom, so looking around a map never moves its labels. (Here, ahead of
  // the clearance step it is for: spotOffOwnArrowheads asks for it while
  // the collision solver's labels are laid out.)
  const clearanceRegion = (): Box => {
    const zoom = Math.pow(1.2, savedZoomScale);
    const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const shift = mapShiftOf(
      { width: mapUnitsWide, height: mapUnitsHigh },
      zoom,
      finite(wm.settings.panel.offset?.x) && finite(wm.settings.panel.offset?.y)
        ? wm.settings.panel.offset
        : { x: 0, y: 0 }
    );
    return { x1: -shift.x, y1: -shift.y, x2: mapUnitsWide * zoom - shift.x, y2: mapUnitsHigh * zoom - shift.y };
  };
  // Where a label laid out on its own arrowheads has room behind them on its
  // piece, clear of them and of every node, and no further out of what the
  // panel shows than where it is laid out: null when it is not on them, or
  // has no such room.
  const spotOffOwnArrowheads = (
    d: DrawnLink,
    { path, whole, along, text }: LaidOutSide
  ): { to: number; home: Position; spot: Position; half: LabelHalf } | null => {
    const fs = wm.settings.fontSizing.link;
    const length = pathTotalLength(path);
    if (!(length > 0) || !(fs > 0) || !Number.isFinite(fs) || !Number.isFinite(along)) {
      return null;
    }
    const at = (Math.min(whole, Math.max(0, along)) / whole) * length;
    const home = pointAtPathLength(path, at);
    const half = steadyPillHalf(text, fs);
    const pill = pillCorners(home, half);
    // The arrowheads' own outlines, and the line between their tips, a unit either side of it.
    const marks: Position[][] = [[d.arrowCenterA, d.arrowPolygonA.p1, d.arrowPolygonA.p2]];
    if (!d.singleDirection) {
      marks.push([d.arrowCenterZ, d.arrowPolygonZ.p1, d.arrowPolygonZ.p2]);
      const [p, q] = [d.arrowCenterA, d.arrowCenterZ];
      const apart = Math.hypot(q.x - p.x, q.y - p.y);
      if (apart > 0) {
        const n = { x: -(q.y - p.y) / apart, y: (q.x - p.x) / apart };
        marks.push([
          { x: p.x + n.x, y: p.y + n.y },
          { x: q.x + n.x, y: q.y + n.y },
          { x: q.x - n.x, y: q.y - n.y },
          { x: p.x - n.x, y: p.y - n.y },
        ]);
      }
    }
    if (!marks.every((m) => m.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))) {
      return null;
    }
    const boxes = marks.map((m) => ({
      x1: Math.min(...m.map((p) => p.x)),
      y1: Math.min(...m.map((p) => p.y)),
      x2: Math.max(...m.map((p) => p.x)),
      y2: Math.max(...m.map((p) => p.y)),
    }));
    // On one of them as a label is on another link's arrowhead
    // (labelClearance.ts): looked at closely only where their boxes meet.
    const near = (b: Box) =>
      home.x - half.hw < b.x2 && home.x + half.hw > b.x1 && home.y - half.hh < b.y2 && home.y + half.hh > b.y1;
    if (!marks.some((m, k) => near(boxes[k]) && overlapDepth(pill, m) > CLEAR_TOUCH)) {
      return null;
    }
    // The straight piece of the path the label is on, and how far back along
    // it the label may go: never round the bend, or past the VIA point.
    let from = 0;
    let dir: Position | null = null;
    for (let i = 1; i < path.length; i++) {
      const len = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
      if (len > 0 && at <= from + len) {
        dir = { x: (path[i - 1].x - path[i].x) / len, y: (path[i - 1].y - path[i].y) / len };
        break;
      }
      from += len;
    }
    const room = at - from;
    if (!dir || !(room > 0)) {
      return null;
    }
    // As far off them as a label is moved off its node (#476).
    const back = clearOfBoxes(home, dir, 0, half, boxes, room);
    const spot = { x: home.x + dir.x * back, y: home.y + dir.y * back };
    const offNodes = { hw: half.hw + 2, hh: half.hh + 2 };
    if (
      !(back > 0) ||
      labelHitsBoxes(spot, half, boxes) ||
      labelHitsBoxes(spot, offNodes, nodeBoxesNear(labelReach(spot, offNodes)))
    ) {
      return null;
    }
    // By the edge of what the panel shows (clearanceRegion) the spot may be
    // partly out of view, where the label is whole as laid out: it is taken
    // only if the label is cut off no more there, on each side of the view.
    const region = clearanceRegion();
    const pastEdges = (p: Position) => [
      region.x1 - (p.x - half.hw),
      p.x + half.hw - region.x2,
      region.y1 - (p.y - half.hh),
      p.y + half.hh - region.y2,
    ];
    const laidOutPast = pastEdges(home);
    if (pastEdges(spot).some((past, side) => past > Math.max(0, laidOutPast[side]) + 1e-9)) {
      return null;
    }
    return { to: (whole * (at - back)) / length, home, spot, half };
  };
  // How far along its path each label that moves is laid out instead.
  type MovedOffArrowheads = Map<DrawnLink, Partial<Record<'A' | 'Z', number>>>;
  const offArrowheadsCache: { moved: MovedOffArrowheads | null } = { moved: null };
  const movedOffOwnArrowheads = (): MovedOffArrowheads => {
    if (offArrowheadsCache.moved) {
      return offArrowheadsCache.moved;
    }
    const moved: MovedOffArrowheads = new Map();
    offArrowheadsCache.moved = moved;
    const fs = wm.settings.fontSizing.link;
    const shown = (d: DrawnLink, side: 'A' | 'Z') =>
      !hideValueLabels &&
      d.presentation?.valueLabels !== false &&
      d.nodes[0].id !== d.nodes[1].id &&
      (side === 'A' || (!tempNodes[d.target.index].isConnection && !d.singleDirection));
    const sides = resolvedLinks.flatMap((d) =>
      (['A', 'Z'] as const).filter((side) => shown(d, side)).map((side) => ({ d, side }))
    );
    // The links with a label whose Label Offset is not from 0 to 100, and
    // the other pieces of each through its VIA points: none of their labels moves.
    const asSaved = new Set<DrawnLink>();
    const viaOf = (d: DrawnLink) => [d.source.index, d.target.index].filter((n) => tempNodes[n]?.isConnection === true);
    const piecesAt = new Map<number, DrawnLink[]>();
    resolvedLinks.forEach((d) => viaOf(d).forEach((n) => piecesAt.set(n, [...(piecesAt.get(n) ?? []), d])));
    const keepAsSaved = (d: DrawnLink) => {
      if (!asSaved.has(d)) {
        asSaved.add(d);
        viaOf(d).forEach((n) => piecesAt.get(n)!.forEach(keepAsSaved));
      }
    };
    sides.forEach(({ d, side }) => {
      const offset = d.sides[side].labelOffset;
      if (!(offset >= 0 && offset <= 100)) {
        keepAsSaved(d);
      }
    });
    // Where each label of a link that can have one on its arrowheads is laid out, worked out once.
    const laidOut = new Map<number, LaidOutSide>();
    const wanted = sides.flatMap(({ d, side }, k) => {
      if (!routedToArrowheads(d) || asSaved.has(d)) {
        return [];
      }
      const laid = laidOutOn(d, side);
      laidOut.set(k, laid);
      const spot = spotOffOwnArrowheads(d, laid);
      return spot ? [{ k, d, side, ...spot }] : [];
    });
    if (wanted.length === 0) {
      return moved;
    }
    // Every value label's pill where it is laid out, then where it went. A
    // straight link's is laid out a fraction of the way along its line, and
    // a Label Offset over 100 can make that more than all of it: the label
    // is then drawn past the line's end, and that is where it is in the way.
    // On a bent path it stops at the end.
    const pills = sides.map(({ d, side }, k): Box => {
      const { path, whole, along, text } = laidOut.get(k) ?? laidOutOn(d, side);
      const at =
        whole === 1
          ? { x: path[0].x + (path[1].x - path[0].x) * along, y: path[0].y + (path[1].y - path[0].y) * along }
          : pointAtPathLength(path, (Math.min(whole, Math.max(0, along)) / whole) * pathTotalLength(path));
      return labelReach(at, steadyPillHalf(text, fs));
    });
    // Every link's lines and arrowheads, as outlines, each in its box.
    const ink: Array<{ d: DrawnLink; outline: Position[]; box: Box }> = [];
    const outlined = (d: DrawnLink, outline: Position[]) => {
      if (outline.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) {
        const [xs, ys] = [outline.map((p) => p.x), outline.map((p) => p.y)];
        ink.push({
          d,
          outline,
          box: { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) },
        });
      }
    };
    const lines = (d: DrawnLink, points: Position[], width: number) => {
      for (let i = 1; i < points.length; i++) {
        const [p, q] = [points[i - 1], points[i]];
        const len = Math.hypot(q.x - p.x, q.y - p.y);
        if (len > 0 && width > 0) {
          const n = { x: ((-(q.y - p.y) / len) * width) / 2, y: (((q.x - p.x) / len) * width) / 2 };
          outlined(d, [
            { x: p.x + n.x, y: p.y + n.y },
            { x: q.x + n.x, y: q.y + n.y },
            { x: q.x - n.x, y: q.y - n.y },
            { x: p.x - n.x, y: p.y - n.y },
          ]);
        }
      }
    };
    resolvedLinks.forEach((d) => {
      if (d.nodes[0].id === d.nodes[1].id) {
        return;
      }
      lines(
        d,
        d.pathPointsA ?? [d.lineStartA, d.lineEndA],
        getLinkStroke(d.sides.A.currentValue, d.sides.A.bandwidth, d.stroke)
      );
      if (tempNodes[d.target.index]?.isConnection) {
        return;
      }
      outlined(d, [d.arrowCenterA, d.arrowPolygonA.p1, d.arrowPolygonA.p2]);
      if (!d.singleDirection) {
        lines(
          d,
          d.pathPointsZ ?? [d.lineStartZ, d.lineEndZ],
          getLinkStroke(d.sides.Z.currentValue, d.sides.Z.bandwidth, d.stroke)
        );
        outlined(d, [d.arrowCenterZ, d.arrowPolygonZ.p1, d.arrowPolygonZ.p2]);
      }
    });
    // The pieces of one link through VIA points meet at them: a label by a
    // VIA point is on its own link there, whichever piece that is.
    const meetsAt = (o: DrawnLink, n: number) =>
      tempNodes[n]?.isConnection === true && (o.source.index === n || o.target.index === n);
    const ownLink = (d: DrawnLink, o: DrawnLink) => o === d || meetsAt(o, d.source.index) || meetsAt(o, d.target.index);
    const meet = (a: Box, b: Box) =>
      Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > CLEAR_TOUCH &&
      Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > CLEAR_TOUCH;
    for (const w of wanted) {
      // On another label where it is laid out, it is the clearance step's
      // to move, as it always was: which of the two goes, and where.
      const box = labelReach(w.spot, w.half);
      if (pills.some((pill, k) => k !== w.k && (meet(box, pill) || meet(pills[w.k], pill)))) {
        continue;
      }
      const there = pillCorners(w.spot, w.half);
      const onAnother = ink.some(
        (o) => meet(box, o.box) && !ownLink(w.d, o.d) && overlapDepth(there, o.outline) > CLEAR_TOUCH
      );
      if (onAnother) {
        continue;
      }
      pills[w.k] = box;
      moved.set(w.d, { ...moved.get(w.d), [w.side]: w.to });
    }
    return moved;
  };
  // How far along its path a label is laid out: `along`, where it is laid
  // out before this, or back off its own arrowheads.
  const offOwnArrowheads = (d: DrawnLink, side: 'A' | 'Z', along: number): number =>
    movedOffOwnArrowheads().get(d)?.[side] ?? along;

  // Label collision avoidance (#179): opt-in greedy pass that nudges value
  // labels along their own link until they stop overlapping each other.
  let collisionOffsets: Map<string, number> | null = null;
  if (wm?.settings?.link?.labelCollision && !hideValueLabels) {
    const placements: LabelPlacement[] = [];
    const fs = wm.settings.fontSizing.link;
    for (const d of resolvedLinks) {
      // A link whose value labels are off (#268) has none to move.
      if (d.nodes[0].id === d.nodes[1].id || d.presentation?.valueLabels === false) {
        continue;
      }
      // Polyline links (#332) slide their labels along the drawn path. The
      // path must be oriented the way the RENDER measures each label: the A
      // label percent counts from the A node (forward path), the Z label
      // percent counts from the Z node (reversed path) — otherwise the
      // collision solver evaluates boxes at the mirror-image position and
      // resolves overlaps that don't exist while missing real ones.
      // Each label's segment starts at its own node, as the render measures
      // it. The label starts where it clears that node (#476; on a polyline,
      // #625) and the solver never moves it back over the node. Each pill
      // is as wide as the clearance step takes it (steadyPillWidth): two
      // laid out on each other are spread as far apart whatever their digits.
      const pts = d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : undefined;
      const source = tempNodes[d.source.index] ?? d.source;
      const target = tempNodes[d.target.index] ?? d.target;
      const aText = `${d.sides.A.currentText}`;
      const aPct = (tempNodes[d.target.index].isConnection ? 1 : 0.5) * d.sides.A.labelOffset;
      placements.push({
        key: `${d.id}:A`,
        segment: { x1: d.lineStartA.x, y1: d.lineStartA.y, x2: d.lineStartZ.x, y2: d.lineStartZ.y },
        path: pts,
        offsetPercent: pts
          ? offOwnArrowheads(d, 'A', polylineValueLabelPercent(source, pts, aPct, aText, 50))
          : 100 *
            offOwnArrowheads(d, 'A', valueLabelFraction(source, d.lineStartA, d.lineStartZ, aPct / 100, aText, 0.5)),
        width: steadyPillWidth(aText, fs),
        height: fs * 2,
        avoid: boxesOf(source),
      });
      if (!tempNodes[d.target.index].isConnection && !d.singleDirection) {
        const zText = `${d.sides.Z.currentText}`;
        const zPct = 0.5 * d.sides.Z.labelOffset;
        placements.push({
          key: `${d.id}:Z`,
          segment: { x1: d.lineStartZ.x, y1: d.lineStartZ.y, x2: d.lineStartA.x, y2: d.lineStartA.y },
          path: pts ? [...pts].reverse() : undefined,
          offsetPercent: pts
            ? offOwnArrowheads(d, 'Z', polylineValueLabelPercent(target, [...pts].reverse(), zPct, zText, 50))
            : 100 *
              offOwnArrowheads(d, 'Z', valueLabelFraction(target, d.lineStartZ, d.lineStartA, zPct / 100, zText, 0.5)),
          width: steadyPillWidth(zText, fs),
          height: fs * 2,
          avoid: boxesOf(target),
        });
      }
    }
    collisionOffsets = spreadLabels(placements);
  }

  // Where each value label is drawn: measured from its own node along the
  // drawn path (#332), at the collision solver's spot when it has one (that
  // spot already clears the node), otherwise moved off its node (#476, and
  // on a polyline #625), and on a link through VIA points or waypoints back
  // off the link's own arrowheads (offOwnArrowheads).
  // `grown` (#545): where it is drawn at another font size, kept clear of
  // other boxes for its node.
  const valueLabelHome = (d: DrawnLink, side: 'A' | 'Z', grown?: GrownValueLabel): Position => {
    const bent = d.pathPoints && d.pathPoints.length > 2;
    if (side === 'A') {
      const solved = collisionOffsets?.get(`${d.id}:A`);
      const pct = solved ?? (tempNodes[d.target.index].isConnection ? 1 : 0.5) * d.sides.A.labelOffset;
      return bent
        ? pointAtPathPercent(
            d.pathPoints!,
            (solved !== undefined
              ? pct
              : offOwnArrowheads(
                  d,
                  'A',
                  polylineValueLabelPercent(
                    tempNodes[d.source.index] ?? d.source,
                    d.pathPoints!,
                    pct,
                    `${d.sides.A.currentText}`,
                    50,
                    grown
                  )
                )) / 100
          )
        : getPercentPoint(
            d.lineStartZ,
            d.lineStartA,
            solved !== undefined
              ? pct / 100
              : offOwnArrowheads(
                  d,
                  'A',
                  valueLabelFraction(
                    tempNodes[d.source.index] ?? d.source,
                    d.lineStartA,
                    d.lineStartZ,
                    pct / 100,
                    `${d.sides.A.currentText}`,
                    0.5,
                    grown
                  )
                )
          );
    }
    const solved = collisionOffsets?.get(`${d.id}:Z`);
    const pct = solved ?? 0.5 * d.sides.Z.labelOffset;
    return bent
      ? pointAtPathPercent(
          d.pathPoints!,
          1 -
            (solved !== undefined
              ? pct
              : offOwnArrowheads(
                  d,
                  'Z',
                  polylineValueLabelPercent(
                    tempNodes[d.target.index] ?? d.target,
                    [...d.pathPoints!].reverse(),
                    pct,
                    `${d.sides.Z.currentText}`,
                    50,
                    grown
                  )
                )) /
              100
        )
      : getPercentPoint(
          d.lineStartA,
          d.lineStartZ,
          solved !== undefined
            ? pct / 100
            : offOwnArrowheads(
                d,
                'Z',
                valueLabelFraction(
                  tempNodes[d.target.index] ?? d.target,
                  d.lineStartZ,
                  d.lineStartA,
                  pct / 100,
                  `${d.sides.Z.currentText}`,
                  0.5,
                  grown
                )
              )
        );
  };
  const showsValueLabel = (d: DrawnLink, side: 'A' | 'Z'): boolean =>
    !hideValueLabels &&
    d.presentation?.valueLabels !== false &&
    d.nodes[0].id !== d.nodes[1].id &&
    (side === 'A' || (!tempNodes[d.target.index].isConnection && !d.singleDirection));

  // What link labels keep clear of (labelClearance.ts, #722): every node's
  // box and icon, and every link's lines and arrowheads as laid out. The
  // segments of a VIA chain are one link: a label is never in the way of its
  // own; but for the last look at the port labels, where the others are in
  // its way (lookedOffOwnChain). Built on first use, once per render.
  type PortSpots = Array<{ A?: PortLabelSpot; Z?: PortLabelSpot } | null>;
  // This panel's own entry in labelLayoutCache: the same object for as long as the panel is mounted.
  const [labelLayoutOwner] = useState(() => ({}));
  // A value label for the clearance step: where it is laid out, the
  // direction of its link there, and its pill's half size as the step takes
  // it (steadyPillWidth), which is what the port labels keep clear of: one
  // beside a value label stays where it is when only the digits change.
  interface PillOwner {
    // its link's place in resolvedLinks
    i: number;
    side: 'A' | 'Z';
    home: Position;
    dir: Position;
    hw: number;
    hh: number;
  }
  // One go at the link labels (labelPass): the value labels that moved, by
  // link index; every pill as wide as the step takes it (PillOwner), and
  // whether it moved, in pillLabels' order; the port labels by link index,
  // and the ones the step moved.
  // Nothing in it belongs to one render, so it can be kept for the next.
  interface LabelPass {
    values: Map<number, { A?: Position; Z?: Position }>;
    pills: Box[];
    movedPills: boolean[];
    ports: PortSpots;
    movedPorts: Set<string>;
    // the port labels the step looked for a spot for, moved or not
    sought: Set<string>;
    // where each value label that moved is, in pillLabels' order
    spots: Array<Position | null>;
  }
  const clearanceCache: {
    chains: number[] | null;
    segments: number[] | null;
    obstacles: Obstacle[] | null;
    stepObstacles: Obstacle[] | null;
    pills: { labels: ClearLabel[]; owners: PillOwner[] } | null;
    layout: LabelPass | null;
  } = { chains: null, segments: null, obstacles: null, stepObstacles: null, pills: null, layout: null };
  const linkChains = (): number[] => {
    if (!clearanceCache.chains) {
      const chain = resolvedLinks.map((_, i) => i);
      const top = (i: number): number => (chain[i] === i ? i : (chain[i] = top(chain[i])));
      const atVia = new Map<number, number>();
      resolvedLinks.forEach((d, i) =>
        [d.source.index, d.target.index].forEach((n) => {
          if (tempNodes[n]?.isConnection) {
            const first = atVia.get(n);
            if (first === undefined) {
              atVia.set(n, i);
            } else {
              chain[top(i)] = top(first);
            }
          }
        })
      );
      // Links drawn on one and the same line are one line to a label: on its
      // own link it is on the others too, and no spot along it is clear of them.
      // Each such line is one segment of its chain (linkSegments).
      const onLine = new Map<string, number>();
      const segment = resolvedLinks.map((_, i) => i);
      resolvedLinks.forEach((d, i) => {
        if (d.nodes[0].id === d.nodes[1].id) {
          return;
        }
        const points = (d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : [d.lineStartA, d.lineStartZ]).map(
          (p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`
        );
        const key = (points[0] < points[points.length - 1] ? points : [...points].reverse()).join(' ');
        const first = onLine.get(key);
        if (first === undefined) {
          onLine.set(key, i);
        } else {
          chain[top(i)] = top(first);
          segment[i] = first;
        }
      });
      clearanceCache.chains = chain.map((_, i) => top(i));
      clearanceCache.segments = segment;
    }
    return clearanceCache.chains;
  };
  // The segment of its chain each link is, by link index: of a VIA chain,
  // one segment with any link drawn on one and the same line as it. A port
  // label keeps clear of its chain's other segments as of another link's
  // lines (#722): the next segment past a VIA point runs on another way, and
  // can cross it. It is still read as the chain's label (linkChains).
  const linkSegments = (): number[] => {
    linkChains();
    return clearanceCache.segments!;
  };
  const clearanceObstacles = (): Obstacle[] => {
    if (!clearanceCache.obstacles) {
      const chains = linkChains();
      const segments = linkSegments();
      const out: Obstacle[] = tempNodes.flatMap((n) =>
        boxesOf(n).map((b): Obstacle => ({ kind: 'node', shape: boxShape(b) }))
      );
      resolvedLinks.forEach((d, i) => {
        if (d.nodes[0].id === d.nodes[1].id) {
          return;
        }
        const push = (o: Obstacle | null) => o && out.push(o);
        lineObstacles(
          d.pathPointsA ?? [d.lineStartA, d.lineEndA],
          getLinkStroke(d.sides.A.currentValue, d.sides.A.bandwidth, d.stroke),
          chains[i],
          segments[i]
        ).forEach(push);
        if (tempNodes[d.target.index]?.isConnection) {
          return;
        }
        push(arrowObstacle(d.arrowCenterA, d.arrowPolygonA.p1, d.arrowPolygonA.p2, chains[i], segments[i]));
        if (!d.singleDirection) {
          lineObstacles(
            d.pathPointsZ ?? [d.lineStartZ, d.lineEndZ],
            getLinkStroke(d.sides.Z.currentValue, d.sides.Z.bandwidth, d.stroke),
            chains[i],
            segments[i]
          ).forEach(push);
          push(arrowObstacle(d.arrowCenterZ, d.arrowPolygonZ.p1, d.arrowPolygonZ.p2, chains[i], segments[i]));
        }
      });
      clearanceCache.obstacles = out;
    }
    return clearanceCache.obstacles;
  };
  // How far a pill slides from where it is laid out: further and it would no
  // longer be read where its side of the link is looked for.
  const MAX_PILL_SLIDE = 120;
  // How far across a pushed pill's centre may be from its line and still be
  // read as its link's (#722, labelClearance.ts `near`): a pill's height
  // between it and the edge of the line. `across`: half the pill across the
  // line; `hh`: half its height.
  const pillNear = (across: number, stroke: number, hh: number) =>
    across + (Number.isFinite(stroke) ? stroke : 0) / 2 + 2 * hh;
  // The value labels as the clearance step takes them (labelClearance.ts,
  // #722): one under a node, on another pill, on another link's arrowhead or
  // on a parallel neighbour's line slides along its own link, or steps
  // sideways no further than beside its own line, to the nearest clear spot.
  // Every other label keeps the spot it is laid out at. Pills go first, in
  // link order, A before Z; they take a spot clear of the port labels where
  // those start, when there is one, and the port labels then keep clear of
  // them (#480). Built on first use, once per render.
  const pillLabels = (): { labels: ClearLabel[]; owners: PillOwner[] } => {
    if (clearanceCache.pills) {
      return clearanceCache.pills;
    }
    const none = { labels: [], owners: [] };
    const fs = wm.settings.fontSizing.link;
    if (hideValueLabels || !Number.isFinite(fs) || !(fs > 0)) {
      return (clearanceCache.pills = none);
    }
    const chains = linkChains();
    const labels: ClearLabel[] = [];
    const owners: PillOwner[] = [];
    resolvedLinks.forEach((d, i) =>
      (['A', 'Z'] as const)
        .filter((side) => showsValueLabel(d, side))
        .forEach((side) => {
          const path = d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : [d.lineStartA, d.lineStartZ];
          const length = pathTotalLength(path);
          const home = valueLabelHome(d, side);
          if (!(length > 0) || !Number.isFinite(home.x) || !Number.isFinite(home.y)) {
            return;
          }
          const at = pathFractionOf(path, home) * length;
          const dir = directionAtPathLength(path, at);
          const hw = steadyPillWidth(`${d.sides[side].currentText}`, fs) / 2 + 1;
          const hh = fs + 1;
          // Its own half of the link, short of its own arrowhead when there is room.
          const alongLink = hw * Math.abs(dir.x) + hh * Math.abs(dir.y);
          const acrossLink = hw * Math.abs(dir.y) + hh * Math.abs(dir.x);
          const halfLength = pathTotalLength(
            side === 'A' ? (d.pathPointsA ?? [d.lineStartA, d.lineEndA]) : (d.pathPointsZ ?? [d.lineStartZ, d.lineEndZ])
          );
          const drawnTo = tempNodes[d.target.index]?.isConnection ? halfLength : Math.max(0, halfLength - alongLink);
          const [lo, hi] = side === 'A' ? [0, drawnTo] : [length - drawnTo, length];
          const [farLo, farHi] = side === 'A' ? [0, halfLength] : [length - halfLength, length];
          const stroke = getLinkStroke(d.sides[side].currentValue, d.sides[side].bandwidth, d.stroke);
          const beside = Math.ceil(acrossLink + (Number.isFinite(stroke) ? stroke : 0) / 2 + CLEAR_GAP);
          // A link too short to hold the pill is under its own nodes: with no
          // clear spot nearer, the pill may sit beside the node it ends at.
          const short = drawnTo < 2 * alongLink;
          const nodeAcross = short
            ? Math.max(
                0,
                ...boxesOf(
                  side === 'A' ? (tempNodes[d.source.index] ?? d.source) : (tempNodes[d.target.index] ?? d.target)
                ).map((b) => ((b.x2 - b.x1) * Math.abs(dir.y) + (b.y2 - b.y1) * Math.abs(dir.x)) / 2)
              )
            : 0;
          labels.push({
            kind: 'value',
            link: chains[i],
            hw,
            hh,
            ux: 1,
            uy: 0,
            path,
            at,
            lo: Math.max(lo, at - MAX_PILL_SLIDE),
            hi: Math.min(hi, at + MAX_PILL_SLIDE),
            far: [Math.max(farLo, at - MAX_PILL_SLIDE), Math.min(farHi, at + MAX_PILL_SLIDE)],
            ...(short ? { farRanges: [[-beside - nodeAcross, beside + nodeAcross]] as Array<[number, number]> } : {}),
            across: 0,
            ranges: [[-beside, beside]],
            near: pillNear(acrossLink, stroke, hh),
          });
          owners.push({ i, side, home, dir, hw, hh });
        })
    );
    return (clearanceCache.pills = { labels, owners });
  };
  // Where each value label is drawn: where it is laid out, unless it has to
  // move to be clear (#722).
  const linkIndexCache: { of: Map<DrawnLink, number> | null } = { of: null };
  const valueLabelPoint = (d: DrawnLink, side: 'A' | 'Z'): Position => {
    const moved = labelLayout().values;
    if (moved.size === 0) {
      return valueLabelHome(d, side);
    }
    const i = (linkIndexCache.of ??= new Map(resolvedLinks.map((link, k) => [link, k]))).get(d);
    return (i === undefined ? undefined : moved.get(i)?.[side]) ?? valueLabelHome(d, side);
  };

  // Every value label's pill where it is drawn, border included, for the ✕
  // badges, the type markers, the zone labels and the legends to keep clear
  // of. As wide as the clearance step takes it (steadyPillWidth), never
  // narrower than it is drawn: a refresh that changes only the digits moves
  // none of them (#722). Built on first use, once per render.
  const valuePillCache: { pills: Box[] | null } = { pills: null };
  const valueLabelPills = (): Box[] => {
    if (!valuePillCache.pills) {
      const fs = wm.settings.fontSizing.link;
      valuePillCache.pills = resolvedLinks.flatMap((d) =>
        (['A', 'Z'] as const)
          .filter((side) => showsValueLabel(d, side))
          .map((side) => {
            const p = valueLabelPoint(d, side);
            const hw = steadyPillWidth(`${d.sides[side].currentText}`, fs) / 2 + 1;
            return { x1: p.x - hw, y1: p.y - fs - 1, x2: p.x + hw, y2: p.y + fs + 1 };
          })
      );
    }
    return valuePillCache.pills;
  };
  // The pills near a box, in the same order (#722).
  const pillIndexCache: { of: Box[] | null; index: BoxIndex | null } = { of: null, index: null };
  const valueLabelPillsNear = (query: Box): Box[] => {
    const pills = valueLabelPills();
    if (pillIndexCache.of !== pills || !pillIndexCache.index) {
      pillIndexCache.of = pills;
      pillIndexCache.index = boxIndex(pills);
    }
    return pillIndexCache.index.near(query).map((k) => pills[k]);
  };

  // Where a down link's static ✕ badges go (#273). They belong at a quarter,
  // half and three quarters of the drawn path, but value labels sit half way
  // along each half by default, under the outer two, so the DOWN pills read
  // "D✕WN". Each badge keeps its spot when nothing is there; otherwise it
  // moves along the path, within its own third, to the nearest spot clear of
  // every value label and node, of the port labels (#722: a badge pushed off
  // a pill toward its node landed on the port label beside it), and of the
  // badges already drawn on other down links (parallel links run only a
  // little apart, so badges at the same spot on each would fuse). Port labels
  // and other links' badges never cost a badge: when no spot in the third
  // clears the port labels, the badge takes the spot it would without them,
  // and when none clears the other badges either, the nearest spot clear of
  // value labels and nodes alone. An outer badge with no such spot is left
  // out; the middle badge always stays, at the midpoint if its third is full.
  // Built up across the links of one render, in drawing order, so
  // downMarkerSpots must only be called from downBadgeSpots, once per link.
  const placedBadges: { boxes: Box[] } = { boxes: [] };
  const downMarkerSpots = (d: DrawnLink, badgeR: number): Array<{ t: number; at: Position }> => {
    const path = d.pathPoints ?? [d.lineStartA, d.lineStartZ];
    const length = pathTotalLength(path);
    const half: LabelHalf = { hw: badgeR + 1, hh: badgeR + 1 };
    // Only boxes near the link can be in the way.
    const reach = half.hw;
    const xs = path.map((p) => p.x);
    const ys = path.map((p) => p.y);
    const [minX, maxX] = [Math.min(...xs) - reach, Math.max(...xs) + reach];
    const [minY, maxY] = [Math.min(...ys) - reach, Math.max(...ys) + reach];
    const near = (b: Box) => b.x1 < maxX && b.x2 > minX && b.y1 < maxY && b.y2 > minY;
    // Looked up in grids of each kind of box (#722), in the same order.
    const around = { x1: minX, y1: minY, x2: maxX, y2: maxY };
    const labelsAndNodes = [...valueLabelPillsNear(around), ...nodeBoxesNear(around)].filter(near);
    const ports = showPortLabels ? portLabelBoxesNear(around).filter(near) : [];
    const otherBadges = placedBadges.boxes.filter(near);
    const clearOfLabelsAndNodes = (p: Position) => !labelHitsBoxes(p, half, labelsAndNodes);
    const clearOfBadges = (p: Position) => clearOfLabelsAndNodes(p) && !labelHitsBoxes(p, half, otherBadges);
    const clearOfPorts = (p: Position) => clearOfLabelsAndNodes(p) && !labelHitsBoxes(p, half, ports);
    const clearOfAll = (p: Position) => clearOfPorts(p) && !labelHitsBoxes(p, half, otherBadges);
    // The nearest spot to `home` within [lo, hi] that `clear` accepts.
    const nearestClear = (home: number, lo: number, hi: number, clear: (p: Position) => boolean) => {
      for (let step = 0; home - step >= lo || home + step <= hi; step++) {
        for (const dist of step === 0 ? [home] : [home + step, home - step]) {
          if (dist < lo || dist > hi) {
            continue;
          }
          const at = pointAtPathLength(path, dist);
          if (clear(at)) {
            return at;
          }
        }
      }
      return undefined;
    };
    const spots: Array<{ t: number; at: Position }> = [];
    [0.25, 0.5, 0.75].forEach((t, i) => {
      if (!(length > 0)) {
        return;
      }
      const lo = (i / 3) * length;
      const hi = ((i + 1) / 3) * length;
      const home = t * length;
      const at =
        nearestClear(home, lo, hi, clearOfAll) ??
        nearestClear(home, lo, hi, clearOfPorts) ??
        nearestClear(home, lo, hi, clearOfBadges) ??
        nearestClear(home, lo, hi, clearOfLabelsAndNodes);
      if (at) {
        spots.push({ t, at });
      }
    });
    if (!spots.some(({ t }) => t === 0.5)) {
      spots.push({ t: 0.5, at: pointAtPathPercent(path, 0.5) });
      spots.sort((a, b) => a.t - b.t);
    }
    spots.forEach(({ at }) =>
      placedBadges.boxes.push({ x1: at.x - half.hw, y1: at.y - half.hh, x2: at.x + half.hw, y2: at.y + half.hh })
    );
    return spots;
  };

  // A down link's static ✕ badges (#273), at the spots downMarkerSpots picks.
  // Badge styling (not a plain red glyph): the utilization scale also ends in
  // red, so a red ✕ read as "95-100%". A neutral disc with a down-colored ring
  // and a theme-contrast ✕ stays unambiguous next to any line color.
  // `viewOnly` draws them hidden, for Export SVG to show (see below).
  const downBadgeRadius = (d: DrawnLink) => Math.max(6, d.stroke);
  const downBadges = (d: DrawnLink, key: string, viewOnly = false) => {
    const downColor = d.statusDownColor || '#d32f2f';
    const { badgeR, spots } = downBadgeSpots().get(key) ?? { badgeR: downBadgeRadius(d), spots: [] };
    return (
      <g key={key} pointerEvents="none" {...(viewOnly ? { display: 'none', [VIEW_ONLY]: 'down-badges' } : {})}>
        {spots.map(({ t, at: mPos }) => {
          const mx = mPos.x;
          const my = mPos.y;
          return (
            <g key={t} data-testid={viewOnly ? undefined : 'link-down-marker'}>
              <circle
                cx={mx}
                cy={my}
                r={badgeR}
                fill={theme.colors.background.primary}
                stroke={downColor}
                strokeWidth={1.5}
              />
              <text
                x={mx}
                y={my}
                textAnchor="middle"
                dominantBaseline="central"
                alignmentBaseline="central"
                fontSize={`${badgeR * 1.2}px`}
                fontWeight="bold"
                fill={theme.colors.text.primary}
              >
                ✕
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  // A degraded link's ! badges (#557), at the spots downMarkerSpots picks, in
  // the down badges' style: a disc in the theme's background, a ring in the
  // Degraded Color made to read on it, and a theme-contrast !. `viewOnly`
  // draws them hidden, as for the static ✕ badges.
  const degradedBadges = (d: DrawnLink, key: string, viewOnly = false) => {
    const ring = readableOn(d.statusDegradedColor || DEGRADED_COLOR, theme.colors.background.primary);
    const { badgeR, spots } = downBadgeSpots().get(key) ?? { badgeR: downBadgeRadius(d), spots: [] };
    return (
      <g key={key} pointerEvents="none" {...(viewOnly ? { display: 'none', [VIEW_ONLY]: 'degraded-badges' } : {})}>
        {spots.map(({ t, at }) => (
          <g key={t} data-testid={viewOnly ? undefined : 'link-degraded-marker'}>
            <circle
              cx={at.x}
              cy={at.y}
              r={badgeR}
              fill={theme.colors.background.primary}
              stroke={ring}
              strokeWidth={1.5}
            />
            <text
              x={at.x}
              y={at.y}
              textAnchor="middle"
              dominantBaseline="central"
              alignmentBaseline="central"
              fontSize={`${badgeR * 1.3}px`}
              fontWeight="bold"
              fill={theme.colors.text.primary}
            >
              {DEGRADED_GLYPH}
            </text>
          </g>
        ))}
      </g>
    );
  };

  // Where each port label is drawn before #480's move: its point on the link,
  // rotation, baseline across the link (as rendered: Z's is mirrored when
  // the labels are turned to stay upright), the direction along the link
  // away from its node, and how far its point can go that way and stay on the
  // drawn line: to the far end of a straight link, or to the next bend of a
  // polyline. Null for a link with no length.
  //
  // One rule for every link (#722): a label is placed along the straight
  // piece of its link that it is on, the piece that leaves its node as a
  // rule, and a piece runs from one bend to the next. A waypoint on the
  // straight line between its neighbours is no bend (pathBends): a link
  // drawn straight through its waypoints is a straight link here, and its
  // labels are where they are with no waypoint. They used to stop at the
  // first waypoint, bend or not, half their width short of it, so on a wide
  // node a label with a waypoint near the node stayed under the node.
  interface PortLabelSpot {
    text: string;
    pos: Position;
    angle: number;
    textY: number;
    along: Position;
    room: number;
  }
  const portLabelSpots = (d: DrawnLink): { A?: PortLabelSpot; Z?: PortLabelSpot } | null => {
    // The link's line from bend to bend.
    const full = d.pathPoints && d.pathPoints.length > 2 ? pathBends(d.pathPoints) : [d.lineStartA, d.lineStartZ];
    const hasBends = full.length > 2;
    const perpOffset = -(d.stroke / 2 + wm.settings.fontSizing.link / 2 + 2);
    // Baseline of each port label across the link; Z's is mirrored when flipped.
    let aTextY = perpOffset - (d.sides.A.portLabelDistance ?? 0);
    let zTextY = perpOffset - (d.sides.Z.portLabelDistance ?? 0);
    const normalize = (raw: number) => {
      const isFlipped = raw > 90 || raw < -90;
      return { angle: isFlipped ? raw + 180 : raw, flipped: isFlipped };
    };
    // Port labels outside parallel links (#557). A port label sits on one
    // side of its line: the A label on the left of the A->Z direction where
    // that runs left to right and on the right where it is turned to stay
    // upright, the Z label always on the left. On a link moved sideways by
    // its Link Offset, with the panel's option on, each label goes to the
    // side the offset moved the link to, the outer side of a parallel pair,
    // so it never lands on the other link. `u` is the A->Z direction where
    // the label is drawn: on a polyline the offset is one translation, so
    // the outer side there is the one the translation points to. Mirroring
    // keeps the text's middle as far from the line as before, on the other
    // side, so Port Label Distance still pushes it away from the line. Off,
    // or with no offset, nothing moves: saved maps keep every label.
    const fs = wm.settings.fontSizing.link;
    const outerSide = (u: Position): number => {
      const o = d.pathOffset;
      if (wm.settings.link.portLabelsOutside !== true || !o) {
        return 0;
      }
      const across = -o.x * u.y + o.y * u.x;
      return Math.abs(across) < 1e-9 ? 0 : Math.sign(across);
    };
    // Whether a label on `natural` side (-1 left, 1 right of A->Z) belongs
    // on the other.
    const crosses = (u: Position, natural: number) => {
      const side = outerSide(u);
      return side !== 0 && side !== natural;
    };
    // The A label's baseline is drawn as is; the Z label's is negated where
    // the text is turned, so its mirror image differs by that sign.
    const placeOutside = (aDir: Position, aFlip: boolean, zDir: Position, zFlip: boolean) => {
      if (crosses(aDir, aFlip ? 1 : -1)) {
        aTextY = -aTextY + 0.6 * fs;
      }
      if (crosses(zDir, -1)) {
        zTextY = -zTextY + (zFlip ? -0.6 : 0.6) * fs;
      }
    };

    let aPosX: number, aPosY: number, zPosX: number, zPosY: number;
    let aAngle: number, zAngle: number, zFlipped: boolean;
    // Unit directions along the link, away from each label's node, and the
    // room each label's point has that way.
    let aAlong: Position, zAlong: Position;
    let aRoom: number, zRoom: number;

    if (hasBends) {
      // Polyline link (#332): each port label sits at an arc
      // distance from its own node, but BOTH rotations come from
      // the forward (A->Z) path direction at that point. Sampling
      // the Z direction on the reversed half-path would flip its
      // normalized angle, silently moving the Z label to the other
      // side of the line than a straight link puts it.
      const fullLen = pathTotalLength(full);
      const lenA = pathTotalLength(d.pathPointsA ?? [d.lineStartA, d.lineEndA]);
      const lenZ = pathTotalLength(d.pathPointsZ ?? [d.lineStartZ, d.lineEndZ]);
      if (lenA === 0 || fullLen === 0) {
        return null;
      }
      const labelDist = Math.min(lenA * 0.25, 30);
      let aDist = Math.max(0, labelDist + ((d.sides.A.portLabelOffset ?? 0) / 100) * lenA);
      let zDist = Math.max(0, labelDist + ((d.sides.Z.portLabelOffset ?? 0) / 100) * (lenZ || lenA));
      // The side each label goes on, from the piece of the path it starts
      // on: clearing its node below slides it along that piece only.
      const aDir0 = directionAtPathLength(full, Math.min(aDist, fullLen));
      const zDir0 = directionAtPathLength(full, Math.max(0, fullLen - zDist));
      placeOutside(
        aDir0,
        normalize(Math.atan2(aDir0.y, aDir0.x) * (180 / Math.PI)).flipped,
        zDir0,
        normalize(Math.atan2(zDir0.y, zDir0.x) * (180 / Math.PI)).flipped
      );
      // Keep each port label out from under its own node, as on a straight
      // link (#476, #618).
      if (d.sides.A.portLabel) {
        const node = tempNodes[d.source.index] ?? d.source;
        aDist = polylinePortLabelDistance(node, full, aDist, d.sides.A.portLabel, aTextY, false);
      }
      if (d.sides.Z.portLabel) {
        const node = tempNodes[d.target.index] ?? d.target;
        zDist = polylinePortLabelDistance(node, [...full].reverse(), zDist, d.sides.Z.portLabel, zTextY, true);
      }
      const aPos = pointAtPathLength(full, aDist);
      const zPos = pointAtPathLength(full, Math.max(0, fullLen - zDist));
      const aDir = directionAtPathLength(full, aDist);
      const zDir = directionAtPathLength(full, Math.max(0, fullLen - zDist));
      aPosX = aPos.x;
      aPosY = aPos.y;
      zPosX = zPos.x;
      zPosY = zPos.y;
      const aNorm = normalize(Math.atan2(aDir.y, aDir.x) * (180 / Math.PI));
      const zNorm = normalize(Math.atan2(zDir.y, zDir.x) * (180 / Math.PI));
      aAngle = aNorm.angle;
      zAngle = zNorm.angle;
      zFlipped = zNorm.flipped;
      aAlong = aDir;
      zAlong = { x: -zDir.x, y: -zDir.y };
      // The bends, as distances along the path: A's label slides toward Z up
      // to the next one, Z's toward A back to the previous one.
      const bends: number[] = [];
      for (let k = 1, acc = 0; k < full.length - 1; k++) {
        acc += Math.hypot(full[k].x - full[k - 1].x, full[k].y - full[k - 1].y);
        bends.push(acc);
      }
      const zAt = Math.max(0, fullLen - zDist);
      aRoom = (bends.find((b) => b >= aDist) ?? fullLen) - aDist;
      zRoom = zAt - ([...bends].reverse().find((b) => b < zAt) ?? 0);
    } else {
      const dx = d.lineEndA.x - d.lineStartA.x;
      const dy = d.lineEndA.y - d.lineStartA.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len === 0) {
        return null;
      }
      const norm = normalize(Math.atan2(dy, dx) * (180 / Math.PI));
      const labelDist = Math.min(len * 0.25, 30);
      placeOutside({ x: dx / len, y: dy / len }, norm.flipped, { x: dx / len, y: dy / len }, norm.flipped);

      // Slide the port label along the link axis (#309): add a signed
      // percentage of the link length to the default distance, clamped
      // so it never lands behind its own endpoint. Unset/0 = default.
      const zdx = d.lineEndZ.x - d.lineStartZ.x;
      const zdy = d.lineEndZ.y - d.lineStartZ.y;
      const zlen = Math.sqrt(zdx * zdx + zdy * zdy);
      let aDist = Math.max(0, labelDist + ((d.sides.A.portLabelOffset ?? 0) / 100) * len);
      let zDist = Math.max(0, labelDist + ((d.sides.Z.portLabelOffset ?? 0) / 100) * (zlen || len));
      // Keep each port label out from under its own node (#476). On
      // a link too short to clear the node within its own half, the
      // label may pass the midpoint rather than stay hidden.
      const fullLen = Math.hypot(d.lineStartZ.x - d.lineStartA.x, d.lineStartZ.y - d.lineStartA.y);
      if (d.sides.A.portLabel) {
        aDist = portLabelDistance(
          tempNodes[d.source.index] ?? d.source,
          d.lineStartA,
          { x: dx / len, y: dy / len },
          aDist,
          d.sides.A.portLabel,
          norm.angle,
          aTextY,
          fullLen
        );
      }
      if (d.sides.Z.portLabel && zlen > 0) {
        zDist = portLabelDistance(
          tempNodes[d.target.index] ?? d.target,
          d.lineStartZ,
          { x: zdx / zlen, y: zdy / zlen },
          zDist,
          d.sides.Z.portLabel,
          norm.angle,
          norm.flipped ? -zTextY : zTextY,
          fullLen
        );
      }

      aPosX = d.lineStartA.x + (dx / len) * aDist;
      aPosY = d.lineStartA.y + (dy / len) * aDist;
      zPosX = zlen > 0 ? d.lineStartZ.x + (zdx / zlen) * zDist : d.lineStartZ.x;
      zPosY = zlen > 0 ? d.lineStartZ.y + (zdy / zlen) * zDist : d.lineStartZ.y;
      aAngle = norm.angle;
      zAngle = norm.angle;
      zFlipped = norm.flipped;
      aAlong = { x: dx / len, y: dy / len };
      zAlong = zlen > 0 ? { x: zdx / zlen, y: zdy / zlen } : { x: -dx / len, y: -dy / len };
      aRoom = fullLen - aDist;
      zRoom = fullLen - zDist;
    }
    // A port label only renders at a real node. On a VIA link, withSideData
    // copies the origin A-side (incl. portLabel) onto every downstream segment
    // for value/color propagation, so without this guard the port label would
    // re-render at each VIA bend.
    return {
      A:
        d.sides.A.portLabel && !tempNodes[d.source.index]?.isConnection
          ? {
              text: d.sides.A.portLabel,
              pos: { x: aPosX, y: aPosY },
              angle: aAngle,
              textY: aTextY,
              along: aAlong,
              room: aRoom,
            }
          : undefined,
      Z:
        d.sides.Z.portLabel && !tempNodes[d.target.index]?.isConnection
          ? {
              text: d.sides.Z.portLabel,
              pos: { x: zPosX, y: zPosY },
              angle: zAngle,
              textY: zFlipped ? -zTextY : zTextY,
              along: zAlong,
              room: zRoom,
            }
          : undefined,
    };
  };

  // The text of a port label drawn at `spot`: its centre and half-sizes. The
  // glyphs are about 1 em tall, their middle 0.3 em above the baseline.
  // `fs`: drawn in another font size (#545).
  const portLabelShape = (spot: PortLabelSpot, fs = wm.settings.fontSizing.link) => {
    const cos = Math.cos((spot.angle * Math.PI) / 180);
    const sin = Math.sin((spot.angle * Math.PI) / 180);
    const half = { hw: measureText(spot.text, fs).width / 2 + 1, hh: fs / 2, u: { x: cos, y: sin } };
    const across = spot.textY - 0.3 * fs;
    return { cos, sin, half, across, center: { x: spot.pos.x - across * sin, y: spot.pos.y + across * cos } };
  };
  const boundsOf = (spot: PortLabelSpot): Box => {
    const { half, center, cos, sin } = portLabelShape(spot);
    const rx = half.hw * Math.abs(cos) + half.hh * Math.abs(sin);
    const ry = half.hw * Math.abs(sin) + half.hh * Math.abs(cos);
    return { x1: center.x - rx, y1: center.y - ry, x2: center.x + rx, y2: center.y + ry };
  };

  // A port label never covers a value label (#480). Both sit near the node,
  // the port label beside the line and the value label's pill on it, so they
  // can meet. A label that clears every pill is left exactly where it is. One
  // that covers a pill takes the first of these moves that clears every pill,
  // every node and every other port label:
  //   1. lift it straight away from the line, keeping its point on the link
  //      (which keeps it clear of its node);
  //   2. lift it to the other side of the line (parallel links: the lower
  //      link's label goes below its own line, not onto its neighbour's);
  //   3. slide it along the link, away from its node, past the pill, as far
  //      as the whole label stays on the drawn line: not past the far end of
  //      the link, nor round a polyline's bend.
  // Lifts go up to 4 em: on a steep link a value label's pill is wide across
  // the line. With no move, it stays where it was: touching a pill is better
  // than hidden under a node or another label.
  // `labels` are every port label's bounds, `self` this label's index in it.
  // A move that `fits` turns down is passed over for the next (#722), and
  // there is then one more: the second and the third together. With `fits`
  // the lift to the other side starts as far beyond the line as the label
  // is from it now, so its own line never runs through the text. When none
  // fits, the first one that is clear is taken, as it was before.
  const portLabelClearOfValues = (
    spot: PortLabelSpot,
    labels: Box[],
    self: number,
    pillsNear: (query: Box) => Box[],
    fits?: (moved: PortLabelSpot) => boolean
  ): PortLabelSpot => {
    const fs = wm.settings.fontSizing.link;
    const { cos, sin, half, across, center } = portLabelShape(spot);
    const maxLift = 4 * fs;
    const maxSlide = Math.max(0, Math.min(2 * half.hw + 4 * fs, spot.room - half.hw));
    const away = across > 0 ? 1 : -1;
    const mirror = fits ? 2 * Math.abs(across) : 0;
    // Far enough to see anything a lift or a slide could reach.
    const reach = half.hw + half.hh + Math.max(maxSlide, maxLift) + mirror;
    const isNear = (b: Box) =>
      b.x1 - reach < center.x && center.x < b.x2 + reach && b.y1 - reach < center.y && center.y < b.y2 + reach;
    const around = { x1: center.x - reach, y1: center.y - reach, x2: center.x + reach, y2: center.y + reach };
    const pills = pillsNear(around).filter(isNear);
    if (!labelHitsBoxes(center, half, pills)) {
      return spot;
    }
    const blocking = [
      ...pills,
      ...nodeBoxesNear(around).filter(isNear),
      ...labels.filter((b, j) => j !== self && isNear(b)),
    ];
    const moves: Array<[Position, number, number]> = [
      [{ x: -away * sin, y: away * cos }, maxLift, 0],
      [{ x: away * sin, y: -away * cos }, mirror + maxLift, mirror],
      [spot.along, maxSlide, 0],
    ];
    // Of `boxes`, the ones the label can meet on a move from `origin` along
    // `dir`, `from` to `max` (clearOfBoxes): those that reach into the box it
    // sweeps from a little before `from` (a move steps 2 past what it meets)
    // to a little past as far as it goes. The others are clear of it all the
    // way, so they change neither where the move stops nor whether the label
    // is clear there; each move is checked only against these (#722). A box
    // with an edge that is not a finite number is always one of them.
    // How far the label reaches from its middle, across and down (labelReach), and 1 more.
    const rx = half.hw * Math.abs(cos) + half.hh * Math.abs(sin) + 1;
    const ry = half.hw * Math.abs(sin) + half.hh * Math.abs(cos) + 1;
    const sweptBy = (origin: Position, dir: Position, from: number, max: number, boxes: Box[]): Box[] => {
      if (!orderFastPaths.on) {
        return boxes;
      }
      const t1 = from - 4;
      const t2 = Math.max(from, max) + 2;
      const x1 = Math.min(origin.x + dir.x * t1, origin.x + dir.x * t2) - rx;
      const y1 = Math.min(origin.y + dir.y * t1, origin.y + dir.y * t2) - ry;
      const x2 = Math.max(origin.x + dir.x * t1, origin.x + dir.x * t2) + rx;
      const y2 = Math.max(origin.y + dir.y * t1, origin.y + dir.y * t2) + ry;
      const out: Box[] = [];
      for (let k = 0; k < boxes.length; k++) {
        const box = boxes[k];
        // (n - n is 0 for a finite number, and not a number for any other.)
        if (
          !(box.x2 < x1 || x2 < box.x1 || box.y2 < y1 || y2 < box.y1) ||
          box.x1 - box.x1 + (box.y1 - box.y1) + (box.x2 - box.x2) + (box.y2 - box.y2) !== 0
        ) {
          out.push(box);
        }
      }
      return out;
    };
    // The first move that is clear, taken when none fits (#722).
    let clear: PortLabelSpot | null = null;
    for (const [dir, max, from] of moves) {
      const swept = sweptBy(center, dir, from, max, blocking);
      const t = clearOfBoxes(center, dir, from, half, swept, max);
      const at = { x: center.x + dir.x * t, y: center.y + dir.y * t };
      if (!labelHitsBoxes(at, half, swept)) {
        // Back to the label's frame: the part across the line moves the
        // baseline, the part along it moves the point, and uses up that much
        // of the room its point has: a label slid here is not slid on by
        // what it had before (#722).
        const lift = dir.x * -sin + dir.y * cos;
        const slide = dir.x * cos + dir.y * sin;
        const moved = {
          ...spot,
          pos: { x: spot.pos.x + cos * slide * t, y: spot.pos.y + sin * slide * t },
          textY: spot.textY + lift * t,
          room: spot.room - (dir.x * spot.along.x + dir.y * spot.along.y) * t,
        };
        if (!fits || fits(moved)) {
          return moved;
        }
        clear = clear ?? moved;
      }
    }
    if (fits) {
      // None of those fits (#722): to the other side of its line, clear of
      // the value labels and nodes, and from there along the link, clear of
      // the other port labels too. A slanted link's label by the node is in
      // the way of the lift alone, by the box round it.
      const far = reach + Math.min(maxSlide, maxLift);
      const wide = { x1: center.x - far, y1: center.y - far, x2: center.x + far, y2: center.y + far };
      const solid = [...pillsNear(wide), ...nodeBoxesNear(wide)];
      const other = moves[1][0];
      const lift = clearOfBoxes(center, other, mirror, half, solid, mirror + maxLift);
      const lifted = { x: center.x + other.x * lift, y: center.y + other.y * lift };
      const all = [...solid, ...labels.filter((_, j) => j !== self)];
      const slide = clearOfBoxes(lifted, spot.along, 0, half, all, maxSlide);
      const at = { x: lifted.x + spot.along.x * slide, y: lifted.y + spot.along.y * slide };
      if (!labelHitsBoxes(at, half, all)) {
        const moved = {
          ...spot,
          pos: { x: spot.pos.x + spot.along.x * slide, y: spot.pos.y + spot.along.y * slide },
          textY: spot.textY + (other.x * -sin + other.y * cos) * lift,
          room: spot.room - slide,
        };
        if (fits(moved)) {
          return moved;
        }
      }
    }
    return clear ?? spot;
  };

  // Every link's port labels as drawn, by link index. Placed in link order;
  // a label that moves avoids every other label where it is drawn, or for
  // labels not placed yet, where it starts. A label left on a pill is tried
  // again once the others have moved, since one that moved later may have
  // freed its way; until no label moves. Built on first use, once per render.
  const portLabelCache: {
    homes: PortSpots | null;
    laidOut: PortSpots | null;
    // every label as #480 alone places it, with the box round each: what the rule for links side by side starts from
    offValues: { placed: PortSpots; bounds: Box[] } | null;
  } = { homes: null, laidOut: null, offValues: null };
  // Where every port label starts, by link index: beside its line, off its node.
  const portLabelHomes = () =>
    (portLabelCache.homes ??= resolvedLinks.map((d) => (d.nodes[0].id === d.nodes[1].id ? null : portLabelSpots(d))));
  // A port label that still has a problem where #480 leaves it (#722): on a
  // node, on a pill or another port label, or with another link's line or
  // arrowhead through its text. It slides along its link away from its node,
  // beside its line on either side; with no clear spot there it is lifted
  // off the line, the least that is clear. Never across another link's line,
  // never as near another link's line as its own, never over a value label
  // (staysOnItsSide in labelClearance.ts): with no such spot it stays where
  // it is laid out. One with no problem stays exactly where it is. `pills`
  // are the value labels where they are, each as wide as the clearance step
  // takes it (PillOwner), in the order of pillLabels().owners; a
  // label in `kept` is not moved. Gives the labels it moved, as `link:side`,
  // and the ones it looked for a spot for (`sought`): those that had a
  // problem where they were laid out, moved or not, and the ones kept.
  //
  // `wider`: the second look (#722), at the labels where the layout has
  // left them (`sought`: the ones its last pass looked for; `movedPills`:
  // the value labels it moved). A label that pass looked for and that still
  // has a problem had no clear spot, or lost it to a label that moved after
  // it. It is looked for again, and then further than the first look goes,
  // and takes a clear spot or stays exactly where it is (`clearOnly`):
  // - on along its line, its point as far as the end of the link (a label
  //   longer than its link has no room to slide at all otherwise); not on a
  //   link that bends or ends at a connection node, where the line it would
  //   reach past turns;
  // - back along its line toward its own node, as far as the whole label is
  //   on the piece of the line it is on (the node itself is in its way
  //   before the line's end is);
  // - nearer its own line than it is laid out, down to clear of the stroke
  //   (a Port Label Distance can put it on the next link's line);
  // - beyond its own link's value label, as #480 itself puts a label, where
  //   the first look stops at it.
  // And a label that is clear, but was lifted off its line (#480) for a
  // value label that has since moved from between them, comes straight back
  // toward the line (`back`), when that brings it more than its own height
  // nearer. Every other label is where the layout has it, exactly. So are
  // the labels of links that run side by side: those are placed in the
  // order of their lines (portLabelsInOrder), and a spot is weighed there
  // against that order, not only for being clear.
  //
  // `wider.ownChain`: the last look (lookedOffOwnChain), at a label another
  // segment of its own link runs through (`sought`), with those segments in
  // its way: as near as the first look goes (`near`), or as far as the
  // second (`far`).
  const clearPortLabels = (
    placed: PortSpots,
    pills: Box[],
    kept: Map<string, PortLabelSpot>,
    memo: ClearMemo | null = null,
    also: ClearMemo | null = null,
    wider: { sought: Set<string>; movedPills: boolean[]; ownChain?: 'near' | 'far' } | null = null
  ): { moved: Set<string>; sought: Set<string> } => {
    const movedHere = new Set<string>();
    const sought = new Set<string>(kept.keys());
    const fs = wm.settings.fontSizing.link;
    if (!Number.isFinite(fs) || !(fs > 0)) {
      return { moved: movedHere, sought };
    }
    const chains = linkChains();
    const segments = linkSegments();
    const homes = portLabelHomes();
    const labels: ClearLabel[] = [];
    const owners: Array<{ i: number; side: 'A' | 'Z'; spot: PortLabelSpot; turn: number; from: number }> = [];
    // The second look: where the value labels that moved were laid out.
    const pillHomes = wider
      ? pillLabels()
          .owners.filter((_, k) => wider.movedPills[k])
          .map(({ home, hw, hh }) => ({ x1: home.x - hw, y1: home.y - hh, x2: home.x + hw, y2: home.y + hh }))
      : [];
    const pillHomeIndex = pillHomes.length > 0 ? boxIndex(pillHomes) : null;
    placed.forEach((p, i) =>
      (['A', 'Z'] as const).forEach((side) => {
        const spot = p?.[side];
        if (!spot) {
          return;
        }
        const { half, across, cos, sin } = portLabelShape(spot);
        // The text's own "across" runs to the right of its direction; it is
        // drawn along the link or, turned to stay upright, against it.
        const turn = cos * spot.along.x + sin * spot.along.y >= 0 ? -1 : 1;
        const own = across * turn;
        // Beside its line: as far off it as it starts, on either side.
        const start = homes[i]?.[side];
        const beside = start ? portLabelShape(start).across * turn : own;
        const away = beside < 0 ? -1 : 1;
        const maxLift = 4 * fs;
        const maxSlide = Math.max(0, Math.min(2 * half.hw + 4 * fs, spot.room - half.hw));
        // The second look, for a label it looks for: how far on its point may
        // go and how far back, how near its own line the text, and where it
        // comes back toward.
        let more: { on: number; back: number; nearest: number; home?: number } | null = null;
        if (wider && wider.ownChain !== 'near' && linksBeside()[i].length === 0) {
          // Lifted more than its own height off where it starts, with a value
          // label that moved laid out on its way back: where it starts.
          let home: number | undefined;
          if (pillHomeIndex && Math.abs(own) > Math.abs(beside) + 2 * half.hh) {
            const to = Math.sign(own) * Math.abs(beside);
            const mid = (across + to * turn) / 2;
            const way = {
              center: { x: spot.pos.x - mid * sin, y: spot.pos.y + mid * cos },
              half: { hw: half.hw, hh: half.hh + Math.abs(own - to) / 2, u: half.u },
            };
            const reach = way.half.hw + way.half.hh;
            const met = pillHomeIndex
              .near({
                x1: way.center.x - reach,
                y1: way.center.y - reach,
                x2: way.center.x + reach,
                y2: way.center.y + reach,
              })
              .map((k) => pillHomes[k]);
            home = labelHitsBoxes(way.center, way.half, met) ? to : undefined;
          }
          if (wider.sought.has(`${i}:${side}`) || home !== undefined) {
            const d = resolvedLinks[i];
            const line =
              d.pathPoints && d.pathPoints.length > 2 ? pathBends(d.pathPoints) : [d.lineStartA, d.lineStartZ];
            const turns = line.length > 2 || tempNodes[d[side === 'A' ? 'target' : 'source'].index]?.isConnection;
            const on = turns ? maxSlide : Math.max(maxSlide, Math.min(2 * half.hw + 4 * fs, spot.room));
            let back = 0;
            for (let n = 1; n < line.length && back === 0; n++) {
              const [from, to] = side === 'A' ? [line[n - 1], line[n]] : [line[n], line[n - 1]];
              const len = Math.hypot(to.x - from.x, to.y - from.y);
              const at = (spot.pos.x - from.x) * spot.along.x + (spot.pos.y - from.y) * spot.along.y;
              const off = (spot.pos.x - from.x) * spot.along.y - (spot.pos.y - from.y) * spot.along.x;
              if (
                len > 0 &&
                (to.x - from.x) * spot.along.x + (to.y - from.y) * spot.along.y > len * (1 - 1e-9) &&
                Math.abs(off) < 0.5 &&
                at > -0.5 &&
                at < len + 0.5
              ) {
                back = Math.max(0, Math.min(2 * half.hw + 4 * fs, at - half.hw));
              }
            }
            const stroke = Math.max(
              d.stroke,
              getLinkStroke(d.sides.A.currentValue, d.sides.A.bandwidth, d.stroke),
              getLinkStroke(d.sides.Z.currentValue, d.sides.Z.bandwidth, d.stroke)
            );
            more = { on, back, nearest: Math.min(Math.abs(beside), stroke / 2 + half.hh + CLEAR_GAP), home };
          }
        }
        // The stretches across it may be drawn at, on either side of its line: from `from` off it.
        const sides = (from: number): Array<[number, number]> => [
          [Math.min(away * from, beside + away * maxLift), Math.max(away * from, beside + away * maxLift)],
          [Math.min(-away * from, -beside - away * maxLift), Math.max(-away * from, -beside - away * maxLift)],
        ];
        const [on, back] = [more?.on ?? maxSlide, more?.back ?? 0];
        labels.push({
          kind: 'port',
          link: chains[i],
          ...(wider?.ownChain ? { segment: segments[i] } : {}),
          hw: half.hw,
          hh: half.hh,
          ux: cos,
          uy: sin,
          path: [
            back > 0 ? { x: spot.pos.x - spot.along.x * back, y: spot.pos.y - spot.along.y * back } : spot.pos,
            { x: spot.pos.x + spot.along.x * (on + 1), y: spot.pos.y + spot.along.y * (on + 1) },
          ],
          at: back,
          lo: back,
          hi: back + maxSlide,
          across: own,
          ranges: sides(Math.abs(beside)),
          staysOnItsSide: true,
          ...(more
            ? {
                clearOnly: true,
                far: [0, back + on] as [number, number],
                farRanges: sides(more.nearest),
                ...(more.home !== undefined ? { back: more.home } : {}),
              }
            : {}),
          ...(kept.has(`${i}:${side}`) ||
          (wider && !more && !(wider.ownChain === 'near' && wider.sought.has(`${i}:${side}`)))
            ? { fixed: true }
            : {}),
        });
        owners.push({ i, side, spot, turn, from: back });
      })
    );
    if (labels.length === 0 || (wider && labels.every((l) => l.fixed))) {
      return { moved: movedHere, sought };
    }
    // Each value label with its link: one of a port label's own link may lie between it and its line.
    const pillOwners = pillLabels().owners;
    const onPills: Obstacle[] = pills.map((b, k) => ({
      kind: 'label',
      shape: boxShape(b),
      link: chains[pillOwners[k].i],
    }));
    (wider && wider.ownChain !== 'near'
      ? clearLabelsAgain(labels, [...clearanceObstacles(), ...onPills], clearanceRegion(), undefined, memo)
      : clearLabels(labels, [...clearanceObstacles(), ...onPills], clearanceRegion(), undefined, memo, also)
    ).forEach((moved, k) => {
      if (moved) {
        const { i, side, spot, turn, from } = owners[k];
        const slid = moved.at - from;
        placed[i]![side] = {
          ...spot,
          pos: { x: spot.pos.x + spot.along.x * slid, y: spot.pos.y + spot.along.y * slid },
          textY: moved.across * turn + 0.3 * fs,
          room: spot.room - slid,
        };
        movedHere.add(`${i}:${side}`);
        sought.add(`${i}:${side}`);
      }
    });
    // What the pass looked for, whether it found a spot or not: told by what it noted of this pass.
    if (!wider && memo && memo.passes > 0) {
      owners.forEach(({ i, side }, k) => memo.when[k] === memo.passes && sought.add(`${i}:${side}`));
    }
    return { moved: movedHere, sought };
  };
  // The rule for the port labels of links side by side (#722) as this render
  // applies it: `held`, the labels it placed again when the port labels were
  // laid out (portLabelsInOrder); `exempt`, the links it leaves as #480
  // places them, because the rule cost another label there (inLineOrder).
  const portOrder = { held: new Set<string>(), exempt: new Set<number>() };
  // The links that run beside each link, by link index (#722): the others
  // that join the same two nodes. Built on first use, once per render.
  const besideCache: { links: number[][] | null } = { links: null };
  const linksBeside = (): number[][] => {
    if (!besideCache.links) {
      const byNodes = new Map<string, number[]>();
      resolvedLinks.forEach((d, i) => {
        if (d.nodes[0].id !== d.nodes[1].id) {
          const key = [d.source.index, d.target.index].sort((a, b) => a - b).join(':');
          byNodes.set(key, [...(byNodes.get(key) ?? []), i]);
        }
      });
      const beside: number[][] = resolvedLinks.map(() => []);
      byNodes.forEach((group) => group.forEach((i) => (beside[i] = group.filter((j) => j !== i))));
      besideCache.links = beside;
    }
    return besideCache.links;
  };
  // Whether the port label of link `i` at `side`, drawn at `spot`, is out of
  // the order of the lines (#722). The links that run beside its own have
  // their lines beside its line, and their labels at the same node. A
  // reader takes a label for the line it is by, and matches labels drawn one
  // beyond the other to the lines by their order. So the label is out of
  // order when another of those lines lies between it and its own, unless it
  // starts beyond that line (lines too close for a label between them); and
  // when it is stacked with the label of another of those links, the two
  // texts overlapping along the link, the other way round from their lines
  // (and so is that other label, seen from its side). Lines less than half a
  // unit apart have no order.
  const outOfLineOrder = (i: number, side: 'A' | 'Z', spot: PortLabelSpot, placed: PortSpots): boolean => {
    // A link with none beside it has no order to be out of: most links, and nothing is worked out for them.
    if (linksBeside()[i].length === 0 || portOrder.exempt.has(i)) {
      return false;
    }
    const node = resolvedLinks[i][side === 'A' ? 'source' : 'target'].index;
    const along = spot.along;
    const across = { x: -along.y, y: along.x };
    const mine = portLabelShape(spot);
    const home = portLabelHomes()[i]?.[side];
    // How far the middle of the label's text is from its own line.
    const off = (s: PortLabelSpot) => {
      const { center } = portLabelShape(s);
      return (center.x - s.pos.x) * across.x + (center.y - s.pos.y) * across.y;
    };
    // How far a label's text runs along the link, either way from its middle.
    const reach = ({ half, cos, sin }: typeof mine) =>
      half.hw * Math.abs(cos * along.x + sin * along.y) + half.hh * Math.abs(cos * across.x + sin * across.y);
    return linksBeside()[i].some((j) => {
      const d = resolvedLinks[j];
      // The other link's line, where it passes this label's point.
      const path = d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : [d.lineStartA, d.lineStartZ];
      const on = pointAtPathLength(path, pathFractionOf(path, spot.pos) * pathTotalLength(path));
      const lines = (on.x - spot.pos.x) * across.x + (on.y - spot.pos.y) * across.y;
      if (!(Math.abs(lines) >= 0.5)) {
        return false;
      }
      const beyond = (s: PortLabelSpot) => off(s) * lines > 0 && Math.abs(off(s)) > Math.abs(lines);
      if (beyond(spot) && !(home && beyond(home))) {
        return true;
      }
      const end = d.source.index === node ? 'A' : 'Z';
      const other = placed[j]?.[end];
      if (!other) {
        return false;
      }
      const theirs = portLabelShape(other);
      const to = { x: theirs.center.x - mine.center.x, y: theirs.center.y - mine.center.y };
      const stacked = Math.abs(to.x * along.x + to.y * along.y) < reach(mine) + reach(theirs);
      return stacked && lines * (to.x * across.x + to.y * across.y) < 0;
    });
  };
  // Whether the port label of link `i` at `side`, placed again at `spot`, is
  // still by its own line (#722). Its own line is no nearer its text than
  // where it is laid out whatever the move: a lift away from the line, a
  // lift from as far beyond it, or a slide along it (portLabelClearOfValues).
  // So this looks at the line of each link beside its own. That is no
  // nearer the text than its own line is, unless it started so (kept as the
  // rule it is: no map tried had a move this alone turned down); and it
  // does not run through the text, unless it is as far in where #480 alone
  // puts the label (`plain`). Links to one connection node are one chain,
  // and a line of the chain through a label is no problem to the clearance
  // step but in its last look (lookedOffOwnChain), nor is any line to #480:
  // nothing else keeps a label off these.
  const byItsOwnLine = (i: number, side: 'A' | 'Z', spot: PortLabelSpot, plain?: PortLabelSpot): boolean => {
    const home = portLabelHomes()[i]?.[side];
    if (!home) {
      return true;
    }
    // From the middle of the text to its own line (signed), and to the line of link `j` where that passes the label.
    const off = (s: PortLabelSpot) => {
      const { center } = portLabelShape(s);
      return -(center.x - s.pos.x) * s.along.y + (center.y - s.pos.y) * s.along.x;
    };
    const toLine = (s: PortLabelSpot, j: number) => {
      const d = resolvedLinks[j];
      const path = d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : [d.lineStartA, d.lineStartZ];
      const on = pointAtPathLength(path, pathFractionOf(path, s.pos) * pathTotalLength(path));
      const lines = -(on.x - s.pos.x) * s.along.y + (on.y - s.pos.y) * s.along.x;
      return Math.abs(lines) >= 0.5 ? Math.abs(lines - off(s)) : Infinity;
    };
    const [own, was] = [Math.abs(off(spot)), Math.abs(off(home))];
    return linksBeside()[i].every((j) => {
      const [near, nearWas] = [toLine(spot, j), toLine(home, j)];
      const clear = portLabelShape(spot).half.hh + resolvedLinks[j].stroke / 2 + 1;
      return (
        (nearWas < was || near >= own - 0.01) && (near >= clear || near >= (plain ? toLine(plain, j) : nearWas) - 0.01)
      );
    });
  };
  // The port labels placed clear of the value labels (#480), by link index,
  // each by its own line and every stack of them in the order of its lines
  // (#722). #480 lifts a label off a pill away from its own line first, and
  // for one of two links side by side that is toward the other link: it went
  // over that link's line, pill and label, and the two labels then read each
  // as the other line's. The labels are placed as before; the ones that
  // come out of order (outOfLineOrder) are placed again, in `held`, and
  // take a move that leaves them in order where there is one: to the other
  // side of their own line, or along it. A map with every such label in
  // order is not touched, and the layout is kept only where no label is the
  // worse for it (inLineOrder).
  // Placing every label off the value labels is most of this on a big map,
  // so that is done once (`plain`: the labels as #480 alone places them,
  // which is where they start), and only the labels of the links the rule
  // places again, and of the links beside those, are placed a second time.
  // `among`: the links the rule is for, when not all of them. `drawn`: the
  // labels that are drawn elsewhere than this places them, by link (the
  // links that keep still during a drag, heldPortLabels).
  const portLabelsInOrder = (
    pills: Box[],
    held = new Set<string>(),
    plain = portLabelsOffValues(pills, held),
    among: (i: number) => boolean = () => true,
    drawn?: PortSpots
  ): { plain: PortSpots; ordered: PortSpots } => {
    for (let now = plain; ; now = portLabelsOffValues(pills, held, plain, drawn)) {
      const before = held.size;
      if (pills.length > 0) {
        // A label already held stays held: it is not looked at again.
        now.placed.forEach((p, i) =>
          (['A', 'Z'] as const).forEach((side) => {
            const spot = p?.[side];
            const key = `${i}:${side}`;
            if (
              spot &&
              among(i) &&
              (!orderFastPaths.on || !held.has(key)) &&
              outOfLineOrder(i, side, spot, now.placed)
            ) {
              held.add(key);
            }
          })
        );
      }
      if (held.size === before) {
        return { plain: plain.placed, ordered: now.placed };
      }
    }
  };
  // Placed in link order; `pills` are the value labels as drawn, `held` the
  // labels that only move to where they are in line order (outOfLineOrder).
  // With `from`, a placement of all of them, only the labels of the links
  // with a label in `held`, and of the links beside those, are placed; the
  // rest stay where `from` has them. `bounds`: the box round each label, in
  // the order they are placed in. A link's labels in `drawn` are not placed
  // again either, and the ones that are keep clear of them where they are
  // drawn, not where `from` has them.
  const portLabelsOffValues = (
    pills: Box[],
    held: Set<string>,
    from?: { placed: PortSpots; bounds: Box[] },
    drawn?: PortSpots
  ): { placed: PortSpots; bounds: Box[] } => {
    const homes = portLabelHomes();
    const placed = (from?.placed ?? homes).map((p) => (p ? { ...p } : null));
    if (pills.length === 0) {
      return { placed, bounds: [] };
    }
    const index = boxIndex(pills);
    const pillsNear = (query: Box) => index.near(query).map((k) => pills[k]);
    const all = placed.flatMap((p, i) =>
      (['A', 'Z'] as const).filter((side) => p?.[side]).map((side) => ({ i, side }))
    );
    let todo = all.map((_, k) => k);
    if (from) {
      const again = new Set<number>();
      held.forEach((key) => {
        const i = +key.split(':')[0];
        [i, ...linksBeside()[i]].forEach((j) => again.add(j));
      });
      todo = todo.filter((k) => again.has(all[k].i) && !drawn?.[all[k].i]);
      todo.forEach((k) => (placed[all[k].i]![all[k].side] = homes[all[k].i]![all[k].side]!));
    }
    const start = all.map(({ i, side }) => placed[i]![side]!);
    const bounds = from ? from.bounds.slice() : start.map(boundsOf);
    if (from) {
      todo.forEach((k) => (bounds[k] = boundsOf(start[k])));
      all.forEach(({ i, side }, k) => {
        const spot = drawn?.[i]?.[side];
        if (spot) {
          bounds[k] = boundsOf(spot);
        }
      });
    }
    // Each pass only retries labels still where they started (a label
    // clear of every pill returns at once), and a label that moves stays
    // moved, so this ends: at most one pass per label.
    for (let pass = 0, moved = true; moved && pass <= todo.length; pass++) {
      moved = false;
      todo.forEach((k) => {
        const { i, side } = all[k];
        if (placed[i]![side] !== start[k]) {
          return;
        }
        const spot = portLabelClearOfValues(
          start[k],
          bounds,
          k,
          pillsNear,
          held.has(`${i}:${side}`)
            ? (moved) =>
                !outOfLineOrder(i, side, moved, placed) && byItsOwnLine(i, side, moved, from?.placed[i]?.[side])
            : undefined
        );
        if (spot !== start[k]) {
          placed[i]![side] = spot;
          bounds[k] = boundsOf(spot);
          moved = true;
        }
      });
    }
    return { placed, bounds };
  };
  // What the value labels keep clear of: everything drawn, and, when there
  // is a spot clear of them too, the port labels where those start. The same
  // list for every pass of one render, so it is looked through once.
  const stepObstacles = (): Obstacle[] => {
    if (!clearanceCache.stepObstacles) {
      const portHomes: Obstacle[] = showPortLabels
        ? portLabelHomes().flatMap((p) =>
            [p?.A, p?.Z].flatMap((spot): Obstacle[] => {
              if (!spot) {
                return [];
              }
              const { half, center, cos, sin } = portLabelShape(spot);
              return [
                {
                  kind: 'label',
                  soft: true,
                  shape: { cx: center.x, cy: center.y, hw: half.hw, hh: half.hh, ux: cos, uy: sin },
                },
              ];
            })
          )
        : [];
      clearanceCache.stepObstacles = [...clearanceObstacles(), ...portHomes];
    }
    return clearanceCache.stepObstacles;
  };
  // One go at the link labels: the value labels cleared (but for `keptPills`,
  // by their place in pillLabels, which stay where they are laid out), the
  // port labels placed clear of them (#480) and then cleared themselves (but
  // for `keptPorts`, which are put at the spot given for each and left
  // there). The value labels keep clear of `guarded`, port labels that are
  // to keep their spot. With `step` false, as laid out: no label cleared.
  // `also`: what a pass of another layout found, only looked in (ClearMemo).
  const labelPass = (
    keptPills: Set<number> | null,
    keptPorts: Map<string, PortLabelSpot>,
    guarded: Shape[],
    step: boolean,
    memos: LayoutMemos | null = null,
    also: LayoutMemos | null = null
  ): LabelPass => {
    const { labels } = pillLabels();
    let spots: Array<{ centre: Position } | null> = labels.map(() => null);
    if (step && labels.length > 0) {
      spots = clearLabels(
        keptPills && keptPills.size > 0 ? labels.map((l, k) => (keptPills.has(k) ? { ...l, fixed: true } : l)) : labels,
        guarded.length > 0
          ? [...stepObstacles(), ...guarded.map((shape): Obstacle => ({ kind: 'label', shape }))]
          : stepObstacles(),
        clearanceRegion(),
        undefined,
        memos?.pills,
        also?.pills
      );
    }
    return passOf(
      spots.map((spot) => spot?.centre ?? null),
      keptPorts,
      step,
      memos?.ports,
      also?.ports
    );
  };
  // The port labels as laid out, by link index: clear of the value labels
  // where those are laid out (#480). Built on first use, once per render.
  const laidOutPorts = (): PortSpots => {
    if (!portLabelCache.laidOut && showPortLabels) {
      const pills = pillLabels().owners.map(({ home, hw, hh }) => ({
        x1: home.x - hw,
        y1: home.y - hh,
        x2: home.x + hw,
        y2: home.y + hh,
      }));
      portLabelCache.offValues ??= portLabelsOffValues(pills, new Set());
      portLabelCache.laidOut = portLabelsInOrder(pills, (portOrder.held = new Set()), portLabelCache.offValues).ordered;
    }
    return (portLabelCache.laidOut ??= resolvedLinks.map(() => null));
  };
  // The link labels with the value labels at `spots` (null: where laid out):
  // the port labels as laid out, then cleared themselves (but for
  // `keptPorts`, and not at all with `step` false).
  const passOf = (
    spots: Array<Position | null>,
    keptPorts: Map<string, PortLabelSpot>,
    step: boolean,
    memo: ClearMemo | null = null,
    also: ClearMemo | null = null
  ): LabelPass => {
    const { owners } = pillLabels();
    const values = new Map<number, { A?: Position; Z?: Position }>();
    const pills = owners.map(({ i, side, home, hw, hh }, k) => {
      const at = spots[k] ?? home;
      if (spots[k]) {
        values.set(i, { ...values.get(i), [side]: at });
      }
      return { x1: at.x - hw, y1: at.y - hh, x2: at.x + hw, y2: at.y + hh };
    });
    // The port labels start where they are laid out, clear of the value
    // labels as laid out (#480). Where a value label has moved in on one,
    // the step moves it, by its own rule, or it stays and the value label
    // makes way (clearedLabelLayout): #480 would lift it off its line.
    // Each pass has spots of its own: nothing in it is the laid-out one's.
    const ports: PortSpots = laidOutPorts().map(
      (p) => p && { ...(p.A && { A: { ...p.A } }), ...(p.Z && { Z: { ...p.Z } }) }
    );
    keptPorts.forEach((spot, key) => {
      const [i, side] = key.split(':') as [string, 'A' | 'Z'];
      ports[+i]![side] = spot;
    });
    const { moved: movedPorts, sought } =
      step && showPortLabels
        ? clearPortLabels(ports, pills, keptPorts, memo, also)
        : { moved: new Set<string>(), sought: new Set<string>() };
    return { values, pills, movedPills: spots.map((spot) => spot !== null), ports, movedPorts, sought, spots };
  };
  // The labels of a pass where they are, for labelTrouble: the value labels
  // in pillLabels' order, then the port labels by link, A before Z (`ports`:
  // which each of those is), with each one's shape and the box round it.
  const placedLabels = (
    pass: LabelPass
  ): { placed: PlacedLabel[]; shapes: Shape[]; bounds: Box[]; ports: string[] } => {
    const { owners } = pillLabels();
    const chains = linkChains();
    const placed: PlacedLabel[] = pass.pills.map((b, k) => ({
      kind: 'value',
      link: chains[owners[k].i],
      shape: boxShape(b),
      along: owners[k].dir,
    }));
    const ports: string[] = [];
    pass.ports.forEach((p, i) =>
      (['A', 'Z'] as const).forEach((side) => {
        const spot = p?.[side];
        if (spot) {
          const { half, center, cos, sin } = portLabelShape(spot);
          placed.push({
            kind: 'port',
            link: chains[i],
            shape: { cx: center.x, cy: center.y, hw: half.hw, hh: half.hh, ux: cos, uy: sin },
            along: spot.along,
          });
          ports.push(`${i}:${side}`);
        }
      })
    );
    const shapes = placed.map((l) => l.shape);
    return { placed, shapes, bounds: shapes.map(shapeBounds), ports };
  };
  // Where every link label is drawn (#722): see clearedLabelLayout. Worked
  // out on first use, once per render, and kept from render to render.
  //
  // A render that changes nothing the map draws (a hover, a tooltip, a pan)
  // takes the layout kept for the same map, nodes, links and panel, without
  // a look at the labels. One that brings new data, or moves nothing that
  // counts, takes it too when everything the layout is worked out from is
  // the same, number for number (layoutSignature): then only a change in
  // what is drawn where, or in how wide a label is with its digits all as
  // wide as a 0, works it out again.
  //
  // While a node or a waypoint is dragged the labels are not cleared on
  // every move (heldLabelLayout): they are once it is dropped.
  const labelLayout = (): LabelPass => {
    if (clearanceCache.layout) {
      return clearanceCache.layout;
    }
    const key = [
      wm,
      nodes,
      links,
      width2,
      mapHeight,
      hideValueLabels,
      showPortLabels,
      isEditMode,
      draggedNode,
      selectedNodeIds,
      wpDrag,
    ];
    const kept = labelLayoutCache.get(labelLayoutOwner) as
      | {
          key: unknown[];
          pass: LabelPass;
          worked: {
            signature: number[];
            links: number[][];
            pass: LabelPass;
            memos: LayoutMemos;
            rounds: LayoutMemos[];
            wider?: ClearMemo;
          };
        }
      | undefined;
    if (kept && kept.key.length === key.length && kept.key.every((v, k) => v === key[k])) {
      return (clearanceCache.layout = kept.pass);
    }
    // A node that is gone from the map (removed while it was held) is not being dragged.
    const dragging = wpDrag !== null || (Boolean(draggedNode) && nodes.some((n) => n.id === draggedNode.id));
    const held = kept && dragging ? heldLabelLayout(kept.worked) : null;
    if (kept && held) {
      labelLayoutCache.set(labelLayoutOwner, { key, pass: held, worked: kept.worked });
      return (clearanceCache.layout = held);
    }
    const signature = layoutSignature();
    if (
      kept &&
      kept.worked.signature.length === signature.length &&
      kept.worked.signature.every((v, k) => Object.is(v, signature[k]))
    ) {
      labelLayoutCache.set(labelLayoutOwner, { key, pass: kept.worked.pass, worked: kept.worked });
      return (clearanceCache.layout = kept.worked.pass);
    }
    // What clearing the labels found is kept with the layout: when the map
    // changes, only the labels that meet something new are looked at again.
    // In the first pass, which goes on from the one before it (`memos`), and
    // in each pass after it, which looks in what that pass found last time
    // (`rounds`, #722).
    const memos = kept?.worked.memos ?? { pills: clearMemo(), ports: clearMemo() };
    const rounds: LayoutMemos[] = [];
    const cleared = inLineOrder(clearedLabelLayout(memos, rounds, kept && { rounds: kept.worked.rounds }), {
      first: memos,
      rounds,
    });
    const wider = kept?.worked.wider ?? clearMemo();
    const pass = lookedOffOwnChain(lookedWider(cleared, wider));
    labelLayoutCache.set(labelLayoutOwner, {
      key,
      pass,
      worked: { signature, links: resolvedLinks.map(linkCourse), pass, memos, rounds, wider },
    });
    return (clearanceCache.layout = pass);
  };
  // The layout after the second look at its port labels (#722, see
  // clearPortLabels): the ones that still have a problem where the layout
  // left them are looked for once more, and further. Every other label, and
  // every value label, is exactly where the layout has it. `memo`: what this
  // look found the time before.
  const lookedWider = (pass: LabelPass, memo: ClearMemo): LabelPass => {
    if (!showPortLabels || (pass.sought.size === 0 && !pass.movedPills.some(Boolean))) {
      return pass;
    }
    const ports: PortSpots = pass.ports.map((p) => p && { ...p });
    const { moved } = clearPortLabels(ports, pass.pills, new Map(), memo, null, pass);
    return moved.size === 0 ? pass : { ...pass, ports, movedPorts: new Set([...pass.movedPorts, ...moved]) };
  };
  // The last look at the port labels (#722): at the ones another segment of
  // their own link runs through where the layout leaves them. A link through
  // VIA points turns there, and its next segment can come back across its
  // own port label. To the looks before, the whole link is the label's own,
  // and a spot on it is clear: so they take it over a spot on another link's
  // line, which misleads about whose label it is. Each such label is looked
  // for once more, with the other segments of its link in its way
  // (linkSegments), and moves only to a spot with less of them through it
  // where it is no worse off for anything else, and no label it comes onto
  // is the worse for it; or stays exactly where it is. Every other label is
  // exactly where the layout has it: none moves for it, and the looks before
  // are as they were, with nothing more to do.
  const lookedOffOwnChain = (pass: LabelPass): LabelPass => {
    if (!showPortLabels || !tempNodes.some((n) => n?.isConnection)) {
      return pass;
    }
    const segments = linkSegments();
    // The links through VIA points, by chain: those with more than one segment.
    const firstSegment = new Map<number, number>();
    const turning = new Set<number>();
    linkChains().forEach((c, i) => {
      const first = firstSegment.get(c);
      if (first === undefined) {
        firstSegment.set(c, segments[i]);
      } else if (first !== segments[i]) {
        turning.add(c);
      }
    });
    const labels = placedLabels(pass);
    const pillCount = pass.pills.length;
    const only = labels.ports.map((_, n) => pillCount + n).filter((k) => turning.has(labels.placed[k].link));
    if (only.length === 0) {
      return pass;
    }
    // How deep the lines and arrowheads of those links are in each label:
    // with the label's own segment its own, and with the whole link.
    const lines = clearanceObstacles().filter((o) => o.link !== undefined && turning.has(o.link));
    const bySegment = labels.placed.map((p, k) =>
      k < pillCount ? p : { ...p, segment: segments[+labels.ports[k - pillCount].split(':')[0]] }
    );
    const [own, whole] = [labelTrouble(bySegment, lines, only), labelTrouble(labels.placed, lines, only)];
    const sought = new Set(
      only.filter((k) => own[k].crossed > whole[k].crossed).map((k) => labels.ports[k - pillCount])
    );
    if (sought.size === 0) {
      return pass;
    }
    // All of them at once, with every other label where it is now: first as
    // near as the first look goes, then, for those still where they were, as
    // far as the second. Each spot found is taken only where less of the
    // label's own link runs through it and it is no worse off for anything
    // else (another link's line or arrowhead, a node, another label), no
    // label it comes onto is the worse for it, and it is not out of the
    // order of the lines beside its own; judged one label at a time, in
    // order, with the spots taken before it.
    const obstacles = stepObstacles();
    const ports: PortSpots = pass.ports.map((p) => p && { ...p });
    const moved = new Set<string>();
    const noPill = pass.pills.map(() => false);
    // How much of a label's own link runs through it, as it is drawn there.
    const ownIn = (k: number, shape: Shape) => {
      const [mine, plain] = [
        { ...bySegment[k], shape },
        { ...labels.placed[k], shape },
      ];
      return labelTrouble([mine], lines, [0])[0].crossed - labelTrouble([plain], lines, [0])[0].crossed;
    };
    let left = [...sought];
    for (const reach of ['near', 'far'] as const) {
      if (left.length === 0) {
        break;
      }
      const trial: PortSpots = ports.map((p) => p && { ...p });
      const look = { sought: new Set(left), movedPills: noPill, ownChain: reach };
      const found = clearPortLabels(trial, pass.pills, new Map(), null, null, look).moved;
      left = left.filter((key) => {
        if (!found.has(key)) {
          return true;
        }
        const k = pillCount + labels.ports.indexOf(key);
        const [i, side] = key.split(':') as [string, 'A' | 'Z'];
        const spot = trial[+i]![side]!;
        const { half, center, cos, sin } = portLabelShape(spot);
        const shape = { cx: center.x, cy: center.y, hw: half.hw, hh: half.hh, ux: cos, uy: sin };
        const box = shapeBounds(shape);
        // The labels it comes onto: none may be the worse for it.
        const by = labels.bounds.flatMap((b, n) =>
          n !== k && b.x1 < box.x2 && box.x1 < b.x2 && b.y1 < box.y2 && box.y1 < b.y2 ? [n] : []
        );
        const at = labels.placed.map((p, n) => (n === k ? { ...p, shape } : p));
        const [now, was] = [
          labelTrouble(at, obstacles, [k, ...by]),
          labelTrouble(labels.placed, obstacles, [k, ...by]),
        ];
        if (
          !(ownIn(k, shape) < ownIn(k, labels.placed[k].shape)) ||
          now[k].crossed > was[k].crossed ||
          now[k].covered > was[k].covered ||
          by.some((n) => worseOff(now[n], was[n])) ||
          (outOfLineOrder(+i, side, spot, ports) && !outOfLineOrder(+i, side, ports[+i]![side]!, ports))
        ) {
          return true;
        }
        ports[+i]![side] = spot;
        labels.placed[k] = at[k];
        labels.bounds[k] = box;
        moved.add(key);
        return false;
      });
    }
    return moved.size === 0 ? pass : { ...pass, ports, movedPorts: new Set([...pass.movedPorts, ...moved]) };
  };
  // The line a link is drawn on, as numbers: its labels keep their spots
  // for as long as it is the same.
  const linkCourse = (d: DrawnLink): number[] =>
    (d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : [d.lineStartA, d.lineStartZ]).flatMap((p) => [p.x, p.y]);
  // The labels while a node or a waypoint is dragged, from the layout last
  // worked out: the labels of every link that has not moved keep the spots
  // they have there, and the labels of the links that move with it are drawn
  // where they are laid out (the port labels clear of the value labels,
  // #480), as all were before the labels were cleared. So a move costs no
  // more than it did, and no label jumps about under the pointer; the labels
  // are cleared again when it is dropped. Null when the links are not the
  // ones that layout was worked out for.
  const heldLabelLayout = (worked: { links: number[][]; pass: LabelPass }): LabelPass | null => {
    if (worked.links.length !== resolvedLinks.length) {
      return null;
    }
    const still = resolvedLinks.map((d, i) => {
      const course = linkCourse(d);
      return course.length === worked.links[i].length && course.every((v, k) => Object.is(v, worked.links[i][k]));
    });
    const values = new Map<number, { A?: Position; Z?: Position }>();
    worked.pass.values.forEach((spots, i) => still[i] && values.set(i, spots));
    const fs = wm.settings.fontSizing.link;
    const pills: Box[] = [];
    if (showPortLabels && !hideValueLabels && Number.isFinite(fs) && fs > 0) {
      resolvedLinks.forEach((d, i) =>
        (['A', 'Z'] as const).forEach((side) => {
          if (!showsValueLabel(d, side)) {
            return;
          }
          const at = values.get(i)?.[side] ?? valueLabelHome(d, side);
          if (Number.isFinite(at.x) && Number.isFinite(at.y)) {
            const hw = steadyPillWidth(`${d.sides[side].currentText}`, fs) / 2 + 1;
            pills.push({ x1: at.x - hw, y1: at.y - fs - 1, x2: at.x + hw, y2: at.y + fs + 1 });
          }
        })
      );
    }
    const kept: PortSpots = worked.pass.ports.map((spots, i) => (still[i] ? spots : null));
    const ports: PortSpots = showPortLabels ? heldPortLabels(pills, still, kept) : resolvedLinks.map(() => null);
    if (showPortLabels) {
      worked.pass.ports.forEach((spots, i) => {
        if (still[i] && spots && ports[i]) {
          ports[i] = spots;
        }
      });
    }
    return { values, pills, movedPills: [], ports, movedPorts: new Set(), sought: new Set(), spots: [] };
  };
  // How deep the line of link `j` is in a label, from the middle of its
  // text: at its two ends, its middle and half way to each. Above zero
  // where the line runs through the text.
  const lineInLabel = (
    { cx, cy, hw, hh, ux, uy }: { cx: number; cy: number; hw: number; hh: number; ux: number; uy: number },
    j: number
  ): number => {
    const d = resolvedLinks[j];
    const path = d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : [d.lineStartA, d.lineStartZ];
    let least = Infinity;
    for (let n = 1; n < path.length; n++) {
      const [a, b] = [path[n - 1], path[n]];
      const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      for (const t of [-1, -0.5, 0, 0.5, 1]) {
        const q = { x: cx + t * hw * ux, y: cy + t * hw * uy };
        const at = l2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / l2)) : 0;
        least = Math.min(least, Math.hypot(q.x - (a.x + at * (b.x - a.x)), q.y - (a.y + at * (b.y - a.y))));
      }
    }
    return hh - least;
  };
  // The port labels while a node or a waypoint is dragged: clear of the value
  // labels (#480) and in the order of their lines (#722), as laid out. The
  // labels are not cleared here, so nothing weighs the rule as inLineOrder
  // does. Instead, when a label of the links the rule placed a label of
  // again, or of the links beside those, is on a value label, a node or
  // another port label that it is not on where #480 alone puts it (a label
  // the rule did not place itself can be left with nowhere to go by one it
  // did), or has another link's line deeper in its text than there, the
  // labels are as #480 alone has them until the drop. `still`:
  // the links that are where they were when the labels were last cleared.
  // Their labels keep the spots they had then (`kept`, heldLabelLayout), so
  // the rule is for the others only: the links that move, whose labels it
  // places clear of those where they are drawn, and they count as drawn
  // there for what a label is on. A move with none of the links that move
  // out of order places the labels once, as before; with one out of order,
  // those links' labels once more for each time round the rule
  // (portLabelsInOrder), however many links the map has.
  const heldPortLabels = (pills: Box[], still: boolean[], kept: PortSpots): PortSpots => {
    const held = new Set<string>();
    const { plain, ordered } = portLabelsInOrder(pills, held, undefined, (i) => !still[i], kept);
    if (held.size === 0) {
      return ordered;
    }
    // A placement as it is drawn: the still links' labels where they are kept.
    const shown = (from: PortSpots): PortSpots => from.map((p, i) => (p && kept[i]) || p);
    const pillIndex = boxIndex(pills);
    // The port labels of a placement, each with its link and side and the box round it.
    const boxed = (from: PortSpots) => {
      const keys: string[] = [];
      const spots: PortLabelSpot[] = [];
      from.forEach((p, i) =>
        (['A', 'Z'] as const).forEach((side) => {
          const spot = p?.[side];
          if (spot) {
            keys.push(`${i}:${side}`);
            spots.push(spot);
          }
        })
      );
      const bounds = spots.map(boundsOf);
      return { from, keys, spots, bounds, index: boxIndex(bounds) };
    };
    // What a label of a placement is on, and how deep. As #480 looks: the
    // value labels and the nodes themselves, and the other port labels by
    // link and side, 1 each. And the lines of the other links through its
    // text, which nothing keeps a label off during a drag: by link, in px.
    const on = (among: ReturnType<typeof boxed>, key: string): Map<Box | string, number> => {
      const out = new Map<Box | string, number>();
      const [i, side] = key.split(':') as [string, 'A' | 'Z'];
      const spot = among.from[+i]?.[side];
      if (!spot) {
        return out;
      }
      const { center, half, cos, sin } = portLabelShape(spot);
      const around = boundsOf(spot);
      const hit = (b: Box) => labelHitsBoxes(center, half, [b]);
      pillIndex.near(around).forEach((k) => hit(pills[k]) && out.set(pills[k], 1));
      nodeBoxesNear(around).forEach((b) => hit(b) && out.set(b, 1));
      among.index
        .near(around)
        .forEach((k) => among.spots[k] !== spot && hit(among.bounds[k]) && out.set(among.keys[k], 1));
      const shape = { cx: center.x, cy: center.y, hw: half.hw, hh: half.hh, ux: cos, uy: sin };
      resolvedLinks.forEach((_, j) => {
        const deep = j === +i ? 0 : lineInLabel(shape, j) + resolvedLinks[j].stroke / 2;
        if (deep > CLEAR_TOUCH) {
          out.set(`line ${j}`, deep);
        }
      });
      return out;
    };
    // The labels the rule placed again, and the others of their links and of the links beside those.
    const again = new Set<string>();
    held.forEach((key) => {
      const i = +key.split(':')[0];
      [i, ...linksBeside()[i]].forEach((j) => again.add(`${j}:A`).add(`${j}:Z`));
    });
    const [inOrder, asBefore] = [boxed(shown(ordered)), boxed(shown(plain))];
    const worse = [...again].some((key) => {
      const was = on(asBefore, key);
      return [...on(inOrder, key)].some(([thing, deep]) => deep > (was.get(thing) ?? 0) + 0.5);
    });
    return worse ? plain : ordered;
  };
  // Everything the label layout is worked out from, as numbers: what the
  // labels keep clear of, every value label as the step takes it, where
  // every port label starts and its size, the links that run side by side,
  // and the part of the map that is shown.
  const layoutSignature = (): number[] => {
    const out: number[] = [];
    const fs = wm.settings.fontSizing.link;
    const region = clearanceRegion();
    out.push(fs, showPortLabels ? 1 : 0, region.x1, region.y1, region.x2, region.y2);
    const kinds = { node: 0, line: 1, arrow: 2, label: 3 };
    for (const o of clearanceObstacles()) {
      const s = o.shape;
      out.push(kinds[o.kind], o.link ?? -1, s.cx, s.cy, s.hw, s.hh, s.ux, s.uy);
      if (o.outline) {
        for (const p of o.outline) {
          out.push(p.x, p.y);
        }
      }
    }
    const { labels, owners } = pillLabels();
    labels.forEach((l, k) => {
      const o = owners[k];
      out.push(l.link, l.hw, l.hh, l.at, l.lo, l.hi, l.far?.[0] ?? NaN, l.far?.[1] ?? NaN, l.path.length);
      for (const p of l.path) {
        out.push(p.x, p.y);
      }
      for (const [from, to] of [...l.ranges, ...(l.farRanges ?? [])]) {
        out.push(from, to);
      }
      out.push(o.i, o.side === 'A' ? 0 : 1, o.home.x, o.home.y, o.hw, o.hh);
    });
    if (showPortLabels) {
      portLabelHomes().forEach((p, i) =>
        (['A', 'Z'] as const).forEach((side) => {
          const spot = p?.[side];
          if (spot) {
            const { half } = portLabelShape(spot);
            out.push(
              i,
              side === 'A' ? 0 : 1,
              spot.pos.x,
              spot.pos.y,
              spot.angle,
              spot.textY,
              spot.along.x,
              spot.along.y
            );
            out.push(spot.room, half.hw, half.hh);
          }
        })
      );
      // Which links run beside each link: their port labels are stacked in
      // the order of their lines (outOfLineOrder). The lines themselves are
      // among what the labels keep clear of, above.
      linksBeside().forEach((beside, i) => {
        if (beside.length > 0) {
          out.push(i, beside.length, ...beside);
        }
      });
    }
    return out;
  };
  // The labels cleared, and the result kept only if no label is the worse
  // for it (worseOff): none has a problem it did not have where it was laid
  // out, and none is further under a node or another label. Where a move
  // leaves a label worse off (a pill takes the spot a port label had, and
  // the port label has nowhere clear to go), the labels are cleared again
  // with that label's spot kept for it, so the pill takes its next spot or
  // stays; if that is not enough the label is put back where it was laid
  // out, and then the labels that moved there stay where they are laid out.
  // The labels are cleared again only while that is cheap: after
  // LABEL_PASSES, or once the looking done comes to what one pass may do
  // (workBudget), the moves that still leave a label worse off are undone
  // instead (settled), with no more looking. `first`: what the first pass of
  // the layout before found, and of this one after; the passes after it go
  // on from a copy, so each looks only at the labels that meet something new.
  // The looking is counted as a layout with nothing kept does it, so the
  // same map has the same layout whatever was drawn before.
  // `keep`: filled with what each pass after the first found, in turn.
  // `seen`: what the passes of another layout of the same labels found: the
  // layout of the render before, or the one with the rule for links side by
  // side when this is one it is weighed against (#722, inLineOrder). This
  // one looks in them, pass for pass, and so looks only at the labels the
  // two layouts differ about; the looking is counted as without them all
  // the same (ClearMemo), so it stops where it stops alone.
  const clearedLabelLayout = (
    first: LayoutMemos,
    keep: LayoutMemos[] | null = null,
    seen: LayoutFound | null = null
  ): LabelPass => {
    let pass = labelPass(null, new Map(), [], true, first, seen?.first);
    if (!pass.movedPills.some(Boolean) && pass.movedPorts.size === 0) {
      return pass;
    }
    const asLaidOut = labelPass(null, new Map(), [], false);
    const before = placedLabels(asLaidOut);
    const was: Array<Trouble | undefined> = [];
    const pillCount = pass.pills.length;
    // Each port label by its place after the value labels: its link and side, and back.
    const portOwners = before.ports.map((key) => {
      const [i, side] = key.split(':') as [string, 'A' | 'Z'];
      return { i: +i, side, key };
    });
    const placeOf = new Map(before.ports.map((key, n) => [key, pillCount + n]));
    const portAt = (p: LabelPass, k: number) => {
      const { i, side } = portOwners[k - pillCount];
      return p.ports[i]?.[side];
    };
    // Whether a port label is where it was laid out: by its numbers, since every pass makes its spots anew.
    const displaced = (p: LabelPass, k: number) => {
      const [now, then] = [portAt(p, k), portAt(asLaidOut, k)];
      return (
        now !== then &&
        !(
          now &&
          then &&
          now.pos.x === then.pos.x &&
          now.pos.y === then.pos.y &&
          now.textY === then.textY &&
          now.angle === then.angle
        )
      );
    };
    // The labels of a pass that are worse off than as laid out. Only a
    // label that is somewhere else now, or that one of those has come to,
    // can be: the rest have what they had, or less.
    const judged = (p: LabelPass) => {
      const now = placedLabels(p);
      const elsewhere: number[] = [];
      p.movedPills.forEach((moved, k) => moved && elsewhere.push(k));
      const off: boolean[] = [];
      for (let k = pillCount; k < now.bounds.length; k++) {
        if ((off[k] = displaced(p, k))) {
          elsewhere.push(k);
        }
      }
      const index = boxIndex(now.bounds);
      const seen = new Set(elsewhere);
      elsewhere.forEach((k) => index.near(now.bounds[k]).forEach((j) => seen.add(j)));
      const only = [...seen].sort((a, b) => a - b);
      const trouble = labelTrouble(now.placed, stepObstacles(), only);
      const unknown = only.filter((k) => !was[k]);
      if (unknown.length > 0) {
        const laidOut = labelTrouble(before.placed, stepObstacles(), unknown);
        unknown.forEach((k) => (was[k] = laidOut[k]));
      }
      return { ...now, off, worse: only.filter((k) => worseOff(trouble[k], was[k]!)) };
    };
    let after = judged(pass);
    const keptPills = new Set<number>();
    const keptPorts = new Map<string, PortLabelSpot>();
    const guarded = new Set<number>();
    const homes = showPortLabels ? portLabelHomes() : [];
    const again: LayoutMemos = { pills: memoFrom(first.pills), ports: memoFrom(first.ports) };
    const looked = () => first.pills.pass + first.ports.pass + again.pills.work + again.ports.work;
    const allowance = workBudget(before.placed.length);
    // What a pass after the first found, as it is then, for a layout that looks in it.
    let passes = 0;
    const keepRound = () => keep?.push({ pills: memoFrom(again.pills), ports: memoFrom(again.ports) });
    for (let round = 0, reach = 0; after.worse.length > 0; round++) {
      if (round === LABEL_PASSES || reach === LABEL_REACH.length || looked() >= allowance) {
        break;
      }
      const within = LABEL_REACH[reach];
      const near = (a: Box, b: Box) =>
        a.x1 - within < b.x2 && b.x1 - within < a.x2 && a.y1 - within < b.y2 && b.y1 - within < a.y2;
      const held = keptPills.size + keptPorts.size + guarded.size;
      for (const k of after.worse) {
        // The label itself, and the port labels by it that are not where they were.
        const touched = [k];
        for (let m = pillCount; m < after.bounds.length; m++) {
          if (m !== k && after.off[m] && near(after.bounds[m], after.bounds[k])) {
            touched.push(m);
          }
        }
        for (const m of touched) {
          if (m < pillCount && pass.movedPills[m]) {
            keptPills.add(m);
            continue;
          }
          // A port label first has its spot kept for it; then it is put
          // back there itself; the labels that moved there stay only if
          // both fail.
          if (m >= pillCount && !guarded.has(m)) {
            guarded.add(m);
            continue;
          }
          const where = [after.bounds[m], before.bounds[m]];
          if (m >= pillCount) {
            const { i, side, key } = portOwners[m - pillCount];
            const laidOut = portAt(asLaidOut, m);
            if (!keptPorts.has(key) && laidOut && after.off[m]) {
              keptPorts.set(key, laidOut);
              continue;
            }
            const home = homes[i]?.[side];
            if (home) {
              where.push(boundsOf(home));
            }
          }
          // Every label that moved to, or from, where this one is, was, or starts.
          pass.movedPills.forEach((moved, j) => {
            if (moved && j !== m && where.some((b) => near(pass.pills[j], b) || near(asLaidOut.pills[j], b))) {
              keptPills.add(j);
            }
          });
          pass.movedPorts.forEach((key) => {
            const j = placeOf.get(key)!;
            const laidOut = portAt(asLaidOut, j);
            if (j !== m && laidOut && where.some((b) => near(after.bounds[j], b) || near(before.bounds[j], b))) {
              keptPorts.set(key, laidOut);
            }
          });
        }
      }
      if (keptPills.size + keptPorts.size + guarded.size === held) {
        // Nothing more to keep this near: look further out, on the same pass.
        reach++;
        round--;
        continue;
      }
      pass = labelPass(
        keptPills,
        keptPorts,
        [...guarded].map((m) => before.shapes[m]),
        true,
        again,
        seen?.rounds[passes++]
      );
      keepRound();
      after = judged(pass);
    }
    if (after.worse.length === 0) {
      return pass;
    }
    // Settled: every label that is worse off goes back where it was laid
    // out, and with it every label that moved to or from there; then the
    // same for what that leaves worse off, each time from further around,
    // until nothing is. No label is looked for a new spot.
    const spots = pass.spots.slice();
    // Where the labels were laid out, looked up by place: the labels near
    // one are found in grids, not by going through all of them (#722).
    let laidOutIndex: { pills: BoxIndex; all: BoxIndex } | null = null;
    for (let reach = 0; after.worse.length > 0;) {
      if (reach === LABEL_REACH.length) {
        return asLaidOut;
      }
      const within = LABEL_REACH[reach];
      const near = (a: Box, b: Box) =>
        a.x1 - within < b.x2 && b.x1 - within < a.x2 && a.y1 - within < b.y2 && b.y1 - within < a.y2;
      let undone = 0;
      const putBack = (m: number) => {
        const { key } = portOwners[m - pillCount];
        const laidOut = portAt(asLaidOut, m);
        if (laidOut && after.off[m] && !keptPorts.has(key)) {
          keptPorts.set(key, laidOut);
          undone++;
        }
      };
      laidOutIndex ??= { pills: boxIndex(asLaidOut.pills), all: boxIndex(before.bounds) };
      const nowIndex = { pills: boxIndex(pass.pills), all: boxIndex(after.bounds) };
      for (const k of after.worse) {
        const where = [after.bounds[k], before.bounds[k]];
        for (const j of nearAnyOf(k, where, within, [nowIndex.pills, laidOutIndex.pills])) {
          const spot = spots[j];
          if (spot && (j === k || where.some((b) => near(pass.pills[j], b) || near(asLaidOut.pills[j], b)))) {
            spots[j] = null;
            undone++;
          }
        }
        for (const m of nearAnyOf(k, where, within, [nowIndex.all, laidOutIndex.all])) {
          if (
            m >= pillCount &&
            m < after.bounds.length &&
            (m === k || where.some((b) => near(after.bounds[m], b) || near(before.bounds[m], b)))
          ) {
            putBack(m);
          }
        }
      }
      if (undone === 0) {
        reach++;
        continue;
      }
      pass = passOf(spots, keptPorts, true, again.ports, seen?.rounds[passes++]?.ports);
      keepRound();
      after = judged(pass);
    }
    return pass;
  };
  // The layout with the port labels of links side by side in the order of
  // their lines (#722), kept only where no label is the worse for it
  // (worseOff, as the step judges a move) than in the layout without the
  // rule. A port label on the far side of its line can have the one spot a
  // value label would move to, and lines too close together leave no spot
  // that is both in order and clear: then being clear comes first, as it did
  // before. `ordered` is the layout with the rule, `found` what each of its
  // passes found.
  //
  // What this costs. Where the rule placed no label again, `ordered` is the
  // layout and nothing more is worked out. Otherwise the labels round the
  // ones placed again are looked at (`roundOf`, below). With no problem among
  // them none is worse off, and `ordered` is the layout again: one layout,
  // as before the rule. Only with a problem there is the layout without the
  // rule worked out, and each of its passes looks in what that pass of the
  // ordered one found: so it looks only at the labels that meet something
  // else in it, the ones by the labels placed again. Weighing the two looks
  // only at the labels of the round that can be worse off in one than in
  // the other (`differing`), each worked out once a layout (#722). While
  // a label round a placed-again one is worse off than in that layout, the
  // links whose placed-again labels are near it (within LABEL_REACH[1];
  // failing that, all of them) are left out of the rule, with the links
  // beside them, and the labels are laid out again, the same way:
  // ORDER_ROUNDS times at most, and then the map is drawn without the
  // rule. So a map costs 2 + ORDER_ROUNDS layouts at the very most, however
  // many links it has, and every one after the first looks only where it
  // differs from the first.
  //
  // What it does not do: tell beforehand that the rule cannot hold for a
  // pair. Lines closer together than a value label is tall are laid out
  // with the rule and then without it, and the first of the two is the
  // dearer (its labels look for room that is not there): about 2 ms a pair
  // in jsdom, the first time the map is drawn; a refresh looks in what that
  // found. Nothing known after the first pass tells such a pair from one
  // that the passes after it bring into order (tried: a placed-again label
  // under a value label that moved, one covered after the first pass, any
  // label round it worse off after the first pass; each leaves about 200 of
  // 6,480 pairs out of order that are in order now).
  const inLineOrder = (ordered: LabelPass, found: LayoutFound): LabelPass => {
    if (portOrder.held.size === 0) {
      return ordered;
    }
    const everyLink = () => new Set(resolvedLinks.map((_, i) => i));
    // The layout with the rule left out for the links of `exempt`. Whatever
    // asks for the port labels as laid out after it gets the ones of this layout.
    const layout = (exempt: Set<number>) => {
      portOrder.exempt = exempt;
      portLabelCache.laidOut = null;
      return clearedLabelLayout({ pills: clearMemo(), ports: clearMemo() }, null, found);
    };
    const close = (within: number) => (a: Box, b: Box) =>
      a.x1 - within < b.x2 && b.x1 - within < a.x2 && a.y1 - within < b.y2 && b.y1 - within < a.y2;
    type Labels = ReturnType<typeof placedLabels>;
    const pillCount = ordered.pills.length;
    const homes = portLabelHomes();
    // Where each label the rule placed again is in these layouts, and where
    // it starts (the box round that worked out once for every round).
    const homeBoxes = new Map<string, Box[]>();
    const boxesOf = (held: Set<string>, layouts: Labels[]): Map<string, Box[]> => {
      const placeOf = new Map(layouts[0].ports.map((key, n) => [key, pillCount + n]));
      const out = new Map<string, Box[]>();
      held.forEach((key) => {
        const [i, side] = key.split(':') as [string, 'A' | 'Z'];
        const m = placeOf.get(key);
        let home = homeBoxes.get(key);
        if (!home) {
          const spot = homes[+i]?.[side];
          homeBoxes.set(key, (home = spot ? [boundsOf(spot)] : []));
        }
        out.set(key, [...(m === undefined ? [] : layouts.map((l) => l.bounds[m])), ...home]);
      });
      return out;
    };
    // The labels round those boxes, by their place in a layout: the ones
    // drawn there in any of these layouts (within ORDER_REACH), and every
    // label of a link that passes there, wherever it is drawn. A label is
    // moved along its own link, so one that makes way for a label placed
    // again, or that would have the spot it has, is one of these however far
    // it goes; a label that is neither is where it would be without the rule.
    // Asked of one label at a time (#722), so only the labels that matter
    // are looked at: the boxes grown by ORDER_REACH in a grid, a link passes
    // there when one of its straight pieces meets one of them (as found in
    // the grid round the piece), and a label is drawn there when it is within
    // ORDER_REACH of one of the boxes in that grid round it.
    const roundOf = (boxes: Box[], layouts: Labels[]) => {
      const grown = boxes.map((b) => ({
        x1: b.x1 - ORDER_REACH,
        y1: b.y1 - ORDER_REACH,
        x2: b.x2 + ORDER_REACH,
        y2: b.y2 + ORDER_REACH,
      }));
      const index = boxIndex(grown);
      const passed = new Map<number, boolean>();
      const passes = (i: number): boolean => {
        let out = passed.get(i);
        if (out === undefined) {
          out = false;
          const d = resolvedLinks[i];
          const path = d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : [d.lineStartA, d.lineStartZ];
          for (let k = 1; k < path.length && !out; k++) {
            const [p, q] = [path[k - 1], path[k]];
            const len = Math.hypot(q.x - p.x, q.y - p.y);
            const met = index
              .near({ x1: Math.min(p.x, q.x), y1: Math.min(p.y, q.y), x2: Math.max(p.x, q.x), y2: Math.max(p.y, q.y) })
              .map((n) => grown[n]);
            const piece = { hw: len / 2, hh: 0.5, u: { x: (q.x - p.x) / len, y: (q.y - p.y) / len } };
            out = len > 0 && met.length > 0 && labelHitsBoxes({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, piece, met);
          }
          passed.set(i, out);
        }
        return out;
      };
      const near = close(ORDER_REACH);
      const drawnBy = (b: Box) => index.near(b).some((n) => near(b, boxes[n]));
      const { owners } = pillLabels();
      const linkOf = (k: number) => (k < pillCount ? owners[k].i : +layouts[0].ports[k - pillCount].split(':')[0]);
      return (k: number) => layouts.some((l) => drawnBy(l.bounds[k])) || passes(linkOf(k));
    };
    // The problem each of those labels has (labelTrouble), and one more. A
    // link joined to others at a connection node is one link with them, and
    // its lines are no problem to its labels: but the links beside a label's
    // own are other lines to a reader, joined or not. So a line of one of
    // those through the label is counted here, by how deep in it is: the
    // step cannot see it, and moves a label there as readily as anywhere.
    const chains = linkChains();
    const troubleOf = (labels: Labels, only: number[]): Trouble[] => {
      const trouble = labelTrouble(labels.placed, stepObstacles(), only);
      const { owners } = pillLabels();
      only.forEach((k) => {
        const i = k < pillCount ? owners[k].i : +labels.ports[k - pillCount].split(':')[0];
        const joined = linksBeside()[i].filter((j) => chains[j] === chains[i]);
        if (joined.length === 0) {
          return;
        }
        joined.forEach((j) => {
          const deep = lineInLabel(labels.shapes[k], j);
          if (deep > CLEAR_TOUCH) {
            trouble[k].crossed += deep;
          }
        });
      });
      return trouble;
    };
    // The problem of each label of a layout (troubleOf), each worked out once
    // (#722): the look at the labels round the ones placed again, and each
    // round below, ask for many of the same labels of the same layouts. A
    // label's problem is its own, whichever others are asked for with it.
    const known = new Map<Labels, Array<Trouble | undefined>>();
    const troubleIn = (labels: Labels, only: number[]): Array<Trouble | undefined> => {
      if (!orderFastPaths.on) {
        return troubleOf(labels, only);
      }
      const out = known.get(labels) ?? [];
      known.set(labels, out);
      const missing = only.filter((k) => !out[k]);
      if (missing.length > 0) {
        const trouble = troubleOf(labels, missing);
        missing.forEach((k) => (out[k] = trouble[k]));
      }
      return out;
    };
    const anyTrouble = (labels: Labels, only: number[]) => {
      const trouble = troubleIn(labels, only);
      return only.some((k) => trouble[k]!.covered + trouble[k]!.crossed !== 0);
    };
    const held = new Set(portOrder.held);
    let now = { pass: ordered, labels: placedLabels(ordered) };
    const every = (inRound: (k: number) => boolean) => now.labels.placed.flatMap((_, k) => (inRound(k) ? [k] : []));
    {
      // With a problem among the labels round the ones placed again, the
      // layout without the rule is worked out to weigh the two. Looked at
      // first: the value labels of the links placed again that are among
      // those, where one with a problem most often is (two lines too close
      // for both pills); then, with none, all of them.
      const inRound = roundOf([...boxesOf(held, [now.labels]).values()].flat(), [now.labels]);
      const heldLinks = new Set([...held].map((key) => +key.split(':')[0]));
      const first = pillLabels().owners.flatMap(({ i }, k) => (heldLinks.has(i) && inRound(k) ? [k] : []));
      if (!anyTrouble(now.labels, first) && !anyTrouble(now.labels, every(inRound))) {
        return ordered;
      }
    }
    const plain = layout(everyLink());
    const before = placedLabels(plain);
    // The labels that can be worse off in one layout than in another: the
    // ones drawn elsewhere or along another line in it, and the ones those
    // come near in either. Any other has the very same problem in both
    // (labelTrouble: what it meets of the map is the same, and so is every
    // label that can cover it, met in the same order), so it is not worse
    // off; only these are looked at, of the labels round the ones placed
    // again.
    const same = (a: PlacedLabel, b: PlacedLabel) =>
      a.shape.cx === b.shape.cx &&
      a.shape.cy === b.shape.cy &&
      a.shape.hw === b.shape.hw &&
      a.shape.hh === b.shape.hh &&
      a.shape.ux === b.shape.ux &&
      a.shape.uy === b.shape.uy &&
      a.along.x === b.along.x &&
      a.along.y === b.along.y;
    const differing = (a: Labels, b: Labels): number[] => {
      if (!orderFastPaths.on) {
        return a.placed.map((_, k) => k);
      }
      const out = new Set<number>();
      const index = boxIndex(a.bounds);
      a.placed.forEach((p, j) => {
        if (same(p, b.placed[j])) {
          return;
        }
        out.add(j);
        [a.bounds[j], b.bounds[j]].forEach((box) => {
          const q = { x1: box.x1 - 1, y1: box.y1 - 1, x2: box.x2 + 1, y2: box.y2 + 1 };
          index.near(q).forEach((k) => {
            const c = a.bounds[k];
            if (!(c.x2 < q.x1 || q.x2 < c.x1 || c.y2 < q.y1 || q.y2 < c.y1)) {
              out.add(k);
            }
          });
        });
      });
      return [...out].sort((x, y) => x - y);
    };
    const exempt = new Set<number>();
    for (let rounds = 0; ; rounds++) {
      const mine = boxesOf(held, [now.labels, before]);
      const inRound = roundOf([...mine.values()].flat(), [now.labels, before]);
      const only = differing(now.labels, before).filter(inRound);
      const [trouble, was] = [troubleIn(now.labels, only), troubleIn(before, only)];
      const worse = only.filter((k) => worseOff(trouble[k]!, was[k]!));
      if (worse.length === 0) {
        break;
      }
      const size = exempt.size;
      for (const within of [LABEL_REACH[1], Infinity]) {
        const near = close(within);
        mine.forEach((boxes, key) => {
          const i = +key.split(':')[0];
          if (
            !exempt.has(i) &&
            worse.some((k) => [now.labels.bounds[k], before.bounds[k]].some((b) => boxes.some((own) => near(b, own))))
          ) {
            [i, ...linksBeside()[i]].forEach((j) => exempt.add(j));
          }
        });
        if (exempt.size > size) {
          break;
        }
      }
      if (rounds === ORDER_ROUNDS || exempt.size === size || [...held].every((key) => exempt.has(+key.split(':')[0]))) {
        now = { pass: plain, labels: before };
        break;
      }
      const pass = layout(new Set(exempt));
      now = { pass, labels: placedLabels(pass) };
      portOrder.held.forEach((key) => held.add(key));
    }
    return now.pass;
  };
  const portLabelLayout = (): PortSpots => labelLayout().ports;
  // A render that lays no link label out keeps no layout: the one kept would
  // hold on to the map, nodes and links it was worked out for.
  if (hideValueLabels && !showPortLabels) {
    labelLayoutCache.delete(labelLayoutOwner);
  }

  // The viewer's own reduced-motion setting always applies. A map saved
  // with Respect Reduced Motion off used to animate for viewers who had
  // asked their system for less motion; the saved option is kept, so such
  // maps still load and save unchanged, but it no longer overrides them.
  const reducedMotion =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Whether traffic-flow particles are actually being painted this render —
  // the same gates the particle layer applies below. The built-in legend
  // keys off this so it never advertises "moving dots" while animation is
  // paused (reduced motion, edit mode, or timeline scrubbing).
  // `l?.`: a saved map can hold a null link (#581); skip it rather than
  // crash the panel.
  const animationConfigured =
    !!wm && ((wm.settings.animation?.enabled ?? false) || wm.links.some((l) => l?.animation === 'enabled'));
  const animationActive =
    animationConfigured &&
    !reducedMotion &&
    !((wm.settings.animation?.pauseInEditMode ?? true) && isEditMode) &&
    !(useTimeline && effectiveScrub !== null);
  // The links the particle layer animates: the eligible ones, up to the
  // cap, while animation runs. It also draws their ✕ badges when they are
  // down. Every other down link gets the same badges, static: one with
  // animation off, and one whose animation is paused for reduced motion or
  // the timeline, or is over the cap, so a link never loses its down mark
  // because it is not moving. Edit mode draws the static ones hidden, for
  // Export SVG to show, and the zone labels keep clear of them there too, so
  // the editor, the exported file and the viewer place them alike.
  const animatedLinks = animationActive
    ? resolvedLinks
        .filter((d) => animationEligible(wm, d))
        .slice(0, Math.max(0, wm.settings.animation?.maxAnimatedLinks ?? 100))
    : [];
  const staticDownLinks = wm
    ? resolvedLinks.filter((d) => d.isDown && d.nodes[0].id !== d.nodes[1].id && !animatedLinks.includes(d))
    : [];
  // Degraded links (#557) get ! badges at the spots a down link's ✕ badges
  // take, placed after them by the same rules, animated or not: traffic
  // still flows on a degraded link, and the badges say its state without
  // color.
  const degradedLinks = wm
    ? resolvedLinks.filter((d) => d.statusDegraded && !d.isDown && !d.statusUnknown && d.nodes[0].id !== d.nodes[1].id)
    : [];

  // Every down link's ✕ badges, by the key they are drawn under: the
  // animated links' first, then the static ones, the order they are drawn
  // in (downMarkerSpots places each link's clear of those before it). Placed
  // once per render, on first use: the zone labels keep clear of them, and
  // the render draws them.
  type BadgeSpots = { badgeR: number; spots: Array<{ t: number; at: Position }> };
  const badgeCache: { spots: Map<string, BadgeSpots> | null } = { spots: null };
  const downBadgeSpots = () => {
    if (!badgeCache.spots) {
      badgeCache.spots = new Map(
        [
          ...animatedLinks.filter((d) => d.isDown).map((d) => [d, `${d.id}-anim-down`] as const),
          ...staticDownLinks.map((d) => [d, `${d.id}-static-down`] as const),
          ...degradedLinks.map((d) => [d, `${d.id}-degraded`] as const),
        ].map(([d, key]) => {
          const badgeR = downBadgeRadius(d);
          return [key, { badgeR, spots: downMarkerSpots(d, badgeR) }];
        })
      );
    }
    return badgeCache.spots;
  };
  // A port label's text as boxes, in pieces about as long as it is tall: a
  // label turned with its link is covered closely, not by one box around it.
  const portLabelBoxes = (spot: PortLabelSpot, fs?: number): Box[] => {
    const { half, center, cos, sin } = portLabelShape(spot, fs);
    const pieces = Math.max(1, Math.ceil(half.hw / half.hh));
    const piece = half.hw / pieces;
    const rx = piece * Math.abs(cos) + half.hh * Math.abs(sin);
    const ry = piece * Math.abs(sin) + half.hh * Math.abs(cos);
    return Array.from({ length: pieces }, (_, k) => {
      const along = piece * (2 * k + 1) - half.hw;
      const x = center.x + along * cos;
      const y = center.y + along * sin;
      return { x1: x - rx, y1: y - ry, x2: x + rx, y2: y + ry };
    });
  };
  // Every port label's boxes as drawn, in link order, and a grid of them
  // (#722): what a ✕ badge keeps clear of, looked up near its link.
  const portBoxCache: { boxes: Box[] | null; index: BoxIndex | null } = { boxes: null, index: null };
  const portLabelBoxesNear = (query: Box): Box[] => {
    if (!portBoxCache.boxes || !portBoxCache.index) {
      portBoxCache.boxes = portLabelLayout().flatMap((p) =>
        [p?.A, p?.Z].flatMap((spot) => (spot ? portLabelBoxes(spot) : []))
      );
      portBoxCache.index = boxIndex(portBoxCache.boxes);
    }
    const boxes = portBoxCache.boxes;
    return portBoxCache.index.near(query).map((k) => boxes[k]);
  };
  // An arrowhead with its tip `tipAt` along a path.
  const arrowAt = (d: DrawnLink, path: Position[], tipAt: number) => {
    const base = pointAtPathLength(path, Math.max(0, tipAt - d.arrows.height));
    const tip = pointAtPathLength(path, tipAt);
    return { base, tip, polygon: getArrowPolygon(base, tip, d.arrows.height, d.arrows.width) };
  };
  // Where along its path a one-way link's arrowhead tip is drawn when its Z
  // node, laid out covering `own`, is drawn covering `grown`: as near the
  // node as takes `grown` to cover no more of the arrowhead than `own`
  // covers of it at the end of the path (see oneWayTipAt).
  const oneWayTipClearOf = (d: DrawnLink, path: Position[], own: Box[], grown: Box[]): number => {
    const length = pathTotalLength(path);
    const cover = (boxes: Box[], at: number) => {
      const { tip, polygon } = arrowAt(d, path, at);
      return boxes.reduce((sum, b) => sum + polygonAreaInBox([tip, polygon.p1, polygon.p2], b), 0);
    };
    const covered = cover(own, length);
    const fits = (at: number) => cover(grown, at) <= covered + 1e-9;
    // Never back past the arrowhead's own length from the A end.
    const least = Math.min(length, d.arrows.height);
    if (fits(length)) {
      return length;
    }
    // Back from the node, by half an arrowhead at a time, to the first spot
    // that fits. Not halved from the A end: a link bent round its node can
    // pass the node before its last bend, and that would find the first pass
    // and leave out the line after it (#722).
    const step = Math.max(1, d.arrows.height / 2);
    let [lo, hi] = [Math.max(least, length - step), length];
    while (lo > least && !fits(lo)) {
      [lo, hi] = [Math.max(least, lo - step), lo];
    }
    // The nearest spot to the node that fits, to well under a pixel; `least`
    // where none does.
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      [lo, hi] = fits(mid) ? [mid, hi] : [lo, mid];
    }
    return lo;
  };
  // Minimum Label Size (#545): each label as large as it can be drawn, up to
  // the floor, without adding an overlap or a clip the map has with the
  // option off (labelGrowth.ts). The map is laid out first, every label at
  // its own size, exactly as with the option off; then the labels grow where
  // there is room. Worked out on first use, and again only when what it
  // depends on changes (the map, its data, a dragged node, the panel's size,
  // the zoom), so a hover or a tooltip never works it out again.
  //
  // The link labels grow from where the clearance step left them
  // (labelLayout, #722): that step runs first, on the labels at their own
  // sizes, and knows nothing of the option, so its layout, what is kept of
  // it and what is held of it during a drag are those of the map with the
  // option off. The growth is worked out again whenever that layout is
  // another one (a waypoint let go changes the layout and nothing else
  // here), and takes from it only where the labels are: what a label says
  // is read from its link.
  const labelGrowth = (): LabelGrowth | null => {
    if (!wm || !(labelFloorUnits > 0)) {
      return null;
    }
    const key = [
      labelFloorUnits,
      labelScale,
      wm,
      nodes,
      links,
      width2,
      mapHeight,
      hideValueLabels,
      showPortLabels,
      animationActive,
      isEditMode,
      draggedNode,
      selectedNodeIds,
      hideValueLabels && !showPortLabels ? null : labelLayout(),
    ];
    const cached = labelGrowthCache.get(nodes);
    if (cached && cached.key.length === key.length && cached.key.every((v, k) => v === key[k])) {
      return cached.growth;
    }
    const floor = labelFloorUnits;
    const linkFont = wm.settings.fontSizing.link;
    // A label that grows or moves keeps a screen pixel from everything else.
    const gap = 1 / labelScale;
    type Spot = { pos: Position; textY: number } | null;
    type Kind = { node: number } | { value: string } | { port: string } | { arrow: number };
    const items: Array<GrowItem<Spot>> = [];
    const kinds: Kind[] = [];
    const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

    // Nodes: each with a drawn label grows round its centre, as MapNode
    // draws it. Every other node is in the way, at its size.
    const nodeItem = new Map<number, number>();
    const nodeLabelsShown = isLayerVisible(wm, 'nodeLabels');
    // What a node covers at a size, as drawn.
    const nodeShapesAt = new Map<number, (size: number) => Shape[]>();
    // A path as far as `at` along it.
    const pathUpTo = (path: Position[], at: number): Position[] => {
      let walked = 0;
      const upTo = path.filter((p, j) => {
        walked += j > 0 ? Math.hypot(p.x - path[j - 1].x, p.y - path[j - 1].y) : 0;
        return walked < at;
      });
      return [...upTo, pointAtPathLength(path, at)];
    };
    // The lines of its links a node, grown, must leave showing (#722): the
    // value labels' rule (showsItsLine, below), which they keep as they
    // grow, and a node that grows after them keeps too.
    const nodeLines = new Map<number, Array<(k: number, shapes: Shape[], around: Around) => boolean>>();
    // The same rule, by link: for a one-way arrowhead its node moves.
    const linkShows = new Map<number, (k: number, shapes: Shape[], around: Around) => boolean>();
    tempNodes.forEach((n) => {
      const boxes = boxesOf(n);
      if (boxes.length === 0) {
        return;
      }
      const own = n.fontSize ?? wm.settings.fontSizing.node;
      const grows = finite(own) && nodeLabelsShown && !n.isConnection && Boolean(n.label) && n.showLabel !== false;
      nodeItem.set(n.index, items.length);
      kinds.push({ node: n.index });
      // The node's box is sized from its own links only: the map with just
      // those draws it the same, without going through every link each time.
      const nodeWm = {
        ...wm,
        links: wm.links.filter((l) => isDrawableLink(l) && (l.nodes[0].id === n.id || l.nodes[1].id === n.id)),
      };
      const k = items.length;
      // Asked for at the same sizes on every pass: worked out once.
      const drawnAtSize = new Map<number, Shape[]>();
      const shapesAt = (size: number): Shape[] => {
        let shapes = drawnAtSize.get(size);
        if (!shapes) {
          shapes = nodeDrawnBoxes(atDrawnPosition(grownNode(tempNodes[n.index] ?? n, size)), nodeWm).map(boxShape);
          drawnAtSize.set(size, shapes);
        }
        return shapes;
      };
      nodeShapesAt.set(k, shapesAt);
      items.push({
        own,
        max: grows ? flooredFont(own, floor) : own,
        kind: 'node',
        first: true,
        start: { shapes: boxes.map(boxShape), spot: null },
        place: (size, around) => {
          const shapes = shapesAt(size);
          return nodeLines.get(k)?.some((shows) => !shows(k, shapes, around)) ? null : { shapes, spot: null };
        },
        carries: [],
      });
    });

    // Value labels: each takes the spot nearest its own, along its half of
    // its link, clear of everything around it (it moves off its node as #476
    // moves it, and round anything else in its way), so one with room where
    // it is laid out grows there. Its node carries it when it grows. The
    // port label at its end is not in its way: that one moves from the line
    // for it, as #480 moves it with the option off, and the value label
    // carries it; where it has nowhere it still reads with its link, the
    // value label moves on along its link past it, last (labelGrowth.ts,
    // tryGrow). A link's two value labels grow together, to one size,
    // while each has room; where one has none, the other grows on after,
    // within GROUP_SPREAD of it (#722, labelGrowth.ts). A label the collision
    // pass placed (#179) keeps that spot.
    const valueItem = new Map<string, number>();
    const portItem = new Map<string, number>();
    // The nodes that move a port label of another link's, by item (below).
    const portPushers = new Map<number, Set<number>>();
    // The marks (below): first those the value labels keep clear of, the
    // arrowheads and colour splits (`marksFor.pills` of them, each with the
    // labels it is in the way of: `pillMarkOf`); then the lines and
    // arrowheads of every link as the clearance step has them (`linkMarks`),
    // each in the way of the labels it is a problem for by that step's rule
    // (inTheWayOf): the labels grow from where it cleared them, and do not
    // grow or move back onto what it cleared them of. And the one-way
    // arrowheads that move: items, each by the link it is on, the ones
    // value labels keep clear of in `movingArrowOf`.
    const chains = linkChains();
    const segments = linkSegments();
    const linkMarks: Obstacle[] = clearanceObstacles().filter((o) => o.kind === 'line' || o.kind === 'arrow');
    const marksFor = { pills: 0 };
    const movingArrowItem = new Map<number, number>();
    // How far along its link the tip of each such arrowhead is, by shape.
    const tipsAt = new WeakMap<Shape, number>();
    // An arrowhead (`part` 1) and a colour split (`part` 0), the point where
    // a link's two colours meet, are in the way of the value labels of every
    // other link. Not of its own link's (#722): a value label grows over
    // them as it did before labels kept clear of marks, and is drawn no
    // smaller for them. At its own size, moved by its node as that grows, a
    // pill may cover any part of its own arrowheads but all of one
    // (coversWhole): its node is not held back for them.
    const marks: Shape[] = [];
    const pillMarkOf: Array<{ chain: number; part: number }> = [];
    const pillMarkIndex: { index: BoxIndex | null } = { index: null };
    const pillMarksNear = (query: Box): number[] =>
      (pillMarkIndex.index ??= boxIndex(marks.slice(0, marksFor.pills).map(shapeBounds))).near(query);
    const movingArrowOf = new Map<number, { chain: number }>();
    const inPillsWay = (of: { chain: number } | undefined, chain: number) => of !== undefined && of.chain !== chain;
    // Whether a pill covers all of an arrowhead (the shape of all of it):
    // its tip and both corners of its base.
    const coversWhole = (pill: Shape, head: Shape): boolean => {
      const [bx, by] = [head.cx - head.ux * head.hw, head.cy - head.uy * head.hw];
      return [
        { x: head.cx + head.ux * head.hw, y: head.cy + head.uy * head.hw },
        { x: bx - head.uy * head.hh, y: by + head.ux * head.hh },
        { x: bx + head.uy * head.hh, y: by - head.ux * head.hh },
      ].every(
        (p) =>
          Math.abs((p.x - pill.cx) * pill.ux + (p.y - pill.cy) * pill.uy) <= pill.hw &&
          Math.abs((p.y - pill.cy) * pill.ux - (p.x - pill.cx) * pill.uy) <= pill.hh
      );
    };
    // Whether a value label hides more of the tip half of its one-way link's
    // arrowhead than it does as laid out (`start`, over `laidOut`): what is
    // left without it does not say which way the traffic runs (#722).
    const tipHalf = (head: Shape): Shape => ({
      ...head,
      cx: head.cx + (head.ux * head.hw) / 2,
      cy: head.cy + (head.uy * head.hw) / 2,
      hw: head.hw / 2,
    });
    const hidesTip = (pill: Shape, start: Shape, head: Shape, laidOut: Shape): boolean => {
      const depth = shapeDepth(tipHalf(head), pill);
      return depth > CLEAR_TOUCH && !coversWhole(start, laidOut) && depth > shapeDepth(tipHalf(laidOut), start) + 1e-6;
    };
    // The link each value label is on, by item.
    const valueChain = new Map<number, number>();
    // The value labels laid out off their link's line as near another
    // link's line or arrowhead, by item: read with that link.
    const strayValues = new Set<number>();
    // Each port label's own line, by item: a point on it, the way it runs,
    // and the link it is on.
    const portLine = new Map<number, { on: Position; along: Position; chain: number }>();
    // The furthest any port label's text has been from its line, as laid
    // out or placed in a step tried: its room reaches no further than that
    // from its text (a spot it is not read with its link at is not placed). A
    // pill looks that much further round it for the rooms it may reach
    // into, as the text can be well clear of it while the room is not.
    const portRoomReach = { most: 0 };
    const widenBox = (b: Box, by: number): Box => ({ x1: b.x1 - by, y1: b.y1 - by, x2: b.x2 + by, y2: b.y2 + by });
    const boxesMeet = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
    const boxWithin = (a: Box, b: Box) => a.x1 >= b.x1 && a.y1 >= b.y1 && a.x2 <= b.x2 && a.y2 <= b.y2;
    // The room between a port label's text and its own line (#722): bare
    // text is read with the line it is by, and with what lies between the
    // two. Null for a label on its line.
    const roomToItsLine = (text: Shape, line: { on: Position; along: Position }): Shape | null => {
      const run = (text.cx - line.on.x) * line.along.x + (text.cy - line.on.y) * line.along.y;
      const foot = { x: line.on.x + line.along.x * run, y: line.on.y + line.along.y * run };
      const off = Math.hypot(text.cx - foot.x, text.cy - foot.y);
      const half = (off - text.hh) / 2;
      if (!(half > 0)) {
        return null;
      }
      return {
        cx: foot.x + ((text.cx - foot.x) / off) * half,
        cy: foot.y + ((text.cy - foot.y) / off) * half,
        hw: text.hw,
        hh: half,
        ux: text.ux,
        uy: text.uy,
      };
    };
    // The lines and arrowheads near a box, looked up in a grid of them.
    const linkMarkIndex: { index: BoxIndex | null } = { index: null };
    const otherLinksNear = (query: Box): Obstacle[] =>
      (linkMarkIndex.index ??= boxIndex(linkMarks.map((o) => shapeBounds(o.shape))))
        .near(query)
        .map((k) => linkMarks[k]);
    // Whether a line or arrowhead of a link other than `chain` is as near
    // `at` as `own`: text there is read with that link (#722). For a port
    // label, given its segment of a link through VIA points, the link's
    // other segments count as another link's lines, as for the clearance
    // step (linkSegments): the next one past a VIA point runs on another way.
    const nearAnotherLink = (at: Position, own: number, chain: number, segment?: number): boolean =>
      otherLinksNear({ x1: at.x - own, y1: at.y - own, x2: at.x + own, y2: at.y + own }).some((o) => {
        if (o.link === chain && (segment === undefined || o.segment === undefined || o.segment === segment)) {
          return false;
        }
        const l = o.shape;
        const along = (at.x - l.cx) * l.ux + (at.y - l.cy) * l.uy;
        const on = Math.max(-l.hw, Math.min(l.hw, along));
        return Math.hypot(at.x - l.cx - l.ux * on, at.y - l.cy - l.uy * on) <= own + 1e-6;
      });
    // A link drawn through VIA points is several drawn links, one a piece:
    // its pieces' value labels are one group, under its first piece.
    const pieceInto = new Map<string, number>();
    resolvedLinks.forEach((d, i) => {
      if (tempNodes[d.target.index]?.isConnection && !pieceInto.has(d.target.id)) {
        pieceInto.set(d.target.id, i);
      }
    });
    const wholeLink = (i: number): number => {
      let first = i;
      for (let hops = 0; hops < resolvedLinks.length; hops++) {
        const before = pieceInto.get(resolvedLinks[first].source.id);
        if (before === undefined || before === first || !tempNodes[resolvedLinks[first].source.index]?.isConnection) {
          break;
        }
        first = before;
      }
      return first;
    };
    // The room between a port label's text and its line, once a shape of
    // that label's text: every pill near it asks for it, and boxesOfShape
    // cuts the same room once.
    const roomsOfText = new WeakMap<Shape, Shape | null>();
    const roomOfText = (text: Shape, line: { on: Position; along: Position }): Shape | null => {
      let room = roomsOfText.get(text);
      if (room === undefined) {
        room = roomToItsLine(text, line);
        roomsOfText.set(text, room);
      }
      return room;
    };
    // A turned shape cut into level boxes (shapeBoxes), once: a mark keeps
    // its shape through the pass, and is asked for by every label near it.
    const cutShapes = new WeakMap<Shape, Box[]>();
    const boxesOfShape = (s: Shape): Box[] => {
      let boxes = cutShapes.get(s);
      if (!boxes) {
        boxes = shapeBoxes(s);
        cutShapes.set(s, boxes);
      }
      return boxes;
    };
    // All a node covers at its largest, by item.
    const nodeReaches = new Map<number, Shape[]>();
    const nodeReach = (k: number): Shape[] => {
      let shapes = nodeReaches.get(k);
      if (!shapes) {
        shapes = nodeShapesAt.get(k)?.(items[k].max) ?? items[k].start.shapes;
        nodeReaches.set(k, shapes);
      }
      return shapes;
    };
    if (!hideValueLabels && finite(linkFont)) {
      resolvedLinks.forEach((d, i) => {
        const shown = (['A', 'Z'] as const).filter((side) => showsValueLabel(d, side));
        const path = d.pathPoints && d.pathPoints.length > 2 ? d.pathPoints : [d.lineStartA, d.lineStartZ];
        const length = pathTotalLength(path);
        // Where each label is as the growth starts: how far along the link.
        const homes = shown.map((side) => pathFractionOf(path, valueLabelPoint(d, side)) * length);
        // What of its line shows between its nodes (#722). Grown, its value
        // labels together leave LINE_SHOWS_PX of it in one piece, or an
        // arrowhead's length where that is more: two pills over all of a
        // short link hide its colour, what a weathermap is for. A link they
        // leave less of as laid out, at their own size, is too short for
        // that: there they grow as before. A piece of a link through VIA
        // points that ends at one has no arrowheads, and is not looked at;
        // the last piece, from one to the far node, has the link's
        // arrowheads and colour split, and is.
        const linePills: Array<{ k: number; shapeAt: (at: Position, size: number) => Shape }> = [];
        const endNodes = [d.source.index, d.target.index]
          .map((n) => nodeItem.get(n))
          .filter((k): k is number => k !== undefined);
        const between = length > 0 && !tempNodes[d.target.index]?.isConnection;
        let line: { need: number; free: number[]; box: Box } | undefined;
        const origin = { x: 0, y: 0 };
        // Whether it shows as much with item `k`, a value label of the link
        // or a node at its end, drawn as `shapes`, and the rest where they
        // are. A node that grows after the labels keeps to it too, while one
        // of them is grown: at their own size they are laid out as before
        // the option.
        const showsItsLine = (k: number, shapes: Shape[], around: Around): boolean => {
          if (!between) {
            return true;
          }
          const ofLink = linePills.some((p) => p.k === k);
          const want = Math.max(LINE_SHOWS_PX * gap, d.arrows.height);
          line ??= {
            need:
              Math.max(
                0,
                ...uncoveredStretches(path, [
                  ...endNodes.flatMap((n) => items[n].start.shapes),
                  ...linePills.map((p) => items[p.k].start.shapes[0]),
                ])
              ) >=
              want - 1e-6
                ? want
                : 0,
            // With its nodes at their largest.
            free: uncoveredStretches(
              movingArrowItem.has(i)
                ? pathUpTo(
                    path,
                    oneWayTipClearOf(
                      d,
                      path,
                      items[endNodes[endNodes.length - 1]].start.shapes.map(shapeBounds),
                      nodeReach(endNodes[endNodes.length - 1]).map(shapeBounds)
                    )
                  )
                : path,
              endNodes.flatMap(nodeReach)
            ),
            // All of its line, and its value labels where they are laid out:
            // one far off it (a Label Offset past its end) counts as grown
            // when it is, wherever it is drawn.
            box: widenBox(
              [
                ...path,
                ...linePills.map((p) => ({ x: items[p.k].start.shapes[0].cx, y: items[p.k].start.shapes[0].cy })),
              ]
                .map((p) => ({ x1: p.x, y1: p.y, x2: p.x, y2: p.y }))
                .reduce((all, p) => ({
                  x1: Math.min(all.x1, p.x1),
                  y1: Math.min(all.y1, p.y1),
                  x2: Math.max(all.x2, p.x2),
                  y2: Math.max(all.y2, p.y2),
                })),
              gap +
                Math.max(0, ...linePills.map((p) => Math.max(p.shapeAt(origin, items[p.k].max).hw, items[p.k].max + 1)))
            ),
          };
          if (!(line.need > 0)) {
            return true;
          }
          // A pill covers no more of a straight line than its diagonal, and
          // leaves one piece more at most: what is left shows in one of
          // them. Over a bend it covers some of both sides, and can leave
          // more pieces: there it is worked out, below.
          const across = (sh: Shape) => 2 * Math.hypot(sh.hw, sh.hh);
          const left = linePills.reduce(
            (sum, p) => sum - (p.k === k ? across(shapes[0]) : across(p.shapeAt(origin, items[p.k].max))),
            line.free.reduce((sum, piece) => sum + piece, 0)
          );
          if (path.length === 2 && left / (line.free.length + 2) >= line.need) {
            return true;
          }
          const isGrown = (item: number, pill: Shape) => pill.hh > items[item].start.shapes[0].hh + 1e-6;
          const over = k === movingArrowItem.get(i) ? [] : [...shapes];
          let grown = ofLink && isGrown(k, shapes[0]);
          // Its line ends at its arrowhead's tip, where a node moves that.
          const arrowK = movingArrowItem.get(i);
          let head = k === arrowK ? shapes[0] : undefined;
          around(
            line.box,
            (item, _inWay, found) => {
              const pill = linePills.some((p) => p.k === item);
              if (pill || endNodes.includes(item)) {
                over.push(...found);
                grown ||= pill && isGrown(item, found[0]);
              } else if (item === arrowK) {
                head ??= found[0];
              }
              return false;
            },
            true
          );
          const tipAt = head && tipsAt.get(head);
          const drawn = tipAt === undefined || tipAt >= length ? path : pathUpTo(path, tipAt);
          return !grown || Math.max(0, ...uncoveredStretches(drawn, over)) >= line.need - 1e-6;
        };
        if (shown.length > 0) {
          linkShows.set(i, showsItsLine);
          endNodes.forEach((n) => nodeLines.set(n, [...(nodeLines.get(n) ?? []), showsItsLine]));
        }
        // A label's part of the link. A piece that ends at a VIA point has
        // no arrowheads, and one label: all of it. Else the half it is laid
        // out in, which Label Offset can make either, and in that half the
        // side it is laid out on of the point where the link's two colours
        // meet, which Arrow Meet Point moves off the middle: grown, it still
        // reads as the value of the direction it is by. One laid out on the
        // middle, or on that point, is on its own side of it.
        const middle = length / 2;
        const meet = d.singleDirection ? middle : (Math.min(95, Math.max(5, d.arrowMeetPercent ?? 50)) / 100) * length;
        const parts = shown.map((side, s): [number, number] => {
          const before = (at: number) => (Math.abs(homes[s] - at) > 1e-6 ? homes[s] < at : side === 'A');
          const [from, to] = before(middle) ? [0, middle] : [middle, length];
          return tempNodes[d.target.index]?.isConnection
            ? [0, length]
            : before(meet)
              ? [from, Math.min(to, meet)]
              : [Math.max(from, meet), to];
        });
        // Both labels laid out in one part (Label Offset puts them where it
        // says): each has its side of the point midway between them, and
        // they stay in the order they are laid out in. Neither moves past
        // the other, or to the far side of it.
        if (parts.length === 2 && Math.max(parts[0][0], parts[1][0]) < Math.min(parts[0][1], parts[1][1]) - 1e-6) {
          const between = (homes[0] + homes[1]) / 2;
          const first = homes[0] <= homes[1] ? 0 : 1;
          parts[first][1] = Math.min(parts[first][1], between);
          parts[1 - first][0] = Math.max(parts[1 - first][0], between);
        }
        shown.forEach((side, s) => {
          const text = `${d.sides[side].currentText}`;
          // As wide as the clearance step takes it (steadyPillWidth): a
          // refresh that changes the digits, not how many there are, gives
          // the same shapes, so the same sizes and spots, and nothing jumps.
          // Its width at a size is asked for at every spot it is tried at:
          // measured once.
          const halfWidths = new Map<number, number>();
          const halfWidth = (size: number): number => {
            let hw = halfWidths.get(size);
            if (hw === undefined) {
              hw = steadyPillWidth(text, size) / 2 + 1;
              halfWidths.set(size, hw);
            }
            return hw;
          };
          const shapeAt = (at: Position, size: number): Shape => ({
            cx: at.x,
            cy: at.y,
            hw: halfWidth(size),
            hh: size + 1,
            ux: 1,
            uy: 0,
          });
          const own = valueLabelPoint(d, side);
          const nodeK = nodeItem.get(side === 'A' ? d.source.index : d.target.index);
          const solved = collisionOffsets?.has(`${d.id}:${side}`) ?? false;
          const home = homes[s];
          const onPath = length > 0 ? pointAtPathLength(path, home) : own;
          const offItsLine = Math.hypot(own.x - onPath.x, own.y - onPath.y) > 1e-6;
          // Laid out off its line (moved off it to be clear, or past an end
          // of its link) as near another link's line or arrowhead as its own
          // line: read with that link, it cuts its own link's port labels
          // off from their line as another link's would (#722).
          const stray = offItsLine && nearAnotherLink(own, Math.hypot(own.x - onPath.x, own.y - onPath.y), chains[i]);
          // Of its part of the link, the stretch it may be drawn on: no
          // further from where the link's settings lay it out than the
          // clearance step moves a label (MAX_PILL_SLIDE), so on a long
          // link it stays by where its user put it.
          const laidOutAt = pathFractionOf(path, valueLabelHome(d, side)) * length;
          const lo = Math.min(home, Math.max(parts[s][0], laidOutAt - MAX_PILL_SLIDE));
          const hi = Math.max(home, Math.min(parts[s][1], laidOutAt + MAX_PILL_SLIDE));
          // The box round that stretch: a pill on it is inside the box, a
          // pill's half-sizes wider all round.
          const stretch = [
            length > 0 ? pointAtPathLength(path, lo) : own,
            length > 0 ? pointAtPathLength(path, hi) : own,
          ];
          for (let p = 1, walked = 0; p < path.length - 1; p++) {
            walked += Math.hypot(path[p].x - path[p - 1].x, path[p].y - path[p - 1].y);
            if (walked > lo && walked < hi) {
              stretch.push(path[p]);
            }
          }
          const stretchBox = {
            x1: Math.min(...stretch.map((p) => p.x)),
            y1: Math.min(...stretch.map((p) => p.y)),
            x2: Math.max(...stretch.map((p) => p.x)),
            y2: Math.max(...stretch.map((p) => p.y)),
          };
          // The ways its link runs over the stretch it may be drawn on: a
          // line that runs along one of them runs along the pill.
          const runs: Position[] = [];
          for (let p = 1, walked = 0; p < path.length; p++) {
            const len = Math.hypot(path[p].x - path[p - 1].x, path[p].y - path[p - 1].y);
            if (len > 0 && walked < hi + 1e-9 && walked + len > lo - 1e-9) {
              runs.push({ x: (path[p].x - path[p - 1].x) / len, y: (path[p].y - path[p - 1].y) / len });
            }
            walked += len;
          }
          // The arrowheads and colour splits in its way that it covers as
          // laid out, and how deep (#722). It grows only clear of them; at
          // its own size, as its node grows and it makes way, they are in
          // its way only deeper: it covers them no further than with the
          // option off, and its node is not held back for them.
          let covered: Map<number, number> | undefined;
          const coveredAsLaidOut = (): Map<number, number> => {
            if (!covered) {
              const start = shapeAt(own, linkFont);
              covered = new Map();
              for (const m of pillMarksNear(shapeBounds(start))) {
                const depth = shapeDepth(marks[m], start);
                if (inPillsWay(pillMarkOf[m], chains[i]) && depth > CLEAR_TOUCH) {
                  covered.set(m, depth);
                }
              }
            }
            return covered;
          };
          const noDeeper = (pill: Shape, size: number): boolean =>
            Array.from(coveredAsLaidOut()).every(
              ([m, depth]) => !(shapeDepth(marks[m], pill) > (size > linkFont ? CLEAR_TOUCH : depth + 1e-6))
            );
          const self = { kind: 'value' as const, link: chains[i] };
          const lineInWay = new Map<number, boolean>();
          const clearOfMarks = (mark: number, moving: boolean): boolean => {
            if (moving) {
              return inPillsWay(movingArrowOf.get(mark), chains[i]);
            }
            if (mark < marksFor.pills) {
              return inPillsWay(pillMarkOf[mark], chains[i]) && !coveredAsLaidOut().has(mark);
            }
            // An arrowhead is one of the marks before these.
            const o = linkMarks[mark - marksFor.pills];
            if (!o || o.kind !== 'line') {
              return false;
            }
            let inWay = lineInWay.get(mark);
            if (inWay === undefined) {
              // A line that runs along its link, as for the clearance
              // step: one that only crosses it is drawn under the pill, and
              // hides nothing. But a pill that step moved off its own line
              // grows away from it, toward what is beside it: there any
              // other link's line it is clear of as laid out is in its
              // way, or it ends nearer that line than its own.
              inWay =
                runs.some((dir) => inTheWayOf(self, dir, o)) ||
                (offItsLine && o.link !== chains[i] && !(shapeDepth(o.shape, shapeAt(own, linkFont)) > CLEAR_TOUCH));
              lineInWay.set(mark, inWay);
            }
            return inWay;
          };
          // Whether a pill grown where it is, not along its link, reaches
          // into the room between another link's port label and that
          // label's line, which it is not in at its own size, both as laid
          // out (#722): a port label its node moved holds the room it now
          // has.
          const intoARoom = (pill: Shape, around: Around): boolean => {
            const start = shapeAt(own, linkFont);
            let into = false;
            around(
              widenBox(shapeBounds(pill), portRoomReach.most),
              (item, _inWay, shapes) => {
                const line = portLine.get(item);
                if (!into && line && line.chain !== chains[i]) {
                  const room = roomOfText(shapes[0], line);
                  const roomAsLaidOut = roomOfText(items[item].start.shapes[0], line);
                  into =
                    room !== null &&
                    shapeDepth(room, pill) > CLEAR_TOUCH &&
                    !(roomAsLaidOut !== null && shapeDepth(roomAsLaidOut, start) > CLEAR_TOUCH);
                }
                return false;
              },
              true
            );
            return into;
          };
          // What never moves (the ✕ badges and the marks) in its way that
          // it can reach on its stretch at its largest, with each one's box:
          // looked up once, as whether one is in its way does not turn on
          // its size (clearOfMarks). Each step it tries then looks only for
          // the labels and nodes about it, not the lines of every link that
          // crosses its stretch (#722).
          let stillInWay: Array<{ shape: Shape; box: Box }> | undefined;
          const stillNear = (around: Around) => {
            if (!stillInWay) {
              const list: Array<{ shape: Shape; box: Box }> = [];
              const largest = shapeAt(own, items[k].max);
              around(
                {
                  x1: stretchBox.x1 - largest.hw - gap,
                  y1: stretchBox.y1 - largest.hh - gap,
                  x2: stretchBox.x2 + largest.hw + gap,
                  y2: stretchBox.y2 + largest.hh + gap,
                },
                (item, inWay, shapes) => {
                  if (item < 0 && inWay()) {
                    shapes.forEach((shape) => list.push({ shape, box: shapeBounds(shape) }));
                  }
                  return false;
                }
              );
              stillInWay = list;
            }
            return stillInWay;
          };
          // The tip of a one-way link's one arrowhead, laid out or where its
          // node has moved it: the label moves along the link off it, and
          // so grows. One laid out over all of the arrowhead stays.
          const tipInItsWay = (reach: Box, around: Around): Shape[] => {
            const arrowK = movingArrowItem.get(i);
            const m = pillMarksNear(reach).find(
              (mark) => pillMarkOf[mark].chain === chains[i] && pillMarkOf[mark].part === 1
            );
            const laidOut = arrowK === undefined ? m !== undefined && marks[m] : items[arrowK].start.shapes[0];
            if (!d.singleDirection || !laidOut || coversWhole(shapeAt(own, linkFont), laidOut)) {
              return [];
            }
            return arrowK === undefined
              ? [tipHalf(laidOut)]
              : around(reach, (item) => item === arrowK, true).map(tipHalf);
          };
          const placeAt = (size: number, around: Around, stays?: ReadonlySet<number>) => {
            const ownShape = shapeAt(own, size);
            if (solved || !(length > 0)) {
              return intoARoom(ownShape, around) ? NO_ROOM : { shapes: [ownShape], spot: { pos: own, textY: 0 } };
            }
            // One moved off its line to be clear (#722) grows away from the
            // line: the edge it turns to what it moved clear of stays.
            if (offItsLine) {
              const dir = directionAtPathLength(path, home);
              const reachAcross = (s: Shape) => s.hw * Math.abs(dir.y) + s.hh * Math.abs(dir.x);
              const off = Math.hypot(own.x - onPath.x, own.y - onPath.y);
              const more = (reachAcross(ownShape) - reachAcross(shapeAt(own, linkFont))) / off;
              const at = { x: own.x + (own.x - onPath.x) * more, y: own.y + (own.y - onPath.y) * more };
              const pill = shapeAt(at, size);
              // Read with its own link as laid out, it does not grow to
              // where another link's line is as near it (#722).
              if (!stray && nearAnotherLink(at, Math.hypot(at.x - onPath.x, at.y - onPath.y), chains[i])) {
                return null;
              }
              return intoARoom(pill, around) ? null : { shapes: [pill], spot: { pos: at, textY: 0 } };
            }
            // All a pill on its stretch of the link can be near: what is
            // in the way anywhere else on the map is not looked at (on a
            // map of long links that is nearly every other line, #722).
            const reach = {
              x1: stretchBox.x1 - ownShape.hw - gap,
              y1: stretchBox.y1 - ownShape.hh - gap,
              x2: stretchBox.x2 + ownShape.hw + gap,
              y2: stretchBox.y2 + ownShape.hh + gap,
            };
            // A label turned with its link is in the way where its text
            // is, not all over the box around it (#722). And the room
            // between another link's port label and that label's line is
            // in its way, whether it grows with its link's other labels or
            // alone: a pill there cuts the label off from its line, and it
            // takes only room nothing else is read with. Its own port label
            // is in its way only where that has nowhere readable to move to
            // (`stays`): then it moves on along its link past it.
            const portK = portItem.get(`${i}:${side}`);
            const rooms: Shape[] = [];
            const inItsWay = around(
              widenBox(reach, portRoomReach.most),
              (item, inWay, shapes) => {
                const line = portLine.get(item);
                if (line && line.chain !== chains[i]) {
                  const room = roomOfText(shapes[0], line);
                  if (room) {
                    rooms.push(room);
                  }
                }
                return (
                  (item !== portK || stays?.has(item) === true) &&
                  shapes.some((shape) => boxesMeet(shapeBounds(shape), reach)) &&
                  inWay()
                );
              },
              true
            );
            for (const { shape, box } of stillNear(around)) {
              if (boxesMeet(box, reach)) {
                inItsWay.push(shape);
              }
            }
            inItsWay.push(...tipInItsWay(reach, around));
            const boxes: Box[] = [];
            const coveredMarks = size > linkFont ? Array.from(coveredAsLaidOut().keys()).map((m) => marks[m]) : [];
            for (const shapes of [inItsWay, rooms, coveredMarks]) {
              for (const shape of shapes) {
                for (const b of boxesOfShape(shape)) {
                  if (b.x1 < reach.x2 && b.x2 > reach.x1 && b.y1 < reach.y2 && b.y2 > reach.y1) {
                    boxes.push(b);
                  }
                }
              }
            }
            const t = nearestClearAlong(path, home, lo, hi, ownShape.hw, ownShape.hh, boxes, gap);
            // Nowhere on its part of the link at this size: it does not grow
            // to it. Larger, or with more in its way, no more of it is clear.
            if (t === null) {
              return NO_ROOM;
            }
            const at = t === home ? own : pointAtPathLength(path, t);
            return { shapes: [shapeAt(at, size)], spot: { pos: at, textY: 0 } };
          };
          // At its own size, it covers none of its own link's arrowheads
          // whole that it does not as laid out. At any size, it leaves the
          // tip of a one-way link's one arrowhead showing (hidesTip).
          const coversAnArrowhead = (pill: Shape, size: number): boolean => {
            if (size > linkFont && !d.singleDirection) {
              return false;
            }
            const start = shapeAt(own, linkFont);
            return pillMarksNear(shapeBounds(pill)).some(
              (m) =>
                pillMarkOf[m].chain === chains[i] &&
                pillMarkOf[m].part === 1 &&
                (d.singleDirection
                  ? hidesTip(pill, start, marks[m], marks[m])
                  : coversWhole(pill, marks[m]) && !coversWhole(start, marks[m]))
            );
          };
          // The same for a one-way arrowhead that its node moves as it
          // grows, where it is now: covered, it would also hold that node
          // back, for all its links.
          const coversMovingArrowhead = (pill: Shape, around: Around): boolean => {
            const arrowK = movingArrowItem.get(i);
            if (arrowK === undefined) {
              return false;
            }
            const start = shapeAt(own, linkFont);
            const laidOut = items[arrowK].start.shapes[0];
            return (
              around(
                shapeBounds(pill),
                (item, _inWay, shapes) => item === arrowK && hidesTip(pill, start, shapes[0], laidOut),
                true
              ).length > 0
            );
          };
          const place = (size: number, around: Around, _alone: boolean, stays?: ReadonlySet<number>) => {
            const placed = placeAt(size, around, stays);
            if (placed === null || placed === NO_ROOM) {
              return placed;
            }
            if (!noDeeper(placed.shapes[0], size)) {
              return null;
            }
            const pill = placed.shapes[0];
            if (coversAnArrowhead(pill, size) || coversMovingArrowhead(pill, around)) {
              return null;
            }
            return showsItsLine(k, [pill], around) ? placed : null;
          };
          const k = items.length;
          linePills[s] = { k, shapeAt };
          valueItem.set(`${i}:${side}`, k);
          valueChain.set(k, chains[i]);
          if (stray) {
            strayValues.add(k);
          }
          kinds.push({ value: `${i}:${side}` });
          items.push({
            own: linkFont,
            max: flooredFont(linkFont, floor),
            kind: 'value',
            evenIn: wholeLink(i),
            group: `${wholeLink(i)}`,
            clearOfMarks,
            start: { shapes: [shapeAt(own, linkFont)], spot: { pos: own, textY: 0 } },
            place,
            carries: [],
          });
          if (nodeK !== undefined) {
            items[nodeK].carries!.push(k);
          }
        });
      });
    }

    // Port labels: each keeps its end at its node and its edge along the
    // link where they are, so it grows along the link away from the node and
    // away from the line. It moves on along the link only off its own node,
    // as that grows, by no more than its own length: it stays by its node,
    // and a label with something else in its way there grows no further
    // (#722: one that moved on past a neighbour ended in the middle of its
    // link). It moves further from the line off a value label, as #480 moves
    // it, by no more than PORT_LIFT_EMS. Its node and its value label carry
    // it when they grow.
    if (showPortLabels && finite(linkFont)) {
      portLabelLayout().forEach((spots, i) => {
        (['A', 'Z'] as const).forEach((side) => {
          const laid = spots?.[side];
          if (!laid) {
            return;
          }
          const d = resolvedLinks[i];
          // The text its link has now: the layout kept may be an earlier
          // render's, worked out for a text as wide at the labels' own size.
          const spot: PortLabelSpot = { ...laid, text: d.sides[side].portLabel ?? laid.text };
          const nodeK = nodeItem.get(side === 'A' ? d.source.index : d.target.index);
          // As portLabelShape has it. Its text and the way it runs stay the
          // same as it grows and moves, so its width is measured once a size
          // and its angle is worked out once.
          const textWidths = new Map<number, number>();
          const textWidth = (size: number): number => {
            let width = textWidths.get(size);
            if (width === undefined) {
              width = measureText(spot.text, size).width;
              textWidths.set(size, width);
            }
            return width;
          };
          const cos = Math.cos((spot.angle * Math.PI) / 180);
          const sin = Math.sin((spot.angle * Math.PI) / 180);
          const shapeAt = (at: PortLabelSpot, size: number): Shape => {
            const across = at.textY - 0.3 * size;
            return {
              cx: at.pos.x - across * sin,
              cy: at.pos.y + across * cos,
              hw: textWidth(size) / 2 + 1,
              hh: size / 2,
              ux: cos,
              uy: sin,
            };
          };
          const ownWidth = textWidth(linkFont);
          // Above the line (as drawn), its bottom edge stays; below, its top.
          const above = spot.textY - 0.3 * linkFont < 0;
          // The way from the line, for its text's middle: (-sin, cos) is
          // the way a larger textY moves it.
          const rad = (spot.angle * Math.PI) / 180;
          const off = above ? -1 : 1;
          const fromLine = { x: -off * Math.sin(rad), y: off * Math.cos(rad) };
          // The box a move of `far` along `dir` takes the label's box over,
          // and `gap` round it.
          const sweptBox = (s: Shape, dir: Position, far: number): Box => {
            const from = shapeBounds(s);
            return {
              x1: Math.min(from.x1, from.x1 + dir.x * far) - gap,
              y1: Math.min(from.y1, from.y1 + dir.y * far) - gap,
              x2: Math.max(from.x2, from.x2 + dir.x * far) + gap,
              y2: Math.max(from.y2, from.y2 + dir.y * far) + gap,
            };
          };
          // What `of` names in a box, each with its item: what `around`
          // finds there. Nothing moves while a label is placed, so one
          // lookup of all that `any` names in `reach` (where the label can
          // go as it settles) serves every box within it, each pass's and
          // the fallback's (#722: a lookup for each was most of a refresh
          // of a large map). All that `around` finds in a box (what is
          // within `gap` of it) is among that. A box not within `reach` is
          // looked up on its own.
          const lookupWithin = (around: Around, reach: Box, any: (item: number) => boolean) => {
            const look = (box: Box, of: (item: number) => boolean) => {
              const found: Array<{ item: number; bounds: Box }> = [];
              around(
                box,
                (item, _inWay, shapes) => {
                  if (of(item)) {
                    shapes.forEach((shape) => found.push({ item, bounds: shapeBounds(shape) }));
                  }
                  return false;
                },
                true
              );
              return found;
            };
            let inReach: Array<{ item: number; bounds: Box }> | undefined;
            return (box: Box, of: (item: number) => boolean) =>
              (boxWithin(box, reach) ? (inReach ??= look(reach, any)) : look(box, of)).filter(
                ({ item, bounds: b }) =>
                  of(item) && b.x1 < box.x2 + gap && box.x1 < b.x2 + gap && b.y1 < box.y2 + gap && box.y1 < b.y2 + gap
              );
          };
          // Bare text is read as the label of the line it is nearest, and
          // with what lies between it and that line (#722). The clearance
          // step never moves a port label to where its middle is as near
          // another link's line or arrowhead as its own line, or to where
          // another link's value label lies between the two, and one that
          // grows, or moves for a label that grew, is held to the same. One
          // laid out that way grows only away from its line: the edge of its
          // text by the line goes no further off. A value label of its own
          // link laid out stray (strayValues) is in the way as another
          // link's is.
          const offItsLine = (at: PortLabelSpot, size: number) => Math.abs(at.textY - 0.3 * size);
          const astray = (s: Shape, at: PortLabelSpot, size: number): boolean =>
            nearAnotherLink({ x: s.cx, y: s.cy }, offItsLine(at, size), chains[i], segments[i]);
          // The room between its text and its line, all along the text.
          const roomBetween = (s: Shape, at: PortLabelSpot, size: number): Shape | null => {
            const own = offItsLine(at, size);
            const half = (own - s.hh) / 2;
            if (!(half > 0)) {
              return null;
            }
            const [nx, ny] = [(s.cx - at.pos.x) / own, (s.cy - at.pos.y) / own];
            return { cx: at.pos.x + nx * half, cy: at.pos.y + ny * half, hw: s.hw, hh: half, ux: s.ux, uy: s.uy };
          };
          const cutOff = (room: Shape | null, values: Shape[]) =>
            room !== null && values.some((v) => shapeDepth(room, v) > CLEAR_TOUCH);
          const laidOut = shapeAt(spot, linkFont);
          const astrayAsLaidOut = astray(laidOut, spot, linkFont);
          const asLaidOut: { cutOff: boolean | null } = { cutOff: null };
          const cutOffAsLaidOut = (): boolean =>
            (asLaidOut.cutOff ??= cutOff(
              roomBetween(laidOut, spot, linkFont),
              Array.from(valueChain).flatMap(([item, chain]) =>
                chain === chains[i] && !strayValues.has(item) ? [] : items[item].start.shapes
              )
            ));
          const readWithItsLink = (s: Shape, at: PortLabelSpot, size: number, around: Around): boolean => {
            // Further from its line: the edge of its text by the line is.
            // Growing keeps that edge where it is; a lift off a value label
            // moves it off.
            const further = offItsLine(at, size) - size / 2 > offItsLine(spot, linkFont) - linkFont / 2 + 1e-6;
            if (astray(s, at, size) && (further || !astrayAsLaidOut)) {
              return false;
            }
            const room = roomBetween(s, at, size);
            const between = room
              ? around(
                  shapeBounds(room),
                  (item) => item >= 0 && ((valueChain.get(item) ?? chains[i]) !== chains[i] || strayValues.has(item)),
                  true
                )
              : [];
            return !cutOff(room, between) || (!further && cutOffAsLaidOut());
          };
          const valueK = valueItem.get(`${i}:${side}`);
          const place = (size: number, around: Around, _alone: boolean, stays?: ReadonlySet<number>) => {
            const shift = (textWidth(size) - ownWidth) / 2;
            const grow = size - linkFont;
            const arrowK = side === 'Z' ? (movingArrowItem.get(i) ?? -2) : -2;
            const pushedBy = portPushers.get(k);
            // Where it is at `size`: along the link off its own node, and off
            // the arrowhead that node moves back along a one-way link as it
            // grows (the label makes way for the arrowhead as it does for the
            // node), then from the line off the value labels (`offPills`);
            // and again, as on a link at an angle the second move can bring
            // it back over its node.
            let movedOffOwn = false;
            const first: PortLabelSpot = {
              ...spot,
              pos: { x: spot.pos.x + spot.along.x * shift, y: spot.pos.y + spot.along.y * shift },
              textY: above ? spot.textY - 0.2 * grow : spot.textY + 0.8 * grow,
            };
            const firstShape = shapeAt(first, size);
            const firstRoom = Math.max(0, Math.min(spot.room - shift, 2 * firstShape.hw));
            const firstLift = PORT_LIFT_EMS * size;
            const isPill = (item: number) => item >= 0 && 'value' in kinds[item];
            const nodeOrArrow = (item: number) => item === nodeK || item === arrowK || pushedBy?.has(item) === true;
            // Its moves take it no more than `firstRoom` along the link and
            // `firstLift` off the line from where it starts: one lookup of
            // the box round all that (a hair wider, for a box worked out to
            // the same edge) serves them.
            const from = shapeBounds(firstShape);
            const [ax, ay] = [spot.along.x * firstRoom, spot.along.y * firstRoom];
            const [lx, ly] = [fromLine.x * firstLift, fromLine.y * firstLift];
            const inWay = lookupWithin(
              around,
              widenBox(
                {
                  x1: from.x1 + Math.min(0, ax) + Math.min(0, lx),
                  y1: from.y1 + Math.min(0, ay) + Math.min(0, ly),
                  x2: from.x2 + Math.max(0, ax) + Math.max(0, lx),
                  y2: from.y2 + Math.max(0, ay) + Math.max(0, ly),
                },
                gap + gap * LOOK_SLACK
              ),
              (item) => nodeOrArrow(item) || isPill(item)
            );
            const settle = (offPills: (item: number) => boolean) => {
              let at = first;
              let s = firstShape;
              const half = { hw: s.hw + gap, hh: s.hh + gap, u: { x: s.ux, y: s.uy } };
              let room = firstRoom;
              let lift = firstLift;
              for (let pass = 0; pass < 3; pass++) {
                const nodeBoxes = inWay(sweptBox(s, spot.along, room), nodeOrArrow).map((f) => f.bounds);
                const t = clearOfBoxes({ x: s.cx, y: s.cy }, spot.along, 0, half, nodeBoxes, room);
                if (t > 0) {
                  at = { ...at, pos: { x: at.pos.x + spot.along.x * t, y: at.pos.y + spot.along.y * t } };
                  s = shapeAt(at, size);
                  room -= t;
                }
                // Off the value labels near it. One laid out as near another
                // link's line as its own moves off only a value label it meets:
                // clearOfBoxes keeps a margin past a box, which takes the edge
                // of its text by the line further off, and that edge may not
                // go further off (readWithItsLink): it would not grow at all
                // (#722).
                const met = inWay(sweptBox(s, fromLine, lift), offPills);
                const pills = met.map((f) => f.bounds);
                const up =
                  !astrayAsLaidOut || pills.some((b) => shapesOverlap(s, boxShape(b), gap))
                    ? clearOfBoxes({ x: s.cx, y: s.cy }, fromLine, 0, half, pills, lift)
                    : 0;
                // Lifted off its own value label: that one was in its way.
                movedOffOwn ||= up > 0 && met.some((f) => f.item === valueK);
                if (up > 0) {
                  at = { ...at, textY: at.textY + off * up };
                  s = shapeAt(at, size);
                  lift -= up;
                }
                if (!(t > 0) && !(up > 0)) {
                  break;
                }
              }
              if (!readWithItsLink(s, at, size, around)) {
                return null;
              }
              portRoomReach.most = Math.max(portRoomReach.most, offItsLine(at, size));
              return { shapes: [s], spot: { pos: at.pos, textY: at.textY } };
            };
            // Lifted off the value labels, it may not be read with its link
            // (it strays toward another link, or is cut off from its own):
            // then it stays on its line beside the value label at its end,
            // which it carries along the link out of its way, as before
            // labels kept clear of marks (#722); not when that one could
            // not be moved this time (`stays`). Only if a lift that met that
            // one moved it (`movedOffOwn`): without it, a lift that did not
            // meet it is the same, and one that did not move the label moves
            // it no more, so the label would end where it did.
            const lifted = settle(isPill);
            return lifted || !movedOffOwn || valueK === undefined || stays?.has(valueK)
              ? lifted
              : settle((item) => item !== valueK && isPill(item));
          };
          const k = items.length;
          kinds.push({ port: `${i}:${side}` });
          portItem.set(`${i}:${side}`, k);
          portLine.set(k, { on: spot.pos, along: spot.along, chain: chains[i] });
          portRoomReach.most = Math.max(portRoomReach.most, offItsLine(spot, linkFont));
          items.push({
            own: linkFont,
            max: flooredFont(linkFont, floor),
            kind: 'port',
            evenIn: wholeLink(i),
            start: { shapes: [shapeAt(spot, linkFont)], spot: { pos: spot.pos, textY: spot.textY } },
            place,
            // The value label at its end, moved out of its way where it
            // stays on its line (place, above).
            carries: valueK === undefined ? [] : [valueK],
            // Within EVEN_SPREAD of its link's value labels while they grow
            // (#722): of the one at its end, or on a one-way link the only
            // one. When nothing else grows, it grows on as far as it has
            // room: beside a pill that has none, as large as with room.
            under: valueK ?? valueItem.get(`${i}:A`),
            // Laid out as near another link's line as its own, it grows
            // only away from its line, if at all: it holds no other port
            // label back.
            confined: astrayAsLaidOut,
            // Bare text: the line or arrowhead of any other link is in its
            // way, and so are the arrowheads of its own link, the one a node
            // moves back along a one-way link included: text over an
            // arrowhead hides which way the traffic runs. Its own line is
            // not; another segment of its link through VIA points is, as for
            // the clearance step (#722).
            clearOfMarks: (mark, moving) => {
              if (moving) {
                return true;
              }
              const o = mark >= marksFor.pills ? linkMarks[mark - marksFor.pills] : undefined;
              return (
                o !== undefined &&
                (o.link !== chains[i] || o.kind === 'arrow' || (o.segment !== undefined && o.segment !== segments[i]))
              );
            },
          });
          if (valueK !== undefined) {
            items[valueK].carries!.push(k);
          }
          if (nodeK !== undefined) {
            items[nodeK].carries!.push(k);
          }
        });
      });
      // A node that grows over another link's port label as laid out moves
      // it too, along its link as its own node does (#722): the label makes
      // way, within its own length, rather than hold the node back. Not one
      // of a link of its own: that label moves off the node at its other
      // end, toward this one, and is not moved on past it.
      // It looks only at the port labels within its reach, in their order.
      const ports = Array.from(portItem, ([port, k]) => ({
        k,
        d: resolvedLinks[Number(port.split(':')[0])],
        at: shapeBounds(items[k].start.shapes[0]),
      }));
      let portsAt: BoxIndex | undefined;
      nodeItem.forEach((nodeK, n) => {
        const node = items[nodeK];
        if (!(node.max > node.own)) {
          return;
        }
        const reach = nodeReach(nodeK).map(shapeBounds);
        portsAt ??= boxIndex(ports.map((p) => p.at));
        const near = new Set(reach.flatMap((b) => portsAt!.near(widenBox(b, gap))));
        Array.from(near)
          .sort((a, b) => a - b)
          .forEach((j) => {
            const { k, d, at } = ports[j];
            if (
              d.source.index !== n &&
              d.target.index !== n &&
              !node.carries!.includes(k) &&
              reach.some((b) => b.x1 < at.x2 + gap && at.x1 < b.x2 + gap && b.y1 < at.y2 + gap && at.y1 < b.y2 + gap)
            ) {
              node.carries!.push(k);
              portPushers.set(k, (portPushers.get(k) ?? new Set<number>()).add(nodeK));
            }
          });
      });
    }

    // One-way arrowheads (#722). A one-way link's arrowhead is laid out at
    // its Z node's edge, and drawn back along the link from a node that grew
    // over it (oneWayTipAt): toward the link's value label. So it is a mark
    // that moves, carried by its node: the value labels of other links grow
    // clear of it where it is, and the node grows only as far as the
    // arrowhead, moved back, stays clear of them and under no value label of
    // its own link whole.
    //
    // An arrowhead as a shape turned with it, one box.
    const arrowheadShape = (tip: Position, p1: Position, p2: Position): Shape => {
      const base = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const length = Math.hypot(tip.x - base.x, tip.y - base.y);
      const [ux, uy] = length > 0 ? [(tip.x - base.x) / length, (tip.y - base.y) / length] : [1, 0];
      const halfWidth = Math.hypot(p1.x - p2.x, p1.y - p2.y) / 2;
      return { cx: tip.x - (ux * length) / 2, cy: tip.y - (uy * length) / 2, hw: length / 2, hh: halfWidth, ux, uy };
    };
    // Tracked for the port labels as well, with the value labels hidden: the
    // Z port label keeps off it where it is drawn (#722).
    const movingArrows = new Set<number>();
    if (valueItem.size + portItem.size > 0) {
      resolvedLinks.forEach((d, i) => {
        const target = tempNodes[d.target.index];
        const nodeK = nodeItem.get(d.target.index);
        const node = nodeK === undefined ? undefined : items[nodeK];
        if (
          !d.singleDirection ||
          d.nodes[0].id === d.nodes[1].id ||
          !target ||
          target.isConnection ||
          !node ||
          !(node.max > node.own)
        ) {
          return;
        }
        const path = d.pathPoints ?? [d.lineStartA, d.lineStartZ];
        const length = pathTotalLength(path);
        const own = boxesOf(target);
        const headAt = (tipAt: number) => {
          const { tip, polygon } = arrowAt(d, path, tipAt);
          const head = arrowheadShape(tip, polygon.p1, polygon.p2);
          tipsAt.set(head, tipAt);
          return head;
        };
        // All the node can cover, at the minimum.
        const reach = nodeReach(nodeK!)
          .map(shapeBounds)
          .reduce((all, b) => ({
            x1: Math.min(all.x1, b.x1),
            y1: Math.min(all.y1, b.y1),
            x2: Math.max(all.x2, b.x2),
            y2: Math.max(all.y2, b.y2),
          }));
        movingArrows.add(i);
        const arrowK = items.length;
        movingArrowItem.set(i, arrowK);
        const laidOut = headAt(length);
        const ownPills = new Set(['A', 'Z'].map((side) => valueItem.get(`${i}:${side}`)));
        // A mark: all of it, in the way of the other links' value labels.
        movingArrowOf.set(items.length, { chain: chains[i] });
        kinds.push({ arrow: i });
        node.carries!.push(items.length);
        items.push({
          own: 0,
          max: 0,
          mark: true,
          start: { shapes: [laidOut], spot: null },
          place: (_size, around) => {
            const nodeNow = around(reach, (item) => item === nodeK, true).map(shapeBounds);
            const whole = headAt(oneWayTipClearOf(d, path, own, nodeNow));
            const under = around(
              shapeBounds(whole),
              (item, _inWay, shapes) =>
                ownPills.has(item) && hidesTip(shapes[0], items[item].start.shapes[0], whole, laidOut),
              true
            );
            // It moves under none of its link's value labels, and leaves its
            // line showing: past its tip, none is drawn.
            return under.length > 0 || linkShows.get(i)?.(arrowK, [whole], around) === false
              ? null
              : { shapes: [whole], spot: null };
          },
        });
      });
    }

    // A node moves its value labels before its port labels: a value label
    // it moves along the link can move the port label beside it.
    items.forEach((it) => it.carries?.sort((a, b) => Number('port' in kinds[a]) - Number('port' in kinds[b]) || a - b));

    // The ✕ badges stay where they are, and nothing grows over them.
    const fixed: Shape[] = Array.from(downBadgeSpots().values()).flatMap(({ badgeR, spots }) =>
      spots.map(({ at }) => ({ cx: at.x, cy: at.y, hw: badgeR + 1, hh: badgeR + 1, ux: 1, uy: 0 }))
    );
    // What a value label of another link must not grow or move over (#722):
    // the arrowheads of every link, as laid out, and the point where a
    // link's two colours meet, between its arrowheads. A pill is opaque: one
    // over them hides which way the traffic runs and where one side's colour
    // ends. Nodes are drawn over the links, and a node may cover them.
    const arrowMarks = (chain: number, tip: Position, p1: Position, p2: Position) => {
      marks.push(arrowheadShape(tip, p1, p2));
      pillMarkOf.push({ chain, part: 1 });
    };
    if (valueItem.size > 0) {
      resolvedLinks.forEach((d, i) => {
        // A link to itself is not drawn, and one that ends at a VIA point
        // has no arrowheads. A one-way arrowhead its node can move is an
        // item, above.
        if (d.nodes[0].id === d.nodes[1].id || tempNodes[d.target.index]?.isConnection || movingArrows.has(i)) {
          return;
        }
        arrowMarks(chains[i], d.arrowCenterA, d.arrowPolygonA.p1, d.arrowPolygonA.p2);
        if (!d.singleDirection) {
          arrowMarks(chains[i], d.arrowCenterZ, d.arrowPolygonZ.p1, d.arrowPolygonZ.p2);
          // The split: the line between the two tips.
          const [a, z] = [d.arrowCenterA, d.arrowCenterZ];
          const apart = Math.hypot(z.x - a.x, z.y - a.y);
          marks.push({
            cx: (a.x + z.x) / 2,
            cy: (a.y + z.y) / 2,
            hw: apart / 2,
            hh: 0,
            ux: apart > 0 ? (z.x - a.x) / apart : 1,
            uy: apart > 0 ? (z.y - a.y) / apart : 0,
          });
          pillMarkOf.push({ chain: chains[i], part: 0 });
        }
      });
    }
    // The part of the map the panel shows, in map units, at its saved pan.
    const savedShift = mapShiftOf(
      { width: mapUnitsWide, height: mapUnitsHigh },
      mapZoom,
      finite(wm.settings.panel.offset?.x) && finite(wm.settings.panel.offset?.y)
        ? wm.settings.panel.offset
        : { x: 0, y: 0 }
    );
    const marginX = (width2 - mapUnitsWide * mapZoom * labelScale) / 2;
    const marginY = (mapHeight - mapUnitsHigh * mapZoom * labelScale) / 2;
    const region = {
      x1: -marginX / labelScale - savedShift.x,
      y1: -marginY / labelScale - savedShift.y,
      x2: (width2 - marginX) / labelScale - savedShift.x,
      y2: (mapHeight - marginY) / labelScale - savedShift.y,
    };

    marksFor.pills = marks.length;
    // A label keeps from a line the gap the clearance step keeps
    // (CLEAR_GAP), not a screen pixel where that is more: one that step put
    // as near a line as it keeps is not held at its size for it.
    const lineSlack = Math.max(0, gap - CLEAR_GAP);
    const { sizes, spots } = growLabels(
      items,
      fixed,
      region,
      gap,
      valueItem.size + portItem.size > 0
        ? [
            ...marks,
            ...linkMarks.map((o) =>
              o.kind === 'line' && lineSlack > 0 ? { ...o.shape, hh: Math.max(0, o.shape.hh - lineSlack) } : o.shape
            ),
          ]
        : marks,
      () => portRoomReach.most
    );
    const growth: LabelGrowth = { nodes: new Map(), values: new Map(), ports: new Map() };
    kinds.forEach((kind, k) => {
      const spot = spots[k];
      if (sizes[k] === items[k].own && spot === items[k].start.spot) {
        return;
      }
      if ('node' in kind) {
        growth.nodes.set(kind.node, sizes[k]);
      } else if (spot && 'value' in kind) {
        growth.values.set(kind.value, { fs: sizes[k], at: spot.pos });
      } else if (spot && 'port' in kind) {
        growth.ports.set(kind.port, { fs: sizes[k], pos: spot.pos, textY: spot.textY });
      }
    });
    labelGrowthCache.set(nodes, { key, growth });
    return growth;
  };
  // A node as drawn: in its grown font (#545), or as it is.
  const drawnNodeOf = (n: DrawnNode): DrawnNode => {
    const size = labelGrowth()?.nodes.get(n.index);
    return size === undefined ? n : grownNode(n, size);
  };
  // The boxes a node covers as drawn: grown (#545), or as laid out.
  const drawnBoxesOf = (n: DrawnNode): Box[] => {
    const size = labelGrowth()?.nodes.get(n.index);
    return size === undefined
      ? boxesOf(n)
      : nodeDrawnBoxes(atDrawnPosition(grownNode(tempNodes[n.index] ?? n, size)), wm);
  };
  // A value label's font and centre as drawn.
  const drawnValueLabel = (d: DrawnLink, i: number, side: 'A' | 'Z') =>
    labelGrowth()?.values.get(`${i}:${side}`) ?? { fs: wm.settings.fontSizing.link, at: valueLabelPoint(d, side) };
  // A one-way link's line and arrowhead as drawn (#179, #722). The link is
  // laid out from its nodes at their own size, its one arrowhead at the Z
  // node's edge. Nodes are drawn over the links, so a Z node grown by Minimum
  // Label Size (#545) would cover the arrowhead and hide which way the link
  // runs. The arrowhead, and the end of the line under it, move back along
  // the link instead, as little as takes the grown node to cover no more of
  // it than the node at its own size covers where it is laid out. The growth
  // itself, two-way links and one-way links into a node that did not grow
  // are drawn as they are.
  const arrowTipCache = new Map<DrawnLink, number>();
  // Where along its path the arrowhead's tip is drawn: its length, at the
  // end, unless its Z node grew over it.
  const oneWayTipAt = (d: DrawnLink, path: Position[]): number => {
    const length = pathTotalLength(path);
    const target = tempNodes[d.target.index];
    if (
      !d.singleDirection ||
      !target ||
      target.isConnection ||
      labelGrowth()?.nodes.get(d.target.index) === undefined
    ) {
      return length;
    }
    let tipAt = arrowTipCache.get(d);
    if (tipAt === undefined) {
      tipAt = oneWayTipClearOf(d, path, boxesOf(target), drawnBoxesOf(target));
      arrowTipCache.set(d, tipAt);
    }
    return tipAt;
  };
  const withDrawnArrow = (d: DrawnLink): DrawnLink => {
    const path = d.pathPoints ?? [d.lineStartA, d.lineStartZ];
    const tipAt = oneWayTipAt(d, path);
    if (!(tipAt < pathTotalLength(path))) {
      return d;
    }
    const { base, tip, polygon } = arrowAt(d, path, tipAt);
    return {
      ...d,
      lineEndA: base,
      pathPointsA: subPath(path, 0, Math.max(0, tipAt - d.arrows.height)),
      arrowCenterA: tip,
      arrowPolygonA: polygon,
    };
  };
  // Link type markers (#268): a small disc with the type's letter on each
  // link that has a type, styled like the value labels. One per link, on a
  // VIA chain's first segment, where it covers no value label, node, port
  // label, ✕ badge, arrowhead or other marker: the nearest clear spot along
  // the line from 40 % of the way (between the A label and where the arrows
  // meet; half way on a one-way link). A link with no clear spot goes
  // without, and a down link shows its ✕ badges instead: the line style, the
  // tooltip, the legend row and the accessible name still give its type.
  // Placed once per render, on first use, in link order, after Minimum Label
  // Size (#545) has grown the labels: a marker keeps clear of the labels as
  // drawn, grown ones included, so the growth never has to make room for it.
  // The labels carry the data, the marker only repeats what the line style,
  // tooltip, legend and accessible name already say, so the labels get the
  // room first, and a marker with none left goes without.
  const typeMarkerRadius = () => Math.max(5, wm.settings.fontSizing.link * 0.8);
  const markerCache: { spots: Map<string, Position> | null } = { spots: null };
  const typeMarkerSpots = (): Map<string, Position> => {
    if (markerCache.spots) {
      return markerCache.spots;
    }
    const spots = new Map<string, Position>();
    markerCache.spots = spots;
    const marked = isLayerVisible(wm, 'typeMarkers')
      ? resolvedLinks.filter(
          (d) =>
            d.presentation?.marker &&
            !d.isDown &&
            d.nodes[0].id !== d.nodes[1].id &&
            !tempNodes[d.source.index]?.isConnection
        )
      : [];
    if (marked.length === 0) {
      return spots;
    }
    const r = typeMarkerRadius();
    const half: LabelHalf = { hw: r + 1, hh: r + 1 };
    const square = (at: Position, h: number): Box => ({ x1: at.x - h, y1: at.y - h, x2: at.x + h, y2: at.y + h });
    const fixed = drawnLabelObstacles();
    const placed: Box[] = [];
    for (const d of marked) {
      const path = d.pathPoints ?? [d.lineStartA, d.lineStartZ];
      const length = pathTotalLength(path);
      if (!(length > 4 * r)) {
        continue;
      }
      // The arrowheads: where they meet, or a one-way link's at its Z end,
      // where its grown Z node moved it to (#722). A segment that ends at a
      // VIA point draws none.
      const endsAtNode = !tempNodes[d.target.index]?.isConnection;
      const arrowReach = d.arrows.offset + d.arrows.height + r;
      const meet = (Math.min(95, Math.max(5, d.arrowMeetPercent ?? 50)) / 100) * length;
      const tipAt = d.singleDirection && endsAtNode ? oneWayTipAt(d, path) : length;
      const onArrow = (dist: number) =>
        endsAtNode && (d.singleDirection ? dist > tipAt - arrowReach : Math.abs(dist - meet) < arrowReach);
      const xs = path.map((p) => p.x);
      const ys = path.map((p) => p.y);
      const [minX, maxX] = [Math.min(...xs) - half.hw, Math.max(...xs) + half.hw];
      const [minY, maxY] = [Math.min(...ys) - half.hh, Math.max(...ys) + half.hh];
      const blocking = [...fixed, ...placed].filter((b) => b.x1 < maxX && b.x2 > minX && b.y1 < maxY && b.y2 > minY);
      const home = (d.singleDirection && endsAtNode ? 0.5 : 0.4) * length;
      const step = Math.max(1, r / 2);
      let found: Position | undefined;
      for (let k = 0; !found && (home - k * step >= r || home + k * step <= length - r); k++) {
        for (const dist of k === 0 ? [home] : [home + k * step, home - k * step]) {
          if (dist < r || dist > length - r || onArrow(dist)) {
            continue;
          }
          const at = pointAtPathLength(path, dist);
          if (!labelHitsBoxes(at, half, blocking)) {
            found = at;
            break;
          }
        }
      }
      if (found) {
        spots.set(d.id, found);
        placed.push(square(found, half.hw));
      }
    }
    return spots;
  };

  // Nodes, value labels, port labels and ✕ badges, the editor's hidden ones
  // included, all as drawn: grown by Minimum Label Size (#545) when it grows
  // them. A value label's pill is as wide as the clearance step takes it
  // (steadyPillWidth), at the size it is drawn. What type markers (#268),
  // zone labels and the legends keep clear of.
  const drawnLabelObstacles = (): Box[] => [
    ...tempNodes.flatMap((n) => drawnBoxesOf(n)),
    ...(labelGrowth()
      ? resolvedLinks.flatMap((d, i) =>
          (['A', 'Z'] as const)
            .filter((side) => showsValueLabel(d, side))
            .map((side) => {
              const { fs, at } = drawnValueLabel(d, i, side);
              const hw = steadyPillWidth(`${d.sides[side].currentText}`, fs) / 2 + 1;
              return { x1: at.x - hw, y1: at.y - fs - 1, x2: at.x + hw, y2: at.y + fs + 1 };
            })
        )
      : valueLabelPills()),
    ...(showPortLabels
      ? portLabelLayout().flatMap((p, i) =>
          (['A', 'Z'] as const).flatMap((side) => {
            const spot = p?.[side];
            const grown = labelGrowth()?.ports.get(`${i}:${side}`);
            return spot
              ? portLabelBoxes(grown ? { ...spot, pos: grown.pos, textY: grown.textY } : spot, grown?.fs)
              : [];
          })
        )
      : []),
    ...Array.from(downBadgeSpots().values()).flatMap(({ badgeR, spots }) =>
      spots.map(({ at }) => ({
        x1: at.x - badgeR - 1,
        y1: at.y - badgeR - 1,
        x2: at.x + badgeR + 1,
        y2: at.y + badgeR + 1,
      }))
    ),
  ];

  // What the zone labels keep clear of on the map: the labels, nodes and
  // badges as drawn, and the link type markers (#268). Worked out only for a
  // map with zones.
  const zoneLabelObstacles = (): Box[] => [
    ...drawnLabelObstacles(),
    ...Array.from(typeMarkerSpots().values()).map((at) => {
      const h = typeMarkerRadius() + 1;
      return { x1: at.x - h, y1: at.y - h, x2: at.x + h, y2: at.y + h };
    }),
  ];

  // What the legends keep clear of (#557): the nodes, value labels, port
  // labels and ✕ badges as drawn, every link's line at its drawn width, and
  // its arrowheads. In the panel's pixels, where the map draws them in its
  // saved view: a legend stays put while a viewer pans or zooms, as the
  // compact legend does (#545). Worked out while rendering, from what this
  // render placed (the labels' growth, the port labels, the ✕ badges and the
  // arrowheads are each placed once per render, and not after it), and again
  // only when what the map draws changes (the map, its data, a dragged node,
  // the panel's size, the labels' growth): a hover, a tooltip or a pan reads
  // the one kept, the same object, and the placement keeps what it worked
  // out for it.
  // A waypoint let go of clears the labels again (labelLayout) and may change
  // nothing else in the key, so the drag is in it, as it is in labelLayout's:
  // the legends are placed for the labels as they are drawn (#722).
  const legendContent = (): MapContent | undefined => {
    if (!wm) {
      return undefined;
    }
    const key = [
      wm,
      nodes,
      links,
      width2,
      mapHeight,
      labelFloorUnits,
      labelScale,
      hideValueLabels,
      showPortLabels,
      animationActive,
      isEditMode,
      draggedNode,
      selectedNodeIds,
      wpDrag,
    ];
    const cached = legendContentCache.get(nodes);
    if (cached && cached.key.length === key.length && cached.key.every((v, k) => v === key[k])) {
      return cached.content;
    }
    const onPanel = (b: Box) =>
      mapBoxToPanel(
        b,
        { panelSize: wm.settings.panel.panelSize, zoomScale: savedZoomScale, offset: wm.settings.panel.offset },
        { width: width2, height: mapHeight }
      );
    // A map unit in the panel: where the map's origin is, and its size.
    const unit = onPanel({ x1: 0, y1: 0, x2: 1, y2: 1 });
    const content: MapContent = { boxes: [], lines: [] };
    if (unit.width > 0 && unit.height > 0) {
      const boundsOf = (points: Position[]): Box => ({
        x1: Math.min(...points.map((p) => p.x)),
        y1: Math.min(...points.map((p) => p.y)),
        x2: Math.max(...points.map((p) => p.x)),
        y2: Math.max(...points.map((p) => p.y)),
      });
      const drawn = resolvedLinks.filter((d) => d.nodes[0].id !== d.nodes[1].id);
      // The arrowheads: A's where it is drawn (withDrawnArrow), and Z's on a
      // two-way link. A segment that ends at a VIA point draws none.
      const arrows = drawn
        .filter((d) => !tempNodes[d.target.index]?.isConnection)
        .flatMap((d) => {
          const a = withDrawnArrow(d);
          return [
            boundsOf([a.arrowCenterA, a.arrowPolygonA.p1, a.arrowPolygonA.p2]),
            ...(d.singleDirection ? [] : [boundsOf([d.arrowCenterZ, d.arrowPolygonZ.p1, d.arrowPolygonZ.p2])]),
          ];
        });
      const shown = (b: LegendBox) =>
        b.width > 0 && b.height > 0 && [b.left, b.top, b.width, b.height].every(Number.isFinite);
      content.boxes = [...drawnLabelObstacles(), ...arrows].map(onPanel).filter(shown);
      // The nodes alone: on a small panel a legend keeps clear of them when
      // it can't of everything (#722).
      content.nodes = tempNodes
        .flatMap((n) => drawnBoxesOf(n))
        .map(onPanel)
        .filter(shown);
      content.lines = drawn.flatMap((d) => {
        const path = d.pathPoints ?? [d.lineStartA, d.lineStartZ];
        const half = (linkLineWidth(d) * unit.width) / 2;
        return path.slice(1).flatMap((to, k) => {
          const line = {
            x1: unit.left + path[k].x * unit.width,
            y1: unit.top + path[k].y * unit.height,
            x2: unit.left + to.x * unit.width,
            y2: unit.top + to.y * unit.height,
            half: Number.isFinite(half) && half > 0 ? half : 0,
          };
          return [line.x1, line.y1, line.x2, line.y2].every(Number.isFinite) ? [line] : [];
        });
      });
      // Where the links turn (#722): at a bend of a line's path, and at its
      // end at a VIA point, where the next link goes on, a box the line's
      // width round each. On a small panel a legend that can't keep clear of
      // everything keeps clear of these, as of the nodes.
      content.turns = drawn.flatMap((d) => {
        const path = d.pathPoints ?? [d.lineStartA, d.lineStartZ];
        const via = (index: number) => tempNodes[index]?.isConnection === true;
        const at = [
          ...(via(d.source.index) ? [path[0]] : []),
          ...turnsOf(path),
          ...(via(d.target.index) ? [path[path.length - 1]] : []),
        ];
        const half = Math.max(0.5, (linkLineWidth(d) * unit.width) / 2) || 0.5;
        return at.flatMap((p) => {
          const box = {
            left: unit.left + p.x * unit.width - half,
            top: unit.top + p.y * unit.height - half,
            width: 2 * half,
            height: 2 * half,
          };
          return shown(box) ? [box] : [];
        });
      });
    }
    legendContentCache.set(nodes, { key, content });
    return content;
  };

  // The user-placed legends, kept inside the panel and above the timeline bar
  // when they don't fit where they were put (#620), and every legend kept off
  // the corner timestamp (#711) and each other (#544). The legend stack is
  // fitted as they are placed, so the other legends keep clear of where the
  // stack ends up, and the stack ends above where the animation legend and
  // the timestamp end up.
  // On a narrow panel drawing the map shrunk, the legend turns compact
  // (#545): see compactLegend.ts for when, and why only then. It docks
  // itself, so its stack is not fitted here: it docks where it leaves the
  // other overlays room, worked out from where they are before they are
  // moved (compactAround, overlaysAround), its stack cut short above them
  // where it must be, and they keep clear of where it docks.
  // Each legend placed here keeps clear of what the map draws, too (#557):
  // drawnContent, what legendContent gives for this render. So does the
  // corner timestamp, along the bottom edge or else the top (#722).
  // On such a panel, in view mode, a legend that covers a node wherever it
  // goes is hidden behind a Legend button that shows it (#722): see
  // legendPlacement.ts. The button's size until it is drawn and measured.
  const compactLegend = wm ? showsCompactLegend(width2, wm.settings.panel.panelSize.width) : false;
  const drawnContent = legendContent();
  const legendButtonSize =
    compactLegend && !isEditMode
      ? {
          width: Math.ceil(measureText(LEGEND_BUTTON_TEXT, 12).width) + theme.spacing.gridSize * 2 + 2,
          height: theme.spacing.gridSize * 3,
        }
      : undefined;
  const legendSpots = useLegendSpots(
    wrapperRef,
    wm?.settings,
    theme.spacing.gridSize / 2,
    timestampRef,
    compactLegend ? undefined : fitStack,
    compactLegend,
    () => drawnContent,
    legendButtonSize
  );
  // Whether the legends hidden behind the Legend button show (#722), and
  // the ids the button names them by.
  const [legendOpen, setLegendOpen] = useState(false);
  const legendIds = useId();
  const collapsedLegend = (name: keyof Collapsed) => legendSpots.collapsed?.[name] === true;
  const hiddenLegend = (name: keyof Collapsed) => collapsedLegend(name) && !legendOpen;
  const collapsedLegendId = (name: keyof Collapsed) =>
    collapsedLegend(name) ? `${legendIds.replace(/[^A-Za-z0-9_-]/g, '')}-${name}` : undefined;
  const compactAround = legendSpots.compactAround;
  useLayoutEffect(() => {
    markLegendFade();
  });

  // Zones (#530) wrap their nodes as drawn, so a fit zone follows a node
  // while it is dragged. Their labels keep clear of the nodes, the value
  // and port labels, the ✕ badges and the legends drawn over the map. The
  // legends are HTML laid over the SVG, so their boxes are measured after
  // each render (below) and come back in map coordinates.
  const [legendBoxes, setLegendBoxes] = useState<Box[]>([]);
  const drawnZones =
    wm && isLayerVisible(wm, 'zones')
      ? layoutZones({
          wm,
          nodes: tempNodes,
          links,
          boxesOf: drawnBoxesOf,
          series: data.series,
          timeAxis: timeAxisMemo(data),
          scrubTimeMs: useTimeline ? effectiveScrub : null,
          statusOptions,
          interpolate,
          theme,
          obstacles: () => [...zoneLabelObstacles(), ...legendBoxes],
        })
      : [];
  // In edit mode the editor's Fixed Area takes the box as drawn here.
  const zoneMapId = wm && isEditMode ? wm.id : undefined;
  useEffect(() => {
    if (!zoneMapId) {
      return;
    }
    registerDrawnZones(zoneMapId, drawnZones);
    return () => unregisterDrawnZones(zoneMapId, drawnZones);
  });
  const measuresLegends = drawnZones.some((z) => z.labelBox);
  // Held while the pointer pans the map: the labels keep their places, and a
  // move renders once, not again for new legend boxes. Released, the
  // measurement runs again and the labels settle.
  const measureLegendBoxes = () => {
    if (isDragging) {
      return;
    }
    const next = measuresLegends ? overlayMapBoxes(wrapperRef.current, mapScreen()) : [];
    // Only a real change re-renders, so this settles after one pass. Compared
    // with the boxes held, not inside a state updater: an updater that hands
    // back the same boxes still renders the panel once more, on every resize,
    // zoom, pan and scrub step, and on maps without zones too. Within a pixel
    // of the boxes held counts as the same, not the same once rounded: a box
    // that reads 6.495 and then 6.505 rounds to 6 and then 7, and would store
    // and render again on every read, without end. Compared with what is
    // held, a box that creeps by less than a pixel at a time is stored again
    // once it has moved a whole pixel.
    const near = (a: number, b: number) => Math.abs(a - b) < 1;
    const same =
      next.length === legendBoxes.length &&
      next.every((b, i) => {
        const held = legendBoxes[i];
        return near(b.x1, held.x1) && near(b.y1, held.y1) && near(b.x2, held.x2) && near(b.y2, held.y2);
      });
    if (!same) {
      setLegendBoxes(next);
    }
  };
  // The scroll listener runs the latest measurement through a ref. A callback
  // kept while its inputs stayed the same kept the data update of the render
  // that made it (#722).
  const measureLegendBoxesRef = useRef(measureLegendBoxes);
  const onLegendScroll = useCallsLatest(measureLegendBoxesRef);
  // Measured after every render, as the legend spots and the timeline bar
  // are: a legend's box depends on more than any list of inputs (a legend
  // moved into the panel in a render of its own (#620), the timeline bar
  // that appears, the viewer's reduced-motion setting, the theme, the zoom
  // and the pan), so it has no dependency list. It reads the page only while
  // a zone has a label, and renders again only when a box changed.
  useLayoutEffect(() => {
    measureLegendBoxesRef.current = measureLegendBoxes;
    measureLegendBoxes();
  });
  // And when a legend scrolls (a stack of legend blocks too tall for the
  // panel): scroll events don't bubble, so the wrapper listens in capture.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || !measuresLegends) {
      return;
    }
    el.addEventListener('scroll', onLegendScroll, true);
    return listenerRemover(el, 'scroll', onLegendScroll, true);
  }, [measuresLegends, onLegendScroll]);

  // VIA editing on the canvas (#67): double-click a link to insert a waypoint
  // (a connection node at the link midpoint, which can then be dragged), and
  // right-click a VIA to remove it and merge the two segments back together.
  // Right-click a link in edit mode to insert a WAYPOINT at the clicked spot
  // (#336): the complement of double-click-adds-VIA. The new point is
  // inserted into the waypoint list at the segment nearest the click so the
  // path keeps its order. jsdom lays nothing out: the path midpoint there.
  const handleAddWaypointAt = (d: DrawnLink, e: React.MouseEvent<SVGElement>) => {
    if (!isEditMode) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    // The click in map units, from where the map is on screen: the same for
    // whichever part of the link was clicked (the line, an arrow, a value
    // label). Not through the svg's screen CTM, which put the waypoint away
    // from the click: it leaves out the shift of the group the map is drawn
    // in, as far off as the map was panned or zoomed, and Firefox's leaves
    // out an ancestor's CSS zoom (#719).
    const onScreen = mapScreen();
    const clickPt: Position | null = onScreen
      ? { x: Math.round((e.clientX - onScreen.e) / onScreen.a), y: Math.round((e.clientY - onScreen.f) / onScreen.d) }
      : null;
    const raw = sanitizeWaypoints(d.waypoints);
    // Hit math runs in DRAWN space (the click landed on the shifted line, and
    // d.lineStartA/Z are already shifted), but waypoints are STORED unshifted —
    // so the new point comes back through the offset before it is saved (#336).
    const off = d.pathOffset ?? { x: 0, y: 0 };
    const pts: Position[] = [d.lineStartA, ...translatePath(raw, off), d.lineStartZ];
    const point = clickPt ?? pointAtPathPercent(pts, 0.5);
    const insertAt = nearestSegmentIndex(pts, point);
    const nextWps = [...raw];
    nextWps.splice(insertAt, 0, { x: Math.round(point.x - off.x), y: Math.round(point.y - off.y) });
    const updated = structuredClone(wm);
    const li = updated.links.findIndex((l) => l.id === d.id);
    if (li < 0) {
      return;
    }
    updated.links[li].waypoints = nextWps;
    onOptionsChange({ ...options, weathermap: updated });
  };

  // Bound to the link's polyline AND to both value-label groups: labels sit ON
  // the line and swallow its pointer events, so a gesture aimed at the middle
  // of a link — the spot users actually go for — would otherwise land on the
  // label and do nothing. Right-click (add waypoint) was already wired to the
  // labels; double-click was not, which left VIA creation silently dead there.
  const handleAddVia = (linkId: string, e: React.MouseEvent<SVGElement>) => {
    if (!isEditMode) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    // addViaToLink mutates its argument by design — hand it a clone so the
    // rendered wm (and the saved options) stay untouched (#238).
    const updated = addViaToLink(structuredClone(wm), linkId, theme);
    onOptionsChange({ ...options, weathermap: updated });
  };

  const handleRemoveVia = (node: DrawnNode, e: React.MouseEvent<SVGElement>) => {
    if (!isEditMode || !node.isConnection) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    // removeVia mutates its argument by design — clone first (#238).
    const updated = removeVia(structuredClone(wm), node.id);
    onOptionsChange({ ...options, weathermap: updated });
  };

  // A node's mapped status in words (#685), read as the node is drawn: with
  // the map's missing-data choice (#568).
  const nodeMappedText = (d: DrawnNode) =>
    mappedStatusText(nodeStatus(d, data.series, nodeScrub, nodeStatusOptions), wm?.settings?.statusLegend?.items);
  // A node has a tooltip when it has metrics, when its status is mapped (the
  // tooltip says it in words), or when its status is unknown (#568): then the
  // tooltip says since when there has been no data.
  const hasNodeTooltip = (d: DrawnNode) =>
    (d.tooltipMetrics?.length ?? 0) > 0 || nodeIsUnknown(d) || nodeMappedText(d) !== null;

  const handleNodeHover = (d: DrawnNode, e: React.MouseEvent<SVGElement>) => {
    // Only show a tooltip when the node actually has metrics configured, and
    // never while a node is being dragged in edit mode. Clear any stale tooltip
    // on the early-return path so it doesn't linger once a drag begins.
    if (e.shiftKey) {
      setHoveredNode(null as unknown as HoveredNode);
      return;
    }
    openNodeTooltip(d, e.clientX, e.clientY);
  };

  // Opens the node tooltip at a point in client coordinates: the cursor on
  // hover, the node itself on keyboard focus.
  const openNodeTooltip = (d: DrawnNode, clientX: number, clientY: number) => {
    if (draggedNode || !hasNodeTooltip(d)) {
      setHoveredNode(null as unknown as HoveredNode);
      return;
    }
    let mouseX = clientX;
    let mouseY = clientY;
    if (wrapperRef.current) {
      // The tooltip is placed in the panel's CSS pixels; the pointer is on
      // screen.
      const rect = wrapperRef.current.getBoundingClientRect();
      const scaled = panelScale();
      mouseX = (clientX - rect.left) / scaled.x;
      mouseY = (clientY - rect.top) / scaled.y;
    }
    setHoveredNode({ node: d, mouseX, mouseY });
  };

  const handleNodeHoverLoss = (e: React.MouseEvent<SVGElement>) => {
    if (e.shiftKey) {
      return;
    }
    setHoveredNode(null as unknown as HoveredNode);
  };

  // The tooltip's name for one side of the hovered link: its direction label
  // (#70) when set, otherwise the end it was measured at, "at CORE-A" (#596).
  // Every row and the graph legend use it, so a side reads the same
  // everywhere. A node without a label reads "A side" or "Z side".
  const tooltipSideName = (hovered: HoveredLink, side: 'A' | 'Z'): string => {
    const label = hovered.link.sides[side].directionLabel;
    if (label && label.trim() !== '') {
      return label;
    }
    return measuredAtName(hovered.ends[side].label, side);
  };

  // Every row of a link tooltip lists the A side, then the Z side, whichever
  // half is hovered (#571), so a value never moves between columns.
  const TOOLTIP_SIDES = ['A', 'Z'] as const;

  // One value of a tooltip row, its number and unit, never broken across two
  // lines (#722): a narrow tooltip read "200.0" on one line and "Mb/s" on the
  // next. A row still wraps between its name and its values, and between the
  // A and the Z side.
  const tooltipValue = (text: string) => <span style={{ whiteSpace: 'nowrap' }}>{text}</span>;
  // The sides of a row, "at CORE-A: 200.0 Mb/s, at CORE-B: 100.0 Mb/s".
  const tooltipSideParts = (parts: Array<{ name: string; value: string }>) =>
    parts.map((part, k) => (
      <React.Fragment key={k}>
        {k > 0 ? ', ' : ''}
        {part.name}: {tooltipValue(part.value)}
      </React.Fragment>
    ));

  // The tooltip rows of an unknown link (#568), one for each reading that is
  // unknown, each named after what it is about: the status, then the A side
  // and the Z side, named as the other rows name them. Empty when nothing on
  // the link is unknown. A DOWN link has none. The rows are keyed by their
  // place: two sides can read the same ("at SW" at both ends).
  // The status row of a link with Status Mappings (#557): its state and the
  // reading it was mapped from, "Status: Degraded (0.75)". Null on a link
  // without mappings, which keeps the tooltip it always had, and on one with
  // no reading (its Unknown row says so).
  const linkStatusRow = (d: DrawnLink): string | null => {
    if (d.statusReading === undefined || d.statusUnknown) {
      return null;
    }
    const state = d.isDown ? 'down' : d.statusDegraded ? 'degraded' : 'up';
    // The reading as it was compared, to three decimals at most: "0.75".
    return `Status: ${linkStatusLabel(state)} (${Number(d.statusReading.toFixed(3))})`;
  };

  const linkNoDataRows = (hovered: HoveredLink): string[] => {
    const d = hovered.link;
    if (d.isDown) {
      return [];
    }
    const rows: string[] = [];
    if (d.statusUnknown && d.statusQuery) {
      rows.push(`Status: ${noDataSince(d.statusQuery)}`);
    }
    for (const side of TOOLTIP_SIDES) {
      const query = d.sides[side].query;
      if (d.sides[side].missingAs === 'unknown' && query) {
        rows.push(`${tooltipSideName(hovered, side)}: ${noDataSince(query)}`);
      }
    }
    return rows;
  };

  // A signed reading (#461) has no capacity, so its side lists no Bandwidth
  // or Throughput row. Signed comes from the side's own scale (#469).
  const tooltipCapacitySides = (link: DrawnLink) =>
    TOOLTIP_SIDES.filter(
      (side) => !(link.sides[side].scale ?? scales.fallback).signed && link.sides[side].bandwidth > 0
    );

  // The tooltip's second reading rows (#470), worded like the Usage row: A
  // then Z (#571), each side named as the other rows name it. Only the sides
  // that have a second reading, one row per name: each side carries its own
  // name (a VIA chain can show two links' sides), so "Traffic - at CORE-A: …,
  // at CORE-B: …" when both share one, a row each when they differ, and
  // "Second reading" for a side without one. Empty when neither side has one.
  const tooltipSecondReadings = (
    hovered: HoveredLink
  ): Array<{ name: string; parts: Array<{ name: string; value: string }> }> => {
    const rows: Array<{ name: string; parts: Array<{ name: string; value: string }> }> = [];
    const link = hovered.link;
    TOOLTIP_SIDES.filter((side) => link.sides[side].secondaryQuery).forEach((side) => {
      const name = link.sides[side].secondaryName ?? 'Second reading';
      const part = { name: tooltipSideName(hovered, side), value: link.sides[side].secondaryText ?? 'n/a' };
      const row = rows.find((r) => r.name === name);
      if (row) {
        row.parts.push(part);
      } else {
        rows.push({ name, parts: [part] });
      }
    });
    return rows;
  };

  // Navigate to a user-provided dashboard link only if it passes URL validation.
  // Values may have been produced by template-variable substitution at runtime,
  // so they are re-sanitized here before ever reaching window.open.
  const openDashboardLink = (rawLink: string | undefined, sameTab = false) => {
    const safeLink = sanitizeUrl(rawLink);
    if (safeLink) {
      window.open(withGrafanaSubPath(safeLink), sameTab ? '_self' : '_blank', 'noopener,noreferrer');
    }
  };

  // A zone's dashboard link opens the way a node's does (#530).
  const openZoneLink = (zone: DrawnZone) => openDashboardLink(zone.link, zone.openInSameTab);

  // Keyboard access in view mode (MapA11yLayer). Focus opens the same tooltip
  // as hover, at the focused element; blur and Escape close it; Enter and
  // Space open the drill-down link exactly as a click does. The only state
  // added is which link shows a focus ring: one id for the whole panel.
  const linkTooltipId = useId();
  const nodeTooltipId = useId();
  // Hover tooltips open beside the cursor and are then kept inside the panel
  // (#572): each is measured after it renders, and moved only if it would
  // overflow an edge. It depends on what the tooltip shows: the hovered item
  // (a new object on every move), the data and the tooltip settings.
  // The size is stored only when it changes, so a move costs one extra render
  // only then. It is compared here, not in a state updater: React renders the
  // panel again to run an updater, even one that returns the same size, and
  // that doubled the renders of every mouse move.
  const linkTooltipRef = useRef<HTMLDivElement>(null);
  const nodeTooltipRef = useRef<HTMLDivElement>(null);
  const [linkTooltipSize, setLinkTooltipSize] = useState({ width: 0, height: 0 });
  const [nodeTooltipSize, setNodeTooltipSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const measure = (
      el: HTMLDivElement | null,
      stored: { width: number; height: number },
      store: (size: { width: number; height: number }) => void
    ) => {
      if (!el) {
        return;
      }
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      if (width !== stored.width || height !== stored.height) {
        store({ width, height });
      }
    };
    measure(linkTooltipRef.current, linkTooltipSize, setLinkTooltipSize);
    measure(nodeTooltipRef.current, nodeTooltipSize, setNodeTooltipSize);
  }, [hoveredLink, hoveredNode, data, wm?.settings?.tooltip, linkTooltipSize, nodeTooltipSize]);
  // Sized by its content, never wider than the panel (#631). Left to itself,
  // an absolutely positioned box is only as wide as the room between `left`
  // and the panel's right edge, and the flip is a transform, which doesn't
  // change layout, so near the right edge the tooltip wrapped into a narrow
  // column. A tooltip with a graph is as wide as the graph, which has a fixed
  // width, and its text wraps at word boundaries to fit: sized by its longest
  // line instead, it left an empty strip beside the graph. Without a graph it
  // is as wide as its longest line. A word wider than the panel, such as a
  // node label with no spaces, breaks wherever it must: otherwise it ran past
  // the capped box, and the centred headers cut off both of its ends.
  const tooltipStyle = (
    mouseX: number,
    mouseY: number,
    size: { width: number; height: number },
    sizedByGraph = false
  ) => ({
    top: mouseY - 10,
    // Left of the cursor when it flips, never under it (#722).
    left: tooltipLeft(mouseX, width2),
    width: sizedByGraph ? 'min-content' : 'max-content',
    maxWidth: width2,
    overflowWrap: 'anywhere' as const,
    transform: tooltipTransform(
      mouseX,
      mouseY,
      width2,
      tooltipNudge({ x: mouseX, y: mouseY, ...size, boundsWidth: width2, boundsHeight: height2 })
    ),
  });
  // The link whose focus ring shows; with a side, only that half's.
  const [focusRing, setFocusRing] = useState<{ linkId: string; side?: 'A' | 'Z' } | null>(null);
  // The handlers run in events, after commit; refreshing them after each
  // render keeps them reading this render's state without re-rendering the
  // memoized layer, which only ever sees the stable wrappers below.
  const a11yImpl = useRef<A11yHandlers | null>(null);
  // The side a link stop stands for: a half that is a stop of its own is its
  // side; a link reached once is A, or Z when only Z has a drill-down, since
  // Enter then opens Z's. Focus shows that side's tooltip, so the tooltip
  // offers the page Enter opens.
  const stopSide = (target: { link: DrawnLink; side?: 'A' | 'Z' }): 'A' | 'Z' => {
    if (target.side) {
      return target.side;
    }
    const chain = linkChainFrom(target.link, links, tempNodes);
    return !hasUsableLink(target.link.sides.A.dashboardLink) &&
      hasUsableLink(chain[chain.length - 1].sides.Z.dashboardLink)
      ? 'Z'
      : 'A';
  };
  useLayoutEffect(() => {
    a11yImpl.current = {
      focus: (target, el) => {
        const r = el.getBoundingClientRect();
        if (target.kind === 'node') {
          // Beside the node, as if the cursor were on its right edge.
          openNodeTooltip(target.node, r.right, r.top + r.height / 2);
        } else {
          openLinkTooltip(target.link, stopSide(target), r.left + r.width / 2, r.top + r.height / 2);
          // The ring is for keyboard focus only (:focus-visible), like the
          // node ring, which CSS draws.
          let keyboard = true;
          try {
            keyboard = el.matches(':focus-visible');
          } catch (e) {
            // A browser without :focus-visible: focus here can only come from
            // the keyboard, since the targets take no pointer events.
          }
          setFocusRing(keyboard ? { linkId: target.link.id, side: target.side } : null);
        }
      },
      blur: () => {
        setHoveredLink(null as unknown as HoveredLink);
        setHoveredNode(null as unknown as HoveredNode);
        setFocusRing(null);
      },
      escape: () => {
        const open = Boolean(hoveredLink || hoveredNode);
        setHoveredLink(null as unknown as HoveredLink);
        setHoveredNode(null as unknown as HoveredNode);
        return open;
      },
      activate: (target) => {
        if (target.kind === 'node') {
          const node = tempNodes[target.node.index] ?? target.node;
          if (!hasUsableLink(node.dashboardLink)) {
            return false;
          }
          openDashboardLink(node.dashboardLink, node.openInSameTab);
          return true;
        }
        // A click opens the link of the half it lands on. A half that is a
        // stop of its own opens its side's link; a link reached once opens
        // A's link, or Z's (the chain's last segment's) when only Z has one.
        const side = stopSide(target);
        const href =
          side === 'Z' && !target.side
            ? linkChainFrom(target.link, links, tempNodes).slice(-1)[0].sides.Z.dashboardLink
            : target.link.sides[side].dashboardLink;
        if (!hasUsableLink(href)) {
          return false;
        }
        openDashboardLink(href);
        return true;
      },
    };
  });
  // Stable for the memoized layer; each call runs the latest implementation.
  // Bound, not closures made here, which would keep the first render's data
  // update alive for the panel's lifetime (#722).
  const a11yHandlers: A11yHandlers = useCallsLatestMethods(a11yImpl, A11Y_HANDLERS);
  // The target whose tooltip is open, so that tooltip describes it. Plain
  // strings, so the memoized layer re-renders only when they change.
  // A hovered or focused node's mapped status in words. A mapped status shows
  // only as the node's color, so its tooltip says it too, for a viewer who
  // can't tell the colors apart; a node with no tooltip metrics gets a
  // tooltip for it.
  const hoveredNodeStatusText = hoveredNode && wm ? nodeMappedText(hoveredNode.node) : null;
  const hoveredNodeHasTooltip = Boolean(hoveredNode && hasNodeTooltip(hoveredNode.node));
  const describedKey = hoveredLink
    ? `link:${hoveredLink.link.id}:${hoveredLink.side}`
    : hoveredNode && hoveredNodeHasTooltip
      ? `node:${hoveredNode.node.id}`
      : null;
  const describedById = hoveredLink ? linkTooltipId : describedKey ? nodeTooltipId : null;

  // Build an in-panel notice for query errors or missing data so operators can
  // diagnose problems without opening the browser console. The map still renders
  // underneath; the notice is a non-interactive banner overlaid at the top.
  const dataNotice: { level: 'error' | 'info' | 'hint'; message: string } | null = (() => {
    if (data.state === LoadingState.Error) {
      const message = data.error?.message || data.errors?.[0]?.message || 'A query returned an error.';
      return { level: 'error', message: `Query error: ${message}` };
    }
    // A broken background (#344) is edit-mode only and ranks below a query
    // error, but above the no-data hint: it is a configuration mistake the
    // editor can see and fix immediately. Gated on isEditMode HERE as well as
    // in the probe effect — the effect's reset runs after the render that
    // switched modes, so without this the banner can flash once in view mode.
    if (isEditMode && bgImageStatus === 'rejected') {
      return {
        level: 'error',
        message:
          'Background image source was rejected. Use an http(s) or relative URL, or upload a PNG, JPEG, GIF, WebP, or SVG file.',
      };
    }
    if (isEditMode && bgImageStatus === 'failed') {
      return {
        level: 'error',
        message: `Background image failed to load: ${bgSafeSrc.startsWith('data:') ? 'embedded image is not valid' : bgSafeSrc}`,
      };
    }
    // A map saved by a newer plugin release: tell the editor, who is the one
    // who could save it. Viewers just see the map. Ranks below the background
    // errors above, which the editor can fix right now.
    if (isEditMode && newerSchema) {
      return {
        level: 'info',
        message: `This map was saved by a newer version of the plugin (map version ${options.weathermap.version}). This release supports map version ${CURRENT_VERSION}, so it won't save changes to the map's format. Update the plugin to edit it safely.`,
      };
    }
    // Only warn about missing data when the map actually expects some: at
    // least one node or link is bound to a series. A topology-only map is
    // fine. The notice shows exactly when none of the bound series has a
    // reading (#569), resolved as the panel resolves them, so one empty query
    // on an otherwise healthy map never raises it. Kept short: it sits over
    // the map, on one line on a wide panel. It wraps as every notice does, at
    // about half the panel's width, which keeps a narrow panel's legend
    // title clear. What to check is in the FAQ (website/docs/faq.md).
    if (boundSeries.expected && !boundSeries.withData && data.state !== LoadingState.Loading) {
      return {
        level: 'info',
        message:
          seriesWithData.size === 0
            ? 'No data returned by the panel’s queries.'
            : 'Data returned, but none for this map’s series.',
      };
    }
    // A new panel's starter map, nothing bound yet (#557): say how to start,
    // to whoever is editing it. Gone once a query is bound, and never on a
    // map with nodes or links of its own.
    if (isEditMode && isUntouchedStarterMap(wm)) {
      return { level: 'hint', message: STARTER_HINT };
    }
    return null;
  })();

  if (wm) {
    // Whether anything drawn is unknown (#568): the status legend gains its
    // Unknown row only then.
    const mapHasUnknown =
      Boolean(wm.settings.statusLegend?.enabled) &&
      canBeUnknown &&
      (resolvedLinks.some((d) => d.nodes[0].id !== d.nodes[1].id && (halfUnknown(d, 'A') || halfUnknown(d, 'Z'))) ||
        nodes.some((n) => !n.isConnection && n.label !== undefined && nodeIsUnknown(n)));
    // The link types the map uses (#268), listed under the status rows when
    // the status legend is set to list them.
    const typeLegendRows =
      wm.settings.statusLegend?.enabled && wm.settings.statusLegend.linkTypes === true
        ? linkTypeLegendRows(resolvedLinks.filter((d) => d.nodes[0].id !== d.nodes[1].id).map((d) => d.presentation))
        : [];
    // A degraded link on the map (#557): the status legend gains a Degraded
    // row, in the first one's outline color, only then.
    const degradedLegendColor = wm.settings.statusLegend?.enabled
      ? (() => {
          const first = resolvedLinks.find(
            (d) => d.statusDegraded && !d.isDown && !d.statusUnknown && d.nodes[0].id !== d.nodes[1].id
          );
          return first ? first.statusDegradedColor || DEGRADED_COLOR : null;
        })()
      : null;
    // The corner timestamp. With the timeline bar shown it is drawn inside the
    // bar and lifted just above it, so the bar never covers it whatever the
    // bar's height; without the bar it sits in the corner as before. Inside
    // the bar it is a span: absolutely positioned, so the tag changes nothing
    // on screen, and it stays apart from the slider's own div.
    const cornerTimestamp = (aboveTimeline: boolean) => {
      const Tag = aboveTimeline ? 'span' : 'div';
      return (
        <Tag
          ref={timestampRef as React.Ref<HTMLDivElement & HTMLSpanElement>}
          // Moved off a legend that had no room to move off it, or off the
          // notice (#544), or along the bottom edge, or else the top, off the
          // map's nodes, links and labels (#722); no style otherwise, exactly
          // as before.
          style={legendSpots.timestamp && { transform: shiftTransform(legendSpots.timestamp) }}
          className={cx(
            styles.timeText,
            aboveTimeline && styles.timeTextAboveTimeline,
            css`
              color: ${contrastTextOn(wm.settings.panel.backgroundColor, theme)};
            `
          )}
        >
          {/* The moment the map shows: the end of the range, or the time
              the Timeline Slider is scrubbed to (#722). In Grafana's own date
              format and the dashboard's time zone, as the time picker and the
              timeline label show times. */}
          {wm.settings.panel.showTimestamp ? dateTimeFormat(momentShown, { timeZone }) : ''}
        </Tag>
      );
    };

    // One row of the animation legend: a swatch followed by its description.
    // The status and animation legend cards' colors (#722).
    const legendCard = legendCardTheme(theme, mapBackdrop);
    const legendRowClass = css`
      display: flex;
      align-items: center;
      gap: ${theme.spacing(0.75)};
      line-height: ${theme.typography.bodySmall.lineHeight};
    `;

    // Saved tooltip settings are checked before they are written into the
    // tooltip rules below, so a hand-edited value cannot close the rule and
    // style the rest of the page. Valid values pass through unchanged.
    const tooltipBackground = safeCssColor(wm.settings.tooltip.backgroundColor, theme.colors.background.canvas);
    const tooltipTextColor = resolveTooltipTextColor(wm.settings.tooltip, theme);
    const tooltipFontSize = safeCssNumber(wm.settings.tooltip.fontSize, 9);
    const hoveredLinkBorder = hoveredLink
      ? safeCssColor(getSideColor(hoveredLink.link.sides[hoveredLink.side]), theme.colors.border.medium)
      : '';
    // Where a box on the map is drawn in the panel, in the map's saved view,
    // for docking the compact legend (#545): in the height the map is drawn
    // in, above the timeline bar (#616).
    const onPanel = (b: { x1: number; y1: number; x2: number; y2: number }) =>
      mapBoxToPanel(
        b,
        { panelSize: wm.settings.panel.panelSize, zoomScale: savedZoomScale, offset: wm.settings.panel.offset },
        { width: width2, height: mapHeight }
      );
    // Pan and zoom: centers the zoomed viewBox on the panel, then pans.
    const mapTransform = `translate(${mapShift.x}, ${mapShift.y})`;

    return (
      <div
        ref={wrapperRef}
        className={cx(
          styles.wrapper,
          css`
            width: ${width2}px;
            height: ${height2}px;
            position: relative;
          `
        )}
      >
        {dataNotice ? (
          <div
            // A hint is no alarm: it is read out once, politely.
            role={dataNotice.level === 'hint' ? 'status' : 'alert'}
            data-testid="weathermap-data-notice"
            className={css`
              position: absolute;
              top: ${theme.spacing(1)};
              left: 50%;
              transform: translateX(-50%);
              ${noticeWidth(dataNotice.level)}
              /*
                Was a literal 9999. theme.zIndex.tooltip keeps the notice above
                the map while staying below the hover tooltips (portal), which
                is the same order the old 9999 / 10000 pair produced.
              */
              z-index: ${theme.zIndex.tooltip};
              pointer-events: none;
              padding: ${theme.spacing(0.75, 1.5)};
              border-radius: ${theme.shape.radius.default};
              font-size: ${theme.typography.bodySmall.fontSize};
              text-align: center;
              box-shadow: ${theme.shadows.z1};
              background-color: ${
                dataNotice.level === 'error'
                  ? theme.colors.error.main
                  : dataNotice.level === 'hint'
                    ? theme.colors.background.secondary
                    : theme.colors.warning.main
              };
              color: ${
                dataNotice.level === 'error'
                  ? theme.colors.error.contrastText
                  : dataNotice.level === 'hint'
                    ? theme.colors.text.primary
                    : theme.colors.warning.contrastText
              };
            `}
          >
            {dataNotice.message}
          </div>
        ) : (
          ''
        )}
        {hoveredLink ? (
          <div
            data-testid="weathermap-link-tooltip"
            onMouseEnter={cancelLinkDismiss}
            onMouseLeave={handleLinkTooltipLeave}
            id={linkTooltipId}
            ref={linkTooltipRef}
            role="tooltip"
            style={tooltipStyle(hoveredLink.mouseX, hoveredLink.mouseY, linkTooltipSize, linkTooltipHasGraph)}
            className={css`
              position: absolute;
              pointer-events: ${linkTooltipHasGraph ? 'auto' : 'none'};
              background-color: ${tooltipBackground};
              color: ${tooltipTextColor} !important;
              font-size: ${tooltipFontSize}px !important;
              z-index: ${theme.zIndex.portal};
              display: flex;
              flex-direction: column;
              padding: ${tooltipFontSize}px;
              border-radius: ${theme.shape.radius.default};
              border: 1px solid ${hoveredLinkBorder};
            `}
          >
            <div
              style={{
                fontSize: wm.settings.tooltip.fontSize,
                borderBottom: `1px solid ${theme.colors.border.medium}`,
                marginBottom: '4px',
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              {linkDisplayName(hoveredLink.link) ?? (
                <>
                  {hoveredLink.link.source.label} {hoveredLink.side === 'A' ? '→' : '←'} {hoveredLink.link.target.label}
                </>
              )}
            </div>
            {hoveredLink.link.presentation?.name && (
              // The link's type (#268).
              <div data-testid="weathermap-tooltip-link-type" style={{ fontSize: wm.settings.tooltip.fontSize }}>
                Type: {hoveredLink.link.presentation.name}
              </div>
            )}
            {linkStatusRow(hoveredLink.link) !== null && (
              <div data-testid="weathermap-tooltip-link-status" style={{ fontSize: wm.settings.tooltip.fontSize }}>
                {linkStatusRow(hoveredLink.link)}
              </div>
            )}
            {isLinkRole(hoveredLink.link.role) && (
              <div data-testid="weathermap-tooltip-link-role" style={{ fontSize: wm.settings.tooltip.fontSize }}>
                Role: {linkRoleText(hoveredLink.link.role, hoveredLink.link.backupActive)}
              </div>
            )}
            {linkNoDataRows(hoveredLink).map((row, i) => (
              <div key={i} data-testid="weathermap-tooltip-no-data" style={{ fontSize: wm.settings.tooltip.fontSize }}>
                {row}
              </div>
            ))}
            <div style={{ fontSize: wm.settings.tooltip.fontSize }}>
              Usage -{' '}
              {tooltipSideParts(
                TOOLTIP_SIDES.map((side) => ({
                  name: tooltipSideName(hoveredLink, side),
                  value: hoveredLink.link.sides[side].currentValueText,
                }))
              )}
            </div>
            {tooltipSecondReadings(hoveredLink).map((row) => (
              <div key={row.name} style={{ fontSize: wm.settings.tooltip.fontSize }}>
                {row.name} - {tooltipSideParts(row.parts)}
              </div>
            ))}
            {tooltipCapacitySides(hoveredLink.link).length > 0 && (
              <>
                {/* A capacity that isn't bandwidth goes by its own name, and
                    the share of it is "Used" (#557). */}
                <div style={{ fontSize: wm.settings.tooltip.fontSize }}>
                  {capacityName(hoveredLink.link) ?? 'Bandwidth'} -{' '}
                  {tooltipSideParts(
                    tooltipCapacitySides(hoveredLink.link).map((side) => ({
                      name: tooltipSideName(hoveredLink, side),
                      value: hoveredLink.link.sides[side].currentBandwidthText,
                    }))
                  )}
                </div>
                <div style={{ fontSize: wm.settings.tooltip.fontSize }}>
                  {capacityName(hoveredLink.link) ? 'Used' : 'Throughput'} (%) -{' '}
                  {tooltipSideParts(
                    tooltipCapacitySides(hoveredLink.link).map((side) => ({
                      name: tooltipSideName(hoveredLink, side),
                      // A side with no reading: "n/a".
                      value: hoveredLink.link.sides[side].hasValue
                        ? hoveredLink.link.sides[side].currentPercentageText
                        : 'n/a',
                    }))
                  )}
                </div>
              </>
            )}
            {hoveredLink.link.tooltipMetrics && hoveredLink.link.tooltipMetrics.length > 0 && (
              <div
                style={{ borderTop: `1px solid ${theme.colors.border.medium}`, marginTop: '4px', paddingTop: '4px' }}
              >
                {hoveredLink.link.tooltipMetrics.map((metric: LinkTooltipMetric, idx: number) => {
                  // A metric without units of its own is written in the
                  // link's units, profile-aware (#469).
                  const fmt = getlinkValueFormatter(
                    metric.units || linkUnits(hoveredLink.link, scales, wm.settings.link.defaultUnits)
                  );
                  // The metric's own Decimals, else the panel's (#557).
                  const linkDecimals = decimalsOrPanel(metric.decimals, wm.settings.link.linkDecimals);
                  const aSideValue = metric.queryA
                    ? valueWithMode(metric.queryA, metric.valueMappingMode, true)
                    : undefined;
                  const zSideValue = metric.queryZ
                    ? valueWithMode(metric.queryZ, metric.valueMappingMode, true)
                    : undefined;
                  const fmtVal = (v: number | undefined) => {
                    if (v === undefined) {
                      return 'n/a';
                    }
                    // A mapped reading shows its text (#557).
                    return mappedMetricText(v, metric.valueMappings) ?? formatValueText(fmt(v, linkDecimals));
                  };
                  const hasA = metric.queryA !== undefined && metric.queryA !== '';
                  const hasZ = metric.queryZ !== undefined && metric.queryZ !== '';
                  // A reading of the whole link (#557), latency or a BGP
                  // session's state: one row with no side, read from its
                  // query (the A side's, else the Z side's).
                  if (isWholeLinkMetric(metric)) {
                    return (
                      <div key={idx} style={{ fontSize: wm.settings.tooltip.fontSize }}>
                        {metric.label}
                        {hasA || hasZ ? <>: {tooltipValue(fmtVal(hasA ? aSideValue : zSideValue))}</> : ''}
                      </div>
                    );
                  }
                  const parts: Array<{ name: string; value: string }> = [];
                  if (hasA) {
                    parts.push({ name: tooltipSideName(hoveredLink, 'A'), value: fmtVal(aSideValue) });
                  }
                  if (hasZ) {
                    parts.push({ name: tooltipSideName(hoveredLink, 'Z'), value: fmtVal(zSideValue) });
                  }
                  return (
                    <div key={idx} style={{ fontSize: wm.settings.tooltip.fontSize }}>
                      {metric.label}
                      {parts.length > 0 ? <> - {tooltipSideParts(parts)}</> : ''}
                    </div>
                  );
                })}
              </div>
            )}
            {hasUsableLink(hoveredLink.link.sides[hoveredLink.side].dashboardLink) && (
              <div style={{ fontSize: wm.settings.tooltip.fontSize, paddingBottom: '4px' }}>Click to see more.</div>
            )}
            <LinkTooltipGraph
              data={data}
              queryA={hoveredLink.link.sides.A.query}
              queryZ={hoveredLink.link.sides.Z.query}
              timeRange={timeRange}
              timeZone={timeZone}
              settings={tooltipSettings}
              bandwidth={hoveredLink.link.sides[hoveredLink.side].bandwidth}
              units={linkUnits(hoveredLink.link, scales, wm.settings.link.defaultUnits)}
              inboundLabel={tooltipSideName(hoveredLink, 'Z')}
              outboundLabel={tooltipSideName(hoveredLink, 'A')}
            />
          </div>
        ) : (
          ''
        )}
        {hoveredNode && hoveredNodeHasTooltip ? (
          <div
            data-testid="weathermap-node-tooltip"
            id={nodeTooltipId}
            ref={nodeTooltipRef}
            role="tooltip"
            style={tooltipStyle(hoveredNode.mouseX, hoveredNode.mouseY, nodeTooltipSize)}
            className={css`
              position: absolute;
              pointer-events: none;
              background-color: ${tooltipBackground};
              color: ${tooltipTextColor} !important;
              font-size: ${tooltipFontSize}px !important;
              z-index: ${theme.zIndex.portal};
              display: flex;
              flex-direction: column;
              padding: ${tooltipFontSize}px;
              border-radius: ${theme.shape.radius.default};
              border: 1px solid ${theme.colors.border.medium};
            `}
          >
            <div
              style={{
                fontSize: wm.settings.tooltip.fontSize,
                borderBottom: `1px solid ${theme.colors.border.medium}`,
                marginBottom: '4px',
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              {hoveredNode.node.label}
            </div>
            {hoveredNodeStatusText !== null && (
              <div data-testid="weathermap-node-tooltip-status" style={{ fontSize: wm.settings.tooltip.fontSize }}>
                Status: {hoveredNodeStatusText}
              </div>
            )}
            {nodeIsUnknown(hoveredNode.node) && (
              <div data-testid="weathermap-tooltip-no-data" style={{ fontSize: wm.settings.tooltip.fontSize }}>
                Status: {noDataSince(hoveredNode.node.statusQuery)}
              </div>
            )}
            {(hoveredNode.node.tooltipMetrics ?? []).map((metric: NodeTooltipMetric, idx: number) => {
              const fmt = getlinkValueFormatter(metric.units || 'none');
              const raw = metric.query ? valueWithMode(metric.query, metric.valueMappingMode, true) : undefined;
              let valueText = 'n/a';
              if (raw !== undefined) {
                // A mapped reading shows its text (#557).
                valueText =
                  mappedMetricText(raw, metric.valueMappings) ??
                  formatValueText(fmt(raw, decimalsOrPanel(metric.decimals, wm.settings.link.linkDecimals)));
              }
              return (
                <div key={idx} style={{ fontSize: wm.settings.tooltip.fontSize }}>
                  {metric.label ? `${metric.label}: ` : ''}
                  {valueText}
                </div>
              );
            })}
          </div>
        ) : (
          ''
        )}
        {compactLegend ? (
          // One bar per block, docked where it covers no node (#545). Docked
          // against the map's saved view, so it stays put while a viewer pans
          // or zooms.
          <CompactColorScale
            scales={(showDefaultLegend ? [scales.fallback, ...profileLegends] : profileLegends).map(legendScale)}
            settings={legendSettings(wm.settings)}
            stacked={profileLegends.length > 0}
            panel={{ width: width2, height: height2 }}
            nodes={nodes.flatMap((n) => drawnBoxesOf(n)).map(onPanel)}
            avoid={compactAround ? (box?: LegendBox) => overlaysAround(compactAround, box) : []}
            map={onPanel({
              x1: 0,
              y1: 0,
              x2: wm.settings.panel.panelSize.width,
              y2: wm.settings.panel.panelSize.height,
            })}
            // Where it covers no node, at a spot clear of where the links
            // turn too where one is (#722): over a turn it still shows.
            clear={(box: LegendBox) => !coversTurn(box, drawnContent)}
            // The timeline bar's measured height; before it is measured, the
            // height it usually is.
            bottomReserve={timelineEnabled && timeToMs > timeFromMs ? timelineHeight || theme.spacing.gridSize * 6 : 0}
            backing={legendBacking}
            id={collapsedLegendId('colorScale')}
            hidden={hiddenLegend('colorScale')}
          />
        ) : profileLegends.length === 0 ? (
          showDefaultLegend && (
            <ColorScale thresholds={wm.scale} settings={legendSettings(wm.settings)} spot={legendSpots.colorScale} />
          )
        ) : stackBlocks.length === 0 ? null : (
          // Scale profiles in use (#469): their blocks stack below the default
          // block (while a link uses it), in one column at the default block's
          // position. The stack stays inside the panel and scrolls when it
          // doesn't fit. Maps without profiles in use render the default
          // block alone, exactly as before. No stack when no block has
          // anything to show (#722).
          <div
            ref={legendStackRef}
            onScroll={markLegendFade}
            data-testid="color-scale-stack"
            role="group"
            aria-label={LEGEND_STACK_LABEL}
            className={css`
              background: ${legendBacking};
              border-radius: ${theme.shape.radius.default};
              /* A thin scrollbar in theme colors, not the native one. */
              scrollbar-width: thin;
              scrollbar-color: ${theme.colors.border.strong} transparent;
              &::-webkit-scrollbar {
                width: ${theme.spacing(0.75)};
              }
              &::-webkit-scrollbar-thumb {
                background: ${theme.colors.border.strong};
                border-radius: ${theme.shape.radius.default};
              }
              /* Soft edges: each one fades only while blocks are hidden past it. */
              --nwm-legend-fade-top: 0px;
              --nwm-legend-fade-bottom: 0px;
              &[data-more-above='true'] {
                --nwm-legend-fade-top: ${theme.spacing(3)};
              }
              &[data-more-below='true'] {
                --nwm-legend-fade-bottom: ${theme.spacing(3)};
              }
              &[data-more-above='true'],
              &[data-more-below='true'] {
                mask-image: linear-gradient(
                  to bottom,
                  transparent 0,
                  black var(--nwm-legend-fade-top),
                  black calc(100% - var(--nwm-legend-fade-bottom)),
                  transparent 100%
                );
              }
              ${legendStackFocus(theme)}
              position: relative;
              top: ${legendTop}%;
              left: ${legendLeft}%;
              /* Fallbacks until fitLegendStack measures the panel. */
              max-height: calc(${Math.max(0, 100 - legendTop)}% - ${LEGEND_GAP}px);
              max-width: calc(${Math.max(0, 100 - legendLeft)}% - ${LEGEND_GAP}px);
              overflow: auto;
              /* Local stacking above the map SVG, like the default block. */
              z-index: 2;
              display: flex;
              flex-direction: column;
              align-items: flex-start;
              gap: ${theme.spacing(1)};
              width: fit-content;
            `}
          >
            {stackBlocks.map(({ id, block }) => (
              <ColorScale key={id} {...block} stacked />
            ))}
          </div>
        )}
        {/*
          Built-in animation legend (#273): explains the animation glyphs and
          renders ONLY on a panel with animation turned on, so maps without
          animation never show it (and it cannot be confused with the
          utilization scale). The moving-dots row shows only while dots are
          drawn. In view mode, with animation paused for reduced motion or the
          timeline, the legend stays, static, for the ✕ badges still drawn;
          in edit mode, which shows no static badges, it shows only while
          animation runs, as before.
        */}
        {(wm.settings.animation?.showLegend ?? true) && (animationActive || (animationConfigured && !isEditMode)) ? (
          <div
            // With the Timeline Slider on, the legend sits above the bar, as
            // the corner timestamp does, so it never covers the bar's time
            // label (#677). Without the bar it stays where it always was.
            // On a panel too narrow for both, it moves off the corner
            // timestamp (#711).
            style={withHidden(
              animationLegendStyle(timelineHeight, legendSpots.animationLegend),
              hiddenLegend('animationLegend')
            )}
            id={collapsedLegendId('animationLegend')}
            className={css`
              position: absolute;
              bottom: 1%;
              left: 1%;
              /* Local stacking above the map SVG only — not an overlay layer,
                 so no theme.zIndex token applies. */
              z-index: 2;
              padding: ${theme.spacing(0.75, 1.25)};
              border-radius: ${theme.shape.radius.default};
              background-color: ${legendCard.colors.background.secondary};
              border: 1px solid ${legendCard.colors.border.weak};
              font-size: ${theme.typography.bodySmall.fontSize};
              pointer-events: none;
              color: ${legendCard.colors.text.primary};
            `}
            data-testid="animation-legend"
          >
            {animationActive && (
              <div className={legendRowClass}>
                <span
                  className={css`
                    width: ${theme.spacing(1)};
                    height: ${theme.spacing(1)};
                    border-radius: ${theme.shape.radius.circle};
                    background-color: ${legendCard.colors.success.main};
                    display: inline-block;
                  `}
                ></span>
                moving dots — live traffic (speed &amp; density follow utilization)
              </div>
            )}
            <div className={legendRowClass}>
              <span
                className={css`
                  width: ${theme.spacing(1.5)};
                  height: ${theme.spacing(1.5)};
                  border-radius: ${theme.shape.radius.circle};
                  border: 1.5px solid ${legendCard.colors.text.secondary};
                  color: ${legendCard.colors.text.primary};
                  display: inline-flex;
                  align-items: center;
                  justify-content: center;
                  font-size: ${theme.typography.pxToRem(9)};
                  font-weight: ${theme.typography.fontWeightBold};
                `}
              >
                ✕
              </span>
              static ✕ + DOWN — link down, no traffic (warm line colors = utilization, not failure)
            </div>
          </div>
        ) : (
          ''
        )}
        {wm.settings.statusLegend?.enabled &&
        (wm.settings.statusLegend.items.length > 0 ||
          mapHasUnknown ||
          degradedLegendColor !== null ||
          typeLegendRows.length > 0) ? (
          <div
            className={css`
              position: absolute;
              top: ${safeCssNumber(wm.settings.statusLegend.position.y, 1)}%;
              left: ${safeCssNumber(wm.settings.statusLegend.position.x, 1)}%;
              /* Local stacking above the map SVG only — not an overlay layer,
                 so no theme.zIndex token applies. */
              z-index: 2;
              padding: ${theme.spacing(0.75, 1.25)};
              border-radius: ${theme.shape.radius.default};
              background-color: ${legendCard.colors.background.secondary};
              border: 1px solid ${legendCard.colors.border.weak};
              font-size: ${theme.typography.bodySmall.fontSize};
              pointer-events: none;
            `}
            data-testid="status-legend"
            // The card's own text color only where it is not the theme's
            // (#722): every other map keeps exactly the markup it had.
            style={
              legendCard === theme
                ? withHidden(legendSpots.statusLegend, hiddenLegend('statusLegend'))
                : {
                    ...withHidden(legendSpots.statusLegend, hiddenLegend('statusLegend')),
                    color: legendCard.colors.text.primary,
                  }
            }
            id={collapsedLegendId('statusLegend')}
          >
            {wm.settings.statusLegend.items.map((item, i) => (
              <div key={i} className={legendRowClass}>
                {/* A dot: the theme's default radius rounds it only where
                    that is half its size (Grafana 12 on), not on Grafana 11's
                    2 px (#722). */}
                <span
                  className={css`
                    width: ${theme.spacing(1.25)};
                    height: ${theme.spacing(1.25)};
                    border-radius: ${theme.shape.radius.circle};
                    display: inline-block;
                  `}
                  style={{ backgroundColor: item.color }}
                ></span>
                {typeof item.label === 'string' ? interpolate(item.label) : item.label}
              </div>
            ))}
            {mapHasUnknown && (
              // Only while something on the map is unknown (#568). A dashed
              // outline, as the links and nodes draw it, not a color swatch.
              <div className={legendRowClass} data-testid="status-legend-unknown">
                <span
                  className={css`
                    width: ${theme.spacing(1.25)};
                    height: ${theme.spacing(1.25)};
                    border-radius: ${theme.shape.radius.circle};
                    display: inline-block;
                    box-sizing: border-box;
                  `}
                  style={{ border: `2px dashed ${unknownColor(legendCard, legendCard.colors.background.secondary)}` }}
                ></span>
                Unknown
              </div>
            )}
            {degradedLegendColor !== null && (
              // A degraded link's ! badge (#557), as the map draws it.
              <div className={legendRowClass} data-testid="status-legend-degraded">
                <span
                  className={css`
                    width: ${theme.spacing(1.5)};
                    height: ${theme.spacing(1.5)};
                    border-radius: ${theme.shape.radius.circle};
                    color: ${legendCard.colors.text.primary};
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    box-sizing: border-box;
                    font-size: ${theme.typography.pxToRem(9)};
                    font-weight: ${theme.typography.fontWeightBold};
                  `}
                  style={{
                    border: `1.5px solid ${readableOn(degradedLegendColor, legendCard.colors.background.secondary)}`,
                  }}
                >
                  {DEGRADED_GLYPH}
                </span>
                Degraded
              </div>
            )}
            {typeLegendRows.length > 0 && (
              // Link types (#268): each type's line, its marker and its name.
              <div
                data-testid="status-legend-link-types"
                className={css`
                  display: flex;
                  flex-direction: column;
                  ${
                    wm.settings.statusLegend.items.length > 0 || mapHasUnknown || degradedLegendColor !== null
                      ? `margin-top: ${theme.spacing(0.5)};
                       padding-top: ${theme.spacing(0.5)};
                       border-top: 1px solid ${legendCard.colors.border.weak};`
                      : ''
                  }
                `}
              >
                <div
                  className={css`
                    color: ${legendCard.colors.text.secondary};
                    line-height: ${theme.typography.bodySmall.lineHeight};
                  `}
                >
                  Link types
                </div>
                {typeLegendRows.map((row, _i, rows) => {
                  // The marker's letters (#722): never smaller than the
                  // map's value labels (up to the legend's own text size),
                  // nor, with Minimum Label Size on, than that minimum, as
                  // every other label. 7.5 px for one letter and 6 for two
                  // were hard to read. Its circle grows to fit them; at
                  // those sizes the sample is drawn exactly as before.
                  const fontOf = (marker: string) =>
                    Math.max(
                      marker.length > 1 ? 6 : 7.5,
                      Math.min(safeCssNumber(wm.settings.fontSizing.link, 0), 12),
                      minLabelSize(wm.settings.fontSizing.minOnScreen)
                    );
                  const radiusOf = (marker: string) => Math.max(6, fontOf(marker) * (marker.length > 1 ? 1 : 0.8));
                  const font = fontOf(row.marker);
                  // Every row's sample as wide as the widest, so the names
                  // beside them line up.
                  const r = Math.max(...rows.map((other) => radiusOf(other.marker)));
                  const [cx, cy] = [31 + r, r + 1];
                  return (
                    <div key={row.key} className={legendRowClass} data-testid="status-legend-link-type">
                      <svg
                        width={32 + 2 * r}
                        height={2 * r + 2}
                        viewBox={`0 0 ${32 + 2 * r} ${2 * r + 2}`}
                        aria-hidden="true"
                        focusable="false"
                      >
                        <line
                          x1={1}
                          y1={cy}
                          x2={row.singleDirection ? 22 : 27}
                          y2={cy}
                          stroke={legendCard.colors.text.secondary}
                          strokeWidth={2}
                          {...lineStyleDash(row.lineStyle, 2)}
                        />
                        {row.singleDirection && (
                          <polygon
                            points={`21,${cy - 4} 28,${cy} 21,${cy + 4}`}
                            fill={legendCard.colors.text.secondary}
                          />
                        )}
                        <circle
                          cx={cx}
                          cy={cy}
                          r={r}
                          fill={getSolidFromAlphaColor(
                            wm.settings.link.label.background,
                            wm.settings.panel.backgroundColor
                          )}
                          stroke={getSolidFromAlphaColor(
                            wm.settings.link.label.border,
                            wm.settings.panel.backgroundColor
                          )}
                          strokeWidth={1}
                        />
                        <text
                          x={cx}
                          y={cy}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={font}
                          fontWeight="bold"
                          fill={wm.settings.link.label.font}
                        >
                          {row.marker}
                        </text>
                      </svg>
                      {row.name}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          ''
        )}
        {legendSpots.collapsed && legendSpots.legendButton ? (
          // On a small panel, the legends that would cover a node wherever
          // they went are hidden, and this shows them (#722). Above them, so
          // a legend shown over it never hides it; in the legends' colors, so
          // it reads on a dark map in the light theme; on a backing of the
          // card's color, as Grafana's button is see-through and the map's
          // lines showed through its text.
          <div
            data-testid="legend-button-spot"
            className={css`
              position: absolute;
              z-index: 3;
              display: flex;
            `}
            style={{
              ...legendSpots.legendButton,
              background: legendCard.colors.background.primary,
              borderRadius: legendCard.shape.radius.default,
            }}
          >
            <ThemeContext.Provider value={legendCard}>
              <Button
                data-testid="legend-button"
                size="sm"
                variant="secondary"
                aria-expanded={legendOpen}
                aria-controls={(['colorScale', 'statusLegend', 'animationLegend'] as const)
                  .flatMap((name) => collapsedLegendId(name) ?? [])
                  .join(' ')}
                title={legendOpen ? 'Hide the legend' : 'Show the legend, hidden so it does not cover the map'}
                onClick={() => setLegendOpen((open) => !open)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && legendOpen) {
                    e.stopPropagation();
                    setLegendOpen(false);
                  }
                }}
              >
                {LEGEND_BUTTON_TEXT}
              </Button>
            </ThemeContext.Provider>
          </div>
        ) : null}
        <svg
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            // With View Mode Zoom & Pan on, the map owns touch panning and
            // zooming (#573); off, the page scrolls past it as before.
            touchAction: viewInteractions ? 'none' : undefined,
            backgroundImage:
              wm.settings.panel.backgroundImage && !wm.settings.panel.backgroundImage.attachToCanvas && bgSafeSrc
                ? `url(${bgSafeSrc})`
                : 'none',
            backgroundSize: wm.settings.panel.backgroundImage?.fit,
            backgroundPosition: 'center',
            backgroundRepeat: 'no-repeat',
            backgroundColor:
              wm.settings.panel.backgroundImage && !wm.settings.panel.backgroundImage.attachToCanvas
                ? 'none'
                : wm.settings.panel.backgroundColor,
          }}
          id={`nw-${wm.id}${isEditMode ? '_' : ''}`}
          // A group, not an img: an img's children are hidden from screen
          // readers, and its nodes and links are focusable parts of it.
          role="group"
          aria-label={mapLabel(
            nodes.filter((n) => !n.isConnection && n.label !== undefined).length,
            links.filter((l) => isA11yLinkStart(l, tempNodes)).length
          )}
          width={width2}
          height={mapHeight}
          xmlns="http://www.w3.org/2000/svg"
          xmlnsXlink="http://www.w3.org/1999/xlink"
          viewBox={`0 0 ${wm.settings.panel.panelSize.width * Math.pow(1.2, renderedZoomScale)} ${
            wm.settings.panel.panelSize.height * Math.pow(1.2, renderedZoomScale)
          }`}
          shapeRendering="crispEdges"
          textRendering="geometricPrecision"
          fontFamily={MAP_FONT_FAMILY}
          ref={setSvgRef}
          onMouseDown={(e) => {
            e.preventDefault();
            gestureStartOffset.current = offset;
            setDragging(true);
          }}
          onMouseMove={(e) => {
            if (
              isDragging &&
              (e.ctrlKey || e.metaKey || e.buttons === 4 || e.shiftKey || (viewInteractions && e.buttons === 1))
            ) {
              drag(e);
            }
          }}
          onMouseUp={() => {
            setDragging(false);
            const start = gestureStartOffset.current;
            gestureStartOffset.current = null;
            if (!isEditMode) {
              // A viewer's pan stays in the offset state only: view mode never
              // writes the dashboard (#306, and Shift/Ctrl/Cmd/middle drag).
              return;
            }
            if (!start || (start.x === offset.x && start.y === offset.y)) {
              // No pan happened in this gesture: nothing to persist.
              return;
            }
            // Persist through a clone: mutating wm in place hands the same
            // reference back to Grafana and can skip downstream re-renders (#225).
            onOptionsChange({
              weathermap: {
                ...wm,
                settings: { ...wm.settings, panel: { ...wm.settings.panel, offset } },
              },
            });
          }}
          onDoubleClick={() => {
            setSelectedNodeIds([]);
            if (viewInteractions) {
              // Double-click resets the viewer-local zoom/pan to the saved view.
              resetViewerView();
            }
          }}
        >
          <defs>
            {wm.settings.panel.grid.enabled && (
              <pattern
                id={svgId('smallGrid')}
                width={wm.settings.panel.grid.size}
                height={wm.settings.panel.grid.size}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M ${wm.settings.panel.grid.size} 0 L 0 0 0 ${wm.settings.panel.grid.size}`}
                  fill="none"
                  stroke="gray"
                  strokeWidth="2"
                  opacity={1}
                />
              </pattern>
            )}
            {wm.settings.link.gradientColor &&
              resolvedLinks.map((d) => {
                /*
                  Both gradients span the full link (A node -> Z node) with the
                  same A->Z stops so every element that samples them — the A and
                  Z line halves and both arrow heads — sits on one continuous
                  gradient. This removes the color break at the arrow tips (#283).

                  The stops are placed by ARC LENGTH along the drawn path
                  (#336), so a bent link's colors track the line the user sees
                  instead of the straight A->Z axis. Computed once and rendered
                  into both gradients; a straight link yields the same two stops
                  as before.
                */
                const stops = pathGradientStops(
                  d.pathPoints ?? [d.lineStartA, d.lineStartZ],
                  getSideColor(d.sides.A),
                  getSideColor(d.sides.Z)
                );
                const renderStops = (prefix: string) =>
                  stops.map((s, si) => (
                    <stop key={`${prefix}-${si}`} offset={`${s.offset * 100}%`} stopColor={s.color} />
                  ));
                return (
                  <React.Fragment key={d.id}>
                    <linearGradient
                      id={svgId(`grad-a-${d.id}`)}
                      x1={d.lineStartA.x}
                      y1={d.lineStartA.y}
                      x2={d.lineStartZ.x}
                      y2={d.lineStartZ.y}
                      gradientUnits="userSpaceOnUse"
                    >
                      {renderStops('a')}
                    </linearGradient>
                    <linearGradient
                      id={svgId(`grad-z-${d.id}`)}
                      x1={d.lineStartA.x}
                      y1={d.lineStartA.y}
                      x2={d.lineStartZ.x}
                      y2={d.lineStartZ.y}
                      gradientUnits="userSpaceOnUse"
                    >
                      {renderStops('z')}
                    </linearGradient>
                  </React.Fragment>
                );
              })}
          </defs>
          <g
            transform={mapTransform}
            overflow="visible"
            // In view mode the drawing is read through the focus layer below;
            // its loose text (every value and port label) would only be noise.
            aria-hidden={isEditMode ? undefined : true}
          >
            {wm.settings.panel.backgroundImage &&
            wm.settings.panel.backgroundImage.attachToCanvas &&
            bgSafeSrc &&
            bgBroken !== bgProbeKey ? (
              <image
                href={bgSafeSrc}
                // React listens for an SVG image's error event as it does an
                // img's; the rule knows only the HTML tags.
                // eslint-disable-next-line react/no-unknown-property
                onError={() => setBgBroken(bgProbeKey)}
                x={0}
                y={0}
                width={wm.settings.panel.panelSize.width}
                height={wm.settings.panel.panelSize.height}
                preserveAspectRatio={
                  wm.settings.panel.backgroundImage.fit === 'cover'
                    ? 'xMidYMid slice'
                    : wm.settings.panel.backgroundImage.fit === 'auto'
                      ? 'none'
                      : 'xMidYMid meet'
                }
              />
            ) : (
              ''
            )}
            {/* Grid guides are an ALIGNMENT AID, so they are drawn only while
                editing. They visualize the grid that node dragging snaps to —
                and a viewer cannot drag anything, so on a saved dashboard they
                were just graph paper over the map. The option is already
                coupled to snapping (turning snapping off clears it), which is
                the same reasoning. Snapping itself is unchanged. */}
            {isEditMode && wm.settings.panel.grid.guidesEnabled ? (
              <>
                <rect
                  {...{ [EDIT_ONLY]: 'grid' }}
                  x={
                    wm.nodes.length > 0
                      ? finitePosition(wm.nodes[0].position)[0] -
                        wm.settings.panel.panelSize.width * Math.pow(1.2, renderedZoomScale) * 2
                      : 0
                  }
                  y={
                    wm.nodes.length > 0
                      ? finitePosition(wm.nodes[0].position)[1] -
                        wm.settings.panel.panelSize.height * Math.pow(1.2, renderedZoomScale) * 2
                      : 0
                  }
                  width={wm.settings.panel.panelSize.width * Math.pow(1.2, renderedZoomScale) * 4}
                  height={wm.settings.panel.panelSize.height * Math.pow(1.2, renderedZoomScale) * 4}
                  fill={`url(#${svgId('smallGrid')})`}
                />
              </>
            ) : (
              ''
            )}
            <MapZones zones={drawnZones} />
          </g>
          <g transform={mapTransform} aria-hidden={isEditMode ? undefined : true}>
            {!isEditMode && focusRing
              ? (() => {
                  // Keyboard focus ring of the focused link (and the rest of
                  // its VIA chain), under the lines so it outlines them. A
                  // half that is a stop of its own rings only that half: Z's
                  // is drawn on the chain's last segment alone.
                  const chain = resolveLinkChain(wm.links, focusRing.linkId);
                  const drawn = resolvedLinks.filter(
                    (d) => chain.has(d.id) && (focusRing.side !== 'Z' || d.id === focusRing.linkId)
                  );
                  if (drawn.length === 0) {
                    return null;
                  }
                  const width = Math.max(
                    ...drawn.flatMap((d) => [
                      getLinkStroke(d.sides.A.currentValue, d.sides.A.bandwidth, d.stroke),
                      getLinkStroke(d.sides.Z.currentValue, d.sides.Z.bandwidth, d.stroke),
                    ])
                  );
                  return (
                    <LinkFocusRing
                      paths={drawn.map((d) =>
                        focusRing.side === 'A'
                          ? (d.pathPointsA ?? [d.lineStartA, d.lineEndA])
                          : focusRing.side === 'Z'
                            ? (d.pathPointsZ ?? [d.lineStartZ, d.lineEndZ])
                            : (d.pathPoints ?? [d.lineStartA, d.lineStartZ])
                      )}
                      width={width}
                    />
                  );
                })()
              : null}
            <g>
              {resolvedLinks.map((d, i) => {
                if (d.nodes[0].id === d.nodes[1].id) {
                  return;
                }
                // The A half's line and arrowhead as drawn: a one-way
                // arrowhead clear of its grown Z node (#722).
                const drawnA = withDrawnArrow(d);
                // Incoming link at a VIA junction: only needed for the
                // junction circle radius; the side data is already resolved.
                let prevLinks: DrawnLink[] = [];
                if (tempNodes[d.source.index].isConnection) {
                  prevLinks = links.filter((l) => l.target.id === d.source.id);
                }
                return (
                  <g
                    key={i}
                    className="line"
                    data-testid="link"
                    opacity={linkOpacity(d)}
                    strokeOpacity={1}
                    width={Math.abs(d.target.x - d.source.x)}
                    height={Math.abs(d.target.y - d.source.y)}
                    style={isEditMode ? { cursor: 'copy' } : undefined}
                    onDoubleClick={(e) => handleAddVia(d.id, e)}
                    onContextMenu={(e) => handleAddWaypointAt(d, e)}
                  >
                    {d.backupActive ? activeBackupHalo(d) : null}
                    {d.statusDegraded && !d.isDown && !d.statusUnknown ? degradedOutline(d) : null}
                    <polyline
                      strokeWidth={getLinkStroke(d.sides.A.currentValue, d.sides.A.bandwidth, d.stroke)}
                      stroke={
                        d.isDown
                          ? d.statusDownColor || '#d32f2f'
                          : halfUnknown(d, 'A')
                            ? unknownStroke
                            : wm.settings.link.gradientColor
                              ? `url(#${svgId(`grad-a-${d.id}`)})`
                              : getSideColor(d.sides.A)
                      }
                      strokeDasharray={
                        d.isDown ? DOWN_DASH : halfUnknown(d, 'A') ? UNKNOWN_DASH : lineStyleOf(d).strokeDasharray
                      }
                      strokeLinecap={d.isDown || halfUnknown(d, 'A') ? undefined : lineStyleOf(d).strokeLinecap}
                      fill="none"
                      strokeLinejoin="round"
                      points={pathToPoints(drawnA.pathPointsA ?? [drawnA.lineStartA, drawnA.lineEndA])}
                      onMouseMove={(e) => {
                        handleLinkHover(d, 'A', e);
                      }}
                      onMouseOut={handleLinkHoverLoss}
                      onClick={() => {
                        if (!isEditMode && hasUsableLink(d.sides.A.dashboardLink)) {
                          openDashboardLink(d.sides.A.dashboardLink);
                        }
                      }}
                      // Status overrides flow animation (#613): a down half
                      // blinks or keeps its 8 4 dash, never the moving flow
                      // dash of traffic. So does the Z half below.
                      style={{
                        ...(hasUsableLink(d.sides.A.dashboardLink) ? { cursor: 'pointer' } : {}),
                        ...(!reducedMotion && d.isDown && d.statusBlink
                          ? { animation: `${linkBlinkAnimation} 1s ease-in-out infinite` }
                          : !reducedMotion &&
                              !d.isDown &&
                              wm.settings.link.flowAnimation?.enabled &&
                              !halfUnknown(d, 'A')
                            ? {
                                strokeDasharray: '10 5',
                                animation: `${linkFlowForwardAnimation} ${wm.settings.link.flowAnimation.speed}s linear infinite`,
                              }
                            : {}),
                      }}
                    ></polyline>
                    {tempNodes[d.source.index].isConnection ? (
                      <circle
                        cx={d.lineStartA.x}
                        cy={d.lineStartA.y}
                        r={prevLinks.length > 0 ? Math.max(d.stroke, prevLinks[0].stroke) / 2 : d.stroke / 2}
                        fill={halfUnknown(d, 'A') ? unknownStroke : getSideColor(d.sides.A)}
                        style={{ paintOrder: 'stroke' }}
                      ></circle>
                    ) : (
                      ''
                    )}
                    {tempNodes[d.target.index].isConnection ? (
                      ''
                    ) : (
                      <React.Fragment>
                        <polygon
                          points={`
                                        ${drawnA.arrowCenterA.x}
                                        ${drawnA.arrowCenterA.y}
                                        ${drawnA.arrowPolygonA.p1.x}
                                        ${drawnA.arrowPolygonA.p1.y}
                                        ${drawnA.arrowPolygonA.p2.x}
                                        ${drawnA.arrowPolygonA.p2.y}
                                    `}
                          fill={
                            d.isDown
                              ? d.statusDownColor || '#d32f2f'
                              : halfUnknown(d, 'A')
                                ? unknownStroke
                                : wm.settings.link.gradientColor
                                  ? `url(#${svgId(`grad-a-${d.id}`)})`
                                  : getSideColor(d.sides.A)
                          }
                          onMouseMove={(e) => {
                            handleLinkHover(d, 'A', e);
                          }}
                          onMouseOut={handleLinkHoverLoss}
                          onClick={() => {
                            if (!isEditMode && hasUsableLink(d.sides.A.dashboardLink)) {
                              openDashboardLink(d.sides.A.dashboardLink);
                            }
                          }}
                          style={hasUsableLink(d.sides.A.dashboardLink) ? { cursor: 'pointer' } : {}}
                        ></polygon>
                        {!d.singleDirection && (
                          <React.Fragment>
                            <polyline
                              strokeWidth={getLinkStroke(d.sides.Z.currentValue, d.sides.Z.bandwidth, d.stroke)}
                              stroke={
                                d.isDown
                                  ? d.statusDownColor || '#d32f2f'
                                  : halfUnknown(d, 'Z')
                                    ? unknownStroke
                                    : wm.settings.link.gradientColor
                                      ? `url(#${svgId(`grad-z-${d.id}`)})`
                                      : getSideColor(d.sides.Z)
                              }
                              strokeDasharray={
                                d.isDown
                                  ? DOWN_DASH
                                  : halfUnknown(d, 'Z')
                                    ? UNKNOWN_DASH
                                    : lineStyleOf(d).strokeDasharray
                              }
                              strokeLinecap={d.isDown || halfUnknown(d, 'Z') ? undefined : lineStyleOf(d).strokeLinecap}
                              fill="none"
                              strokeLinejoin="round"
                              points={pathToPoints(d.pathPointsZ ?? [d.lineStartZ, d.lineEndZ])}
                              onMouseMove={(e) => {
                                handleLinkHover(d, 'Z', e);
                              }}
                              onMouseOut={handleLinkHoverLoss}
                              onClick={() => {
                                if (!isEditMode && hasUsableLink(d.sides.Z.dashboardLink)) {
                                  openDashboardLink(d.sides.Z.dashboardLink);
                                }
                              }}
                              style={{
                                ...(hasUsableLink(d.sides.Z.dashboardLink) ? { cursor: 'pointer' } : {}),
                                ...(!reducedMotion && d.isDown && d.statusBlink
                                  ? { animation: `${linkBlinkAnimation} 1s ease-in-out infinite` }
                                  : !reducedMotion &&
                                      !d.isDown &&
                                      wm.settings.link.flowAnimation?.enabled &&
                                      !halfUnknown(d, 'Z')
                                    ? {
                                        strokeDasharray: '10 5',
                                        animation: `${linkFlowForwardAnimation} ${wm.settings.link.flowAnimation.speed}s linear infinite`,
                                      }
                                    : {}),
                              }}
                            ></polyline>
                            <polygon
                              points={`
                                        ${d.arrowCenterZ.x}
                                        ${d.arrowCenterZ.y}
                                        ${d.arrowPolygonZ.p1.x}
                                        ${d.arrowPolygonZ.p1.y}
                                        ${d.arrowPolygonZ.p2.x}
                                        ${d.arrowPolygonZ.p2.y}
                                    `}
                              fill={
                                d.isDown
                                  ? d.statusDownColor || '#d32f2f'
                                  : halfUnknown(d, 'Z')
                                    ? unknownStroke
                                    : wm.settings.link.gradientColor
                                      ? `url(#${svgId(`grad-z-${d.id}`)})`
                                      : getSideColor(d.sides.Z)
                              }
                              onMouseMove={(e) => {
                                handleLinkHover(d, 'Z', e);
                              }}
                              onMouseOut={handleLinkHoverLoss}
                              onClick={() => {
                                if (!isEditMode && hasUsableLink(d.sides.Z.dashboardLink)) {
                                  openDashboardLink(d.sides.Z.dashboardLink);
                                }
                              }}
                              style={hasUsableLink(d.sides.Z.dashboardLink) ? { cursor: 'pointer' } : {}}
                            ></polygon>
                          </React.Fragment>
                        )}
                      </React.Fragment>
                    )}
                  </g>
                );
              })}
            </g>
            <g>
              {/*
                Traffic-flow particles (#264/#273). Opt-in at every level:
                panel master switch (or per-link 'enabled' override), gated by
                prefers-reduced-motion, edit-mode pause, timeline-scrub pause
                (animation reflects live motion; scrubbing is a replay), link
                down state, and the max-animated-links cap. Dots are SMIL
                animateMotion elements — the compositor animates them with no
                React re-renders and no requestAnimationFrame.

                Paint order (#617): this layer, dots and ✕ badges, is drawn
                over the link lines but before the value and port labels
                below, so the labels' digits stay on top of the moving dots.
                Only the order is set here; positions come from the links.
              */}
              {(() => {
                // Same gate the legend's moving-dots row uses (reduced
                // motion, edit mode, timeline scrub) — keep the two in
                // lockstep so the legend never advertises motion that isn't
                // painted.
                if (!animationActive) {
                  return null;
                }
                return animatedLinks.map((d) => {
                  // Down link (#273): traffic cannot flow, so instead of dots
                  // the link gets static ✕ markers in its down color — never
                  // animated, on both halves plus the middle.
                  if (d.isDown) {
                    return downBadges(d, `${d.id}-anim-down`);
                  }
                  // Unknown (#568): nothing is known to flow, and nothing moves.
                  if (d.statusUnknown) {
                    return null;
                  }
                  // Dots travel the full drawn path (#332): the straight chord
                  // for ordinary links, the polyline for waypointed ones.
                  const fullPath = d.pathPoints ?? [d.lineStartA, d.lineStartZ];
                  const dirs: Array<{ key: 'A' | 'Z'; path: Position[]; value: number; bandwidth: number }> = [
                    {
                      key: 'A',
                      path: fullPath,
                      value: d.sides.A.currentValue,
                      bandwidth: d.sides.A.bandwidth,
                    },
                  ];
                  if (!d.singleDirection) {
                    dirs.push({
                      key: 'Z',
                      path: [...fullPath].reverse(),
                      value: d.sides.Z.currentValue,
                      bandwidth: d.sides.Z.bandwidth,
                    });
                  }
                  return dirs.map((dir) => {
                    // Zero, missing, NaN, or negative traffic — and a missing
                    // or zero bandwidth — all resolve to "no dots".
                    const utilization =
                      dir.bandwidth > 0 ? clampUtilization(Math.max(0, dir.value) / dir.bandwidth) : 0;
                    const dotCount = utilizationToDotCount(utilization);
                    const speed = utilizationToSpeed(utilization);
                    if (dotCount === 0 || speed === 0) {
                      return null;
                    }
                    const length = pathTotalLength(dir.path);
                    if (!Number.isFinite(length) || length === 0) {
                      return null;
                    }
                    const dur = length / speed;
                    const color = getScaleColor(dir.value, dir.bandwidth, d.sides[dir.key].scale ?? scales.fallback);
                    return (
                      <g key={`${d.id}-anim-${dir.key}`} pointerEvents="none">
                        {Array.from({ length: dotCount }, (_, dotIndex) => (
                          <circle
                            key={dotIndex}
                            data-testid="link-anim-dot"
                            r={Math.max(1.5, d.stroke / 4)}
                            fill={color}
                            // An idle backup's dots are as muted as its line (#557).
                            opacity={d.backupActive === false ? 0.9 * IDLE_BACKUP_OPACITY : 0.9}
                          >
                            <animateMotion
                              path={pathToSvg(dir.path)}
                              dur={`${dur}s`}
                              begin={`${-((dotIndex * dur) / dotCount)}s`}
                              repeatCount="indefinite"
                            />
                          </circle>
                        ))}
                      </g>
                    );
                  });
                });
              })()}
              {/*
                Static down state for every down link the particle layer does
                not animate (animation off, paused, or over the cap): the same
                ✕ badges, drawn after the animated ones so those keep their
                spots. Edit mode hides them, as it leaves out animated links'
                badges while animation pauses there, so labels and nodes stay
                easy to grab. They are still drawn there, hidden, because
                Export SVG copies the editor's drawing and shows them, as a
                viewer sees them. Placed after every badge the editor shows,
                they never move one.
              */}
              {staticDownLinks.map((d) => downBadges(d, `${d.id}-static-down`, isEditMode))}
              {degradedLinks.map((d) => degradedBadges(d, `${d.id}-degraded`, isEditMode))}
            </g>
            {/* Link type markers (#268), over the lines and under the value
                and port labels. Nothing is drawn on a map without them. */}
            {typeMarkerSpots().size > 0 && (
              <g pointerEvents="none">
                {resolvedLinks.map((d) => {
                  const at = typeMarkerSpots().get(d.id);
                  const marker = d.presentation?.marker;
                  if (!at || !marker) {
                    return null;
                  }
                  const r = typeMarkerRadius();
                  return (
                    <g
                      key={d.id}
                      data-testid="link-type-marker"
                      data-link-type={d.presentation?.type}
                      opacity={linkOpacity(d)}
                    >
                      <circle
                        cx={at.x}
                        cy={at.y}
                        r={r}
                        fill={getSolidFromAlphaColor(
                          wm.settings.link.label.background,
                          wm.settings.panel.backgroundColor
                        )}
                        stroke={getSolidFromAlphaColor(
                          wm.settings.link.label.border,
                          wm.settings.panel.backgroundColor
                        )}
                        strokeWidth={1.5}
                      />
                      <text
                        x={at.x}
                        y={at.y}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={`${r * (marker.length > 1 ? 0.95 : 1.2)}px`}
                        fontWeight="bold"
                        fill={wm.settings.link.label.font}
                      >
                        {marker}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}
            <g>
              {resolvedLinks.map((d, i) => {
                if (!showsValueLabel(d, 'A')) {
                  return;
                }
                const { fs: labelFs, at: transform } = drawnValueLabel(d, i, 'A');
                return (
                  <g
                    data-testid="link-value-label"
                    fontStyle={'italic'}
                    opacity={valueLabelOpacity(d)}
                    transform={`translate(${transform.x},${transform.y})`}
                    onMouseMove={(e) => {
                      handleLinkHover(d, 'A', e);
                    }}
                    onMouseOut={handleLinkHoverLoss}
                    // The label sits on the line and takes its clicks, so it
                    // opens the side's drill-down as the line does (#567).
                    onClick={() => {
                      if (!isEditMode && hasUsableLink(d.sides.A.dashboardLink)) {
                        openDashboardLink(d.sides.A.dashboardLink);
                      }
                    }}
                    style={!isEditMode && hasUsableLink(d.sides.A.dashboardLink) ? { cursor: 'pointer' } : undefined}
                    onDoubleClick={(e) => handleAddVia(d.id, e)}
                    onContextMenu={(e) => handleAddWaypointAt(d, e)}
                    key={i}
                  >
                    <rect
                      x={-measureText(`${d.sides.A.currentText}`, labelFs).width / 2 - (labelFs * 1.5) / 2}
                      y={-labelFs}
                      width={measureText(`${d.sides.A.currentText}`, labelFs).width + labelFs * 1.5}
                      height={labelFs * 2}
                      fill={getSolidFromAlphaColor(
                        wm.settings.link.label.background,
                        wm.settings.panel.backgroundColor
                      )}
                      stroke={getSolidFromAlphaColor(wm.settings.link.label.border, wm.settings.panel.backgroundColor)}
                      strokeWidth={2}
                      rx={(labelFs + 8) / 2}
                    ></rect>
                    <text
                      x={0}
                      y={measureText(`${d.sides.A.currentText}`, labelFs).actualBoundingBoxAscent / 2}
                      textAnchor={'middle'}
                      fontSize={`${labelFs}px`}
                      fill={wm.settings.link.label.font}
                    >
                      {valueLabelContent(d.sides.A, secondOpacity)}
                    </text>
                  </g>
                );
              })}
            </g>
            <g>
              {resolvedLinks.map((d, i) => {
                if (!showsValueLabel(d, 'Z')) {
                  return;
                }
                const { fs: labelFs, at: transform } = drawnValueLabel(d, i, 'Z');
                return (
                  <g
                    data-testid="link-value-label"
                    fontStyle={'italic'}
                    opacity={valueLabelOpacity(d)}
                    transform={`translate(${transform.x},${transform.y})`}
                    onMouseMove={(e) => {
                      handleLinkHover(d, 'Z', e);
                    }}
                    onMouseOut={handleLinkHoverLoss}
                    // The label sits on the line and takes its clicks, so it
                    // opens the side's drill-down as the line does (#567).
                    onClick={() => {
                      if (!isEditMode && hasUsableLink(d.sides.Z.dashboardLink)) {
                        openDashboardLink(d.sides.Z.dashboardLink);
                      }
                    }}
                    style={!isEditMode && hasUsableLink(d.sides.Z.dashboardLink) ? { cursor: 'pointer' } : undefined}
                    onDoubleClick={(e) => handleAddVia(d.id, e)}
                    onContextMenu={(e) => handleAddWaypointAt(d, e)}
                    key={i}
                  >
                    <rect
                      x={-measureText(`${d.sides.Z.currentText}`, labelFs).width / 2 - (labelFs * 1.5) / 2}
                      y={-labelFs}
                      width={measureText(`${d.sides.Z.currentText}`, labelFs).width + labelFs * 1.5}
                      height={labelFs * 2}
                      fill={getSolidFromAlphaColor(
                        wm.settings.link.label.background,
                        wm.settings.panel.backgroundColor
                      )}
                      stroke={getSolidFromAlphaColor(wm.settings.link.label.border, wm.settings.panel.backgroundColor)}
                      strokeWidth={2}
                      rx={(labelFs + 8) / 2}
                    ></rect>
                    <text
                      x={0}
                      y={measureText(`${d.sides.Z.currentText}`, labelFs).actualBoundingBoxAscent / 2}
                      textAnchor={'middle'}
                      fontSize={`${labelFs}px`}
                      fill={wm.settings.link.label.font}
                    >
                      {valueLabelContent(d.sides.Z, secondOpacity)}
                    </text>
                  </g>
                );
              })}
            </g>
            <g>
              {resolvedLinks.map((d, i) => {
                if (d.nodes[0].id === d.nodes[1].id) {
                  return;
                }
                // Hidden port labels skip the layout pass, and its text measuring, entirely.
                const spots = showPortLabels ? portLabelLayout()[i] : null;
                // As drawn: grown toward Minimum Label Size (#545), or as laid out.
                const grownA = spots?.A && labelGrowth()?.ports.get(`${i}:A`);
                const grownZ = spots?.Z && labelGrowth()?.ports.get(`${i}:Z`);
                const a =
                  spots?.A && (grownA ? { ...spots.A, ...grownA } : { ...spots.A, fs: wm.settings.fontSizing.link });
                const z =
                  spots?.Z && (grownZ ? { ...spots.Z, ...grownZ } : { ...spots.Z, fs: wm.settings.fontSizing.link });
                if (!a && !z) {
                  return;
                }
                return (
                  <React.Fragment key={i}>
                    {/* A port label only renders at a real node. On a VIA link,
                        withSideData copies the origin A-side (incl. portLabel)
                        onto every downstream segment for value/color propagation,
                        so without this guard the port label would re-render at
                        each VIA bend. */}
                    {a && (
                      <g transform={`translate(${a.pos.x},${a.pos.y}) rotate(${a.angle})`}>
                        <text
                          x={0}
                          y={a.textY}
                          textAnchor="middle"
                          dominantBaseline="auto"
                          fontSize={`${a.fs}px`}
                          fill={wm.settings.link.label.font}
                          className={styles.noSelect}
                        >
                          {d.sides.A.portLabel}
                        </text>
                      </g>
                    )}
                    {z && (
                      <g transform={`translate(${z.pos.x},${z.pos.y}) rotate(${z.angle})`}>
                        <text
                          x={0}
                          y={z.textY}
                          textAnchor="middle"
                          dominantBaseline="auto"
                          fontSize={`${z.fs}px`}
                          fill={wm.settings.link.label.font}
                          className={styles.noSelect}
                        >
                          {d.sides.Z.portLabel}
                        </text>
                      </g>
                    )}
                  </React.Fragment>
                );
              })}
            </g>
            <MapZoneLabels zones={drawnZones} interactive={!isEditMode} onOpen={openZoneLink} />
            <g>
              {/*
                Paint nodes in z-index order (#280): higher zIndex renders later,
                so it sits on top. Equal zIndex keeps creation order (by node
                index), so the default (all 0) matches the previous behavior. A
                sorted copy is used — `nodes` itself stays in index order because
                the callbacks below address nodes by their stable `d.index`.
              */}
              {[...nodes]
                .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0) || a.index - b.index)
                .map((d) => (
                  <MapNode
                    key={d.id}
                    {...{
                      node: drawnNodeOf(d),
                      draggedNode: draggedNode,
                      selectedNodeIds: selectedNodeIds,
                      wm: wm,
                      scrubTimeMs: useTimeline ? effectiveScrub : null,
                      statusOptions,
                      onDrag: (e, position) => {
                        // Return early if we actually want to just pan the whole weathermap.
                        if (e.ctrlKey || e.metaKey) {
                          return;
                        }

                        // Otherwise set our currently dragged node and manage scaling and grid settings.
                        setDraggedNode(d);
                        // Each moved node goes on from where the drag has
                        // put it so far, or from its saved position.
                        const moved = movedNodesRef.current;
                        const at = new Map(moved && moved.on === optionsEpoch ? moved.at : []);
                        const scaledPos = getScaledMousePos({ x: position.deltaX, y: position.deltaY });
                        savedNodes.forEach((val, index) => {
                          if (val.id === d.id || selectedNodeIds.includes(val.id)) {
                            const from = at.get(index) ?? val;
                            // Saved position is read back here, so an unreadable
                            // one would otherwise write NaN into the options the
                            // moment a broken node is dragged (#339).
                            const [savedX, savedY] = finitePosition(wm.nodes[index].position);
                            at.set(index, {
                              x: Math.round(
                                wm.settings.panel.grid.enabled
                                  ? savedX + (from.x + scaledPos.x - savedX)
                                  : from.x + scaledPos.x
                              ),
                              y: Math.round(
                                wm.settings.panel.grid.enabled
                                  ? savedY + (from.y + scaledPos.y - savedY)
                                  : from.y + scaledPos.y
                              ),
                            });
                          }
                        });
                        movedNodesRef.current = { on: optionsEpoch, at };
                        setMovedNodes(movedNodesRef.current);
                        // The links follow on the next render, which rebuilds
                        // them whenever the nodes change.
                      },
                      onStop: (e, position) => {
                        // setDraggedNode(null as unknown as DrawnNode);
                        setDraggedNode(null as unknown as DrawnNode);
                        // Build the persisted positions immutably: writing into
                        // wm.nodes[..] hands Grafana the same references (#225).
                        // The dragged node and the selection, by id (#576).
                        const movedIds = new Set<string>([d.id, ...selectedNodeIds]);
                        const snappedPosition = (drawn: Position): [number, number] => [
                          wm.settings.panel.grid.enabled
                            ? nearestMultiple(drawn.x, wm.settings.panel.grid.size)
                            : drawn.x,
                          wm.settings.panel.grid.enabled
                            ? nearestMultiple(drawn.y, wm.settings.panel.grid.size)
                            : drawn.y,
                        ];
                        // Where the drag has put them: from the handlers' own
                        // record, which has the last move even when the drop
                        // comes before the render that draws it.
                        const moved = movedNodesRef.current;
                        const at = moved && moved.on === optionsEpoch ? moved.at : null;
                        const current: Weathermap = {
                          ...wm,
                          nodes: wm.nodes.map((n) => {
                            const drawn = movedIds.has(n.id) ? nodes.find((dn) => dn.id === n.id) : undefined;
                            return drawn ? { ...n, position: snappedPosition(at?.get(drawn.index) ?? drawn) } : n;
                          }),
                        };

                        onOptionsChange({
                          ...options,
                          weathermap: current,
                        });
                      },
                      onClick: (e) => {
                        const clicked = tempNodes[d.index];
                        if ((e.ctrlKey || e.metaKey) && isEditMode) {
                          setSelectedNodeIds((v) =>
                            // Return a NEW array: mutating and returning the same
                            // reference makes React skip selection re-renders (#225).
                            v.includes(clicked.id) ? v.filter((id) => id !== clicked.id) : [...v, clicked.id]
                          );
                        } else if (!isEditMode && hasUsableLink(clicked.dashboardLink)) {
                          openDashboardLink(clicked.dashboardLink, clicked.openInSameTab);
                        }
                        // No options write here: a click changes nothing that is
                        // saved. Drops are persisted by onStop, and selection
                        // re-renders through its own state.
                      },
                      onMouseMove: (e) => handleNodeHover(d, e),
                      onMouseLeave: (e) => handleNodeHoverLoss(e),
                      onContextMenu: (e) => handleRemoveVia(d, e),
                      disabled: !isEditMode,
                      data: data,
                    }}
                  />
                ))}
            </g>
            <g>
              {/*
                Waypoint drag handles (#336 phase 3, edit mode only), built on
                Pointer Events with setPointerCapture: the handle keeps
                receiving moves even when the cursor leaves the handle, the
                SVG, or the panel entirely, and pointerup/pointercancel are
                delivered wherever the button is released. Same interaction
                contract as node drags otherwise: zoom/aspect-corrected
                deltas (kept as a FLOAT accumulator so zoomed-in sub-pixel
                moves never stall), continuous preview by regenerating the
                drawn links each move, ONE options commit on release
                (undo-friendly). Right-click a handle removes its waypoint;
                Delete/Backspace does the same from the keyboard, and arrow
                keys nudge by 1px (Shift = 10px, grid size when snapping).
                Handles edit RAW waypoints — cornerRadius is render-only.
              */}
              {isEditMode &&
                resolvedLinks.map((d) => {
                  const isDraggingThis = wpDrag && wpDrag.linkId === d.id;
                  const wps = isDraggingThis ? wpDrag!.wps : sanitizeWaypoints(d.waypoints);
                  const linkLabel = linkDisplayName(d) ?? `${d.source?.label || 'A'} – ${d.target?.label || 'Z'}`;
                  // Waypoints are STORED unshifted; the line is DRAWN shifted by
                  // linkOffset (#336). Handles must sit on the drawn line, so the
                  // circles render at wp + pathOffset while every value written
                  // back — drag accumulator, keyboard nudge, commit — stays in
                  // stored space. Mixing the two would creep the link by the
                  // offset on every gesture.
                  const off = d.pathOffset ?? { x: 0, y: 0 };
                  return wps.map((wp, wi) => {
                    const handlePos = translatePoint(wp, off);
                    const snap = (v: number) =>
                      wm.settings.panel.grid.enabled ? nearestMultiple(v, wm.settings.panel.grid.size) : Math.round(v);
                    const commitWaypoints = (next: Position[] | null) => {
                      const updated = structuredClone(wm);
                      const li = updated.links.findIndex((l) => l.id === d.id);
                      if (li < 0) {
                        return;
                      }
                      if (next && next.length > 0) {
                        updated.links[li].waypoints = next;
                      } else {
                        delete updated.links[li].waypoints;
                      }
                      onOptionsChange({ ...options, weathermap: updated });
                    };
                    const removeThis = () => {
                      const remaining = sanitizeWaypoints(d.waypoints);
                      remaining.splice(wi, 1);
                      commitWaypoints(remaining);
                    };
                    const isActivePointer = (e: React.PointerEvent) =>
                      wpPointerRef.current !== null &&
                      wpPointerRef.current.pointerId === e.pointerId &&
                      wpPointerRef.current.linkId === d.id &&
                      wpPointerRef.current.wi === wi;
                    return (
                      <g
                        key={`${d.id}-wp-${wi}`}
                        {...{ [EDIT_ONLY]: 'waypoint-handle' }}
                        onPointerDown={(e) => {
                          // Modifier-drags stay pan gestures; only the primary
                          // button starts a waypoint drag. (button ?? 0: jsdom
                          // pointer events omit the field.)
                          if ((e.button ?? 0) !== 0 || e.ctrlKey || e.metaKey) {
                            return;
                          }
                          e.preventDefault();
                          e.stopPropagation();
                          wpPointerRef.current = {
                            linkId: d.id,
                            wi,
                            pointerId: e.pointerId,
                            lastX: e.clientX,
                            lastY: e.clientY,
                            accX: wp.x,
                            accY: wp.y,
                          };
                          try {
                            (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
                          } catch {
                            // jsdom has no pointer capture; document-level
                            // delivery still works for tests.
                          }
                        }}
                        onPointerMove={(e) => {
                          if (!isActivePointer(e)) {
                            return;
                          }
                          const p = wpPointerRef.current!;
                          const scaled = getScaledMousePos({ x: e.clientX - p.lastX, y: e.clientY - p.lastY });
                          p.lastX = e.clientX;
                          p.lastY = e.clientY;
                          p.accX += scaled.x;
                          p.accY += scaled.y;
                          const base =
                            wpDragRef.current && wpDragRef.current.linkId === d.id
                              ? wpDragRef.current.wps
                              : sanitizeWaypoints(d.waypoints);
                          const next = base.map((q, idx) => (idx === wi ? { x: snap(p.accX), y: snap(p.accY) } : q));
                          wpDragRef.current = { linkId: d.id, wps: next };
                          setWpDrag(wpDragRef.current);
                          // The next render draws the link through them.
                          setWpPreview({ on: optionsEpoch, linkId: d.id, wps: next });
                        }}
                        onPointerUp={(e) => {
                          if (!isActivePointer(e)) {
                            return;
                          }
                          try {
                            (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
                          } catch {}
                          wpPointerRef.current = null;
                          const drag = wpDragRef.current;
                          wpDragRef.current = null;
                          setWpDrag(null);
                          if (drag) {
                            commitWaypoints(drag.wps);
                          }
                        }}
                        onPointerCancel={(e) => {
                          // Canceled drags (e.g. browser gesture takeover)
                          // revert the preview and commit nothing.
                          if (!isActivePointer(e)) {
                            return;
                          }
                          wpPointerRef.current = null;
                          wpDragRef.current = null;
                          setWpDrag(null);
                          setWpPreview(null);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          removeThis();
                        }}
                      >
                        {/* Fat invisible hit target so the 6px handle doesn't
                            demand pixel-perfect grabs. */}
                        <circle
                          cx={handlePos.x}
                          cy={handlePos.y}
                          r={14}
                          fill="transparent"
                          style={{ cursor: isDraggingThis ? 'grabbing' : 'grab' }}
                        />
                        <circle
                          data-testid="waypoint-handle"
                          cx={handlePos.x}
                          cy={handlePos.y}
                          r={6}
                          fill={theme.colors.background.primary}
                          stroke={theme.colors.primary.main}
                          strokeWidth={2}
                          style={{ cursor: isDraggingThis ? 'grabbing' : 'grab' }}
                          tabIndex={0}
                          // Not a button: Enter and Space do nothing here. The handle is
                          // moved with the arrow keys and removed with Delete, so it is
                          // announced as a "waypoint handle" that says how to use it.
                          role="group"
                          aria-roledescription="waypoint handle"
                          aria-label={`Waypoint ${wi + 1} of link ${linkLabel}. Arrow keys move, Delete removes.`}
                          onKeyDown={(e) => {
                            const step = e.shiftKey
                              ? 10
                              : wm.settings.panel.grid.enabled
                                ? wm.settings.panel.grid.size
                                : 1;
                            const moves: { [key: string]: [number, number] } = {
                              ArrowLeft: [-step, 0],
                              ArrowRight: [step, 0],
                              ArrowUp: [0, -step],
                              ArrowDown: [0, step],
                            };
                            if (e.key === 'Delete' || e.key === 'Backspace') {
                              e.preventDefault();
                              e.stopPropagation();
                              removeThis();
                            } else if (moves[e.key]) {
                              e.preventDefault();
                              e.stopPropagation();
                              const [dx, dy] = moves[e.key];
                              const next = sanitizeWaypoints(d.waypoints).map((q, idx) =>
                                idx === wi ? { x: q.x + dx, y: q.y + dy } : q
                              );
                              commitWaypoints(next);
                            }
                          }}
                        />
                      </g>
                    );
                  });
                })}
            </g>
          </g>
          {!isEditMode && <MapZonesA11y transform={mapTransform} zones={drawnZones} onOpen={openZoneLink} />}
          {!isEditMode && (
            <MapA11yLayer
              transform={mapTransform}
              nodes={labelGrowth() ? nodes.map(drawnNodeOf) : nodes}
              links={links}
              wm={wm}
              series={data.series}
              timeAxis={timeAxisMemo(data)}
              scrubTimeMs={useTimeline ? effectiveScrub : null}
              statusOptions={statusOptions}
              describedKey={describedKey}
              describedById={describedById}
              handlers={a11yHandlers}
            />
          )}
        </svg>
        {(!timelineEnabled || !(timeToMs > timeFromMs)) && cornerTimestamp(false)}
        {timelineEnabled &&
          (() => {
            const fromMs = timeFromMs;
            const toMs = timeToMs;
            // Guard against a degenerate/inverted range (would make an invalid slider).
            if (!(toMs > fromMs)) {
              return null;
            }
            const current = effectiveScrub ?? toMs;
            // Drive the slider on a small step index (0 to TIMELINE_STEPS) rather
            // than raw epoch milliseconds, so Grafana's built-in value box shows a
            // short number instead of a 13-digit timestamp that gets cut off (#277).
            // The readable timestamp is shown in the label to the left.
            const span = toMs - fromMs;
            // Live only when the range runs up to now (#619). A range that
            // ended in the past shows its latest values, which aren't live.
            // "Now" is when the data was requested. Without a request time an
            // absolute range is judged at its own end, so it reads as live,
            // as before.
            const endsNow = timeRangeEndsNow(timeRange, data.request?.startTime ?? toMs);
            const position = Math.round(((current - fromMs) / span) * TIMELINE_STEPS);
            const oneLine = width2 >= TIMELINE_ONE_LINE_FROM;
            const timeText = useTimeline
              ? dateTimeFormat(current, { timeZone })
              : endsNow
                ? 'Live (latest)'
                : 'Latest in range';
            return (
              <div
                ref={timelineRef}
                data-testid="weathermap-timeline"
                className={css`
                  position: absolute;
                  bottom: 0;
                  left: 0;
                  right: 0;
                  display: flex;
                  align-items: center;
                  gap: ${theme.spacing(1)};
                  padding: ${theme.spacing(0.75, 1.25)};
                  background-color: ${theme.colors.background.secondary};
                  border-top: 1px solid ${theme.colors.border.weak};
                  ${oneLine ? '' : `flex-wrap: wrap; row-gap: ${theme.spacing(0.5)};`}
                `}
              >
                <span
                  className={css`
                    font-size: ${theme.typography.bodySmall.fontSize};
                    white-space: nowrap;
                    flex-shrink: 0;
                    ${oneLine ? `min-width: ${theme.spacing(16)};` : 'flex-basis: 100%;'}
                  `}
                >
                  {timeText}
                </span>
                <div
                  data-testid="weathermap-timeline-track"
                  className={css`
                    flex: 1 1 auto;
                    /* The handle is centred on the track's ends: room for it,
                       and its focus ring, beside the label and Live. Padding,
                       not margin: Grafana's slider inherits its parent's
                       margin, and would overflow by it. */
                    padding: 0 ${theme.spacing(1.5)};
                    /* Grafana's number box beside the track would show the
                       0 to 500 step index, a number that means nothing to a
                       viewer (and clipped on a narrow panel). The time label
                       already says where the handle is, so the box is hidden;
                       the handle keeps its arrow keys. */
                    .rc-slider + div {
                      display: none;
                    }
                    /* The handle is a 14 px dot, too small a target for a
                       mouse (24 px, WCAG 2.5.8) and far too small for a
                       finger (44 px). An invisible square centred on it takes
                       the pointer for it; a press there grabs the handle, as
                       one on the dot does, and the rest of the track still
                       jumps to where it is pressed. The track's padding keeps
                       the square clear of the label and Live. */
                    .rc-slider-handle::before {
                      content: '';
                      position: absolute;
                      left: 50%;
                      top: 50%;
                      width: 24px;
                      height: 24px;
                      transform: translate(-50%, -50%);
                    }
                    @media (pointer: coarse) {
                      padding: 0 ${theme.spacing(2)};
                      .rc-slider-handle::before {
                        width: 44px;
                        height: 44px;
                      }
                    }
                  `}
                >
                  <TimelineSlider
                    min={0}
                    max={TIMELINE_STEPS}
                    step={1}
                    value={position}
                    ariaLabelForHandle="Timeline"
                    valueText={timeText}
                    onChange={onTimelineChange}
                  />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!useTimeline}
                  onClick={() => setScrubTime(null)}
                  // Grafana's small button leaves 8 px beside its label: 12,
                  // with its 1 px border, at the same 24 px height. For a
                  // finger it is 44 px tall and at least 48 wide; the bar
                  // grows to hold it, and the handle's 44 px target with it.
                  className={css`
                    padding: 0 11px;
                    @media (pointer: coarse) {
                      height: 44px;
                      min-width: 48px;
                      justify-content: center;
                    }
                  `}
                >
                  {endsNow ? 'Live' : 'Latest'}
                </Button>
                {cornerTimestamp(true)}
              </div>
            );
          })()}
      </div>
    );
  } else {
    // A panel with no map saved yet (added by API or provisioning, or saved
    // before the editor opened): say what to do instead of showing nothing,
    // and give someone who can edit the dashboard a way to do it. A viewer
    // keeps the plain message; in the panel editor the editor is already open.
    return (
      <div data-testid="weathermap-empty" className={styles.empty}>
        <span>No map yet. Edit the panel to add nodes and links.</span>
        {!isEditMode && <EditPanelButton panelId={props.id} dashboardUid={interpolate('${__dashboard.uid}')} />}
      </div>
    );
  }
};

const getStyles = (theme: GrafanaTheme2) => {
  return {
    // The map's base text size. Node and link labels set their own sizes;
    // this only covers text that inherits from the wrapper.
    wrapper: css`
      position: relative;
      font-size: ${theme.typography.pxToRem(10)};
      font-family: ${MAP_FONT_FAMILY};
    `,
    nodeText: css`
      -webkit-touch-callout: none;
      -webkit-user-select: none;
      -khtml-user-select: none;
      -moz-user-select: none;
      -ms-user-select: none;
      -o-user-select: none;
      user-select: none;
    `,
    timeText: css`
      position: absolute;
      bottom: 0;
      right: 0;
      /* Laid over the map's bottom-right corner: a label only, so a node or
         link under it still takes hover and clicks (#657). */
      pointer-events: none;
      color: black;
      padding: ${theme.spacing(0.625, 1.25)};
      font-size: ${theme.typography.bodySmall.fontSize};
    `,
    // Inside the timeline bar: sit on top of the bar instead of under it.
    timeTextAboveTimeline: css`
      bottom: 100%;
    `,
    noSelect: css`
      -webkit-user-select: none;
      -moz-user-select: none;
      -ms-user-select: none;
      user-select: none;
    `,
    // Styled like Grafana's own panel message (PanelDataErrorView).
    empty: css`
      display: flex;
      flex-direction: column;
      gap: ${theme.spacing(1)};
      align-items: center;
      justify-content: center;
      height: 100%;
      width: 100%;
      padding: ${theme.spacing(2)};
      text-align: center;
      color: ${theme.colors.text.secondary};
      font-size: ${theme.typography.size.lg};
    `,
  };
};
