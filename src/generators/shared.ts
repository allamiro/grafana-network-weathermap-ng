import { GrafanaTheme2 } from '@grafana/data';
import { Anchor, Node, Weathermap } from 'types';
import { finitePosition, generateBasicNode } from 'utils';

// What the port grid (#267) and rack elevation (#319) generators share. Both
// only make plain nodes (and the rack an optional fixed zone): nothing here is
// saved that a hand-made map couldn't hold, so a generated map is drawn, saved
// and edited like any other.

/** The most nodes one Generate may add, so a typo (48000 ports) can't hang the editor. */
export const MAX_GENERATED_NODES = 1000;

// The switch-LED convention, as the demo port boards use: green up, red down.
export const PORT_STATUS_UP_COLOR = '#73BF69';
export const PORT_STATUS_DOWN_COLOR = '#F2495C';

/** One problem with a generator's settings, for the field it belongs to. */
export interface GeneratorIssue {
  /** The option it is about, e.g. 'count' or 'devices.2.u'. */
  field: string;
  message: string;
}

/** Thrown by a generator given settings it can't use; the form shows each issue next to its field. */
export class GeneratorError extends Error {
  constructor(public readonly issues: GeneratorIssue[]) {
    super(issues.map((i) => i.message).join(' '));
    this.name = 'GeneratorError';
  }
}

/**
 * A label or query template with its tokens filled: `{n}` the port number,
 * `{label}` the port's label, `{device}` the device's name. A token that isn't
 * given stays as written.
 */
export function fillTemplate(template: string, values: { n?: number; label?: string; device?: string }): string {
  let out = template;
  if (values.n !== undefined) {
    out = out.replace(/\{n\}/g, String(values.n));
  }
  if (values.device !== undefined) {
    out = out.replace(/\{device\}/g, values.device);
  }
  if (values.label !== undefined) {
    out = out.replace(/\{label\}/g, values.label);
  }
  return out;
}

/** The colors a new node gets, as Add Node gives them: the first node's, else the theme's. */
export function newNodeColors(nodes: Node[], theme: GrafanaTheme2): Node['colors'] {
  const first = nodes[0];
  return first?.colors
    ? { ...first.colors }
    : {
        font: theme.colors.secondary.contrastText,
        background: theme.colors.secondary.main,
        border: theme.colors.secondary.border,
        statusDown: '#ff0000',
      };
}

/** A plain node, as Add Node makes one, with the given colors. */
export function plainNode(
  label: string,
  position: [number, number],
  colors: Node['colors'],
  theme: GrafanaTheme2
): Node {
  const node = generateBasicNode(label, position, theme);
  node.colors = { ...colors };
  return node;
}

/** Green when up (1 and above), red when down (0), filling the node. */
export function stampStatusColoring(node: Node): void {
  node.statusValueMappings = [
    { value: 0, color: PORT_STATUS_DOWN_COLOR },
    { value: 1, color: PORT_STATUS_UP_COLOR },
  ];
  node.nodeStatusColorTarget = 'background';
}

/** Whether `v` is a whole number from `min` to `max`. */
export const isWhole = (v: number, min: number, max = Infinity) => Number.isInteger(v) && v >= min && v <= max;

/**
 * Where a generated block goes when the form leaves its origin blank: under
 * the map's nodes, lined up with the leftmost one, so it never lands on top of
 * them. On a map with no nodes, near the top left of the view.
 */
export function autoOrigin(wm: Weathermap, gap = 60): [number, number] {
  const nodes = wm.nodes ?? [];
  if (nodes.length === 0) {
    const offset = wm.settings?.panel?.offset ?? { x: 0, y: 0 };
    return [Math.round(-offset.x + 40), Math.round(-offset.y + 40)];
  }
  const positions = nodes.map((n) => finitePosition(n?.position));
  const left = Math.min(...positions.map((p) => p[0]));
  const bottom = Math.max(...positions.map((p) => p[1]));
  return [Math.round(left), Math.round(bottom + gap)];
}

/**
 * The map without the given nodes and zones. A link to a removed node goes
 * with it and gives back the anchor slot it held on the end that stays, as
 * deleting a node in the editor does (#390).
 */
export function withoutItems(wm: Weathermap, nodeIds: string[], zoneIds: string[] = []): Weathermap {
  const gone = new Set(nodeIds);
  const out: Weathermap = structuredClone(wm);
  out.links = out.links.filter((link) => {
    // Saved links can miss an end or a side (#392): read them defensively.
    const aId = link.nodes?.[0]?.id;
    const zId = link.nodes?.[1]?.id;
    if (!(aId !== undefined && gone.has(aId)) && !(zId !== undefined && gone.has(zId))) {
      return true;
    }
    const release = (nodeId: string | undefined, anchor: Anchor | undefined) => {
      if (nodeId === undefined || gone.has(nodeId) || anchor === undefined) {
        return;
      }
      const slot = out.nodes.find((n) => n.id === nodeId)?.anchors?.[anchor];
      if (slot) {
        // Clamp at 0 so already-drifted saved maps cannot go negative.
        slot.numLinks = Math.max(0, slot.numLinks - 1);
      }
    };
    release(aId, link.sides?.A?.anchor);
    release(zId, link.sides?.Z?.anchor);
    return false;
  });
  out.nodes = out.nodes.filter((n) => !gone.has(n.id));
  if (zoneIds.length > 0 && Array.isArray(out.zones)) {
    const goneZones = new Set(zoneIds);
    out.zones = out.zones.filter((z) => !goneZones.has(z.id));
    // No zones left: none, as a map without zones saves (removing the only
    // generated zone gives back the map as it was).
    if (out.zones.length === 0) {
      delete out.zones;
    }
  }
  return out;
}
