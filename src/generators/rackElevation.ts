import { GrafanaTheme2 } from '@grafana/data';
import { v4 as uuidv4 } from 'uuid';
import { Node, Zone } from 'types';
import { measureText, nearestMultiple } from 'utils';
import { zoneLabelLine } from 'zones';
import { generatePortGrid } from './portGrid';
import {
  fillTemplate,
  GeneratorError,
  GeneratorIssue,
  isWhole,
  MAX_GENERATED_NODES,
  plainNode,
  stampStatusColoring,
} from './shared';

// Rack elevation generator (#319): the devices of one rack, placed by rack
// unit (U), with each device's ports drawn beside it by the port grid engine
// (#267). A visualization helper, not DCIM: it draws the U slots it is given
// and keeps no record of the rack.

export interface RackDevice {
  label: string;
  /** The lowest U the device takes (U1 is the bottom with bottom-up numbering). Unused for 0U. */
  u: number;
  /** How many U it takes. 0 is a 0U device (a vertical PDU) on the side rail, the rack's full height. */
  height: number;
  /** How many ports to draw beside it; 0 or unset for none. */
  ports?: number;
  /** The port labels: `{n}` the number, `{device}` the device's name. Default "{n}". */
  portLabel?: string;
  /**
   * With ports, each port's status query (`{n}`, `{label}`, `{device}`).
   * Without, the device's own (`{device}`).
   */
  statusQuery?: string;
}

export interface RackElevationOptions {
  /** The rack's height in U, e.g. 42. */
  rackUnits: number;
  /** Bottom-up (U1 at the bottom, the usual way) or top-down. */
  numbering?: 'bottom-up' | 'top-down';
  /** Height of one U, in px. */
  uPx: number;
  /** Width of the devices, in px. */
  rackWidth: number;
  /** The top-left corner of the mounting area (the top of the highest U). */
  originX: number;
  originY: number;
  /** From one port's center to the next in a faceplate. */
  portHSpacing: number;
  portVSpacing: number;
  devices: RackDevice[];
  /** Green when up (≥ 1), red when down (0), on every node with a status query. */
  statusColoring?: boolean;
  /** Number the slots (U1, U2…) on the left, every `uMarkerStep` U. */
  uMarkers?: boolean;
  uMarkerStep?: number;
  /** Outline the rack with a fixed zone labelled `title`. */
  frame?: boolean;
  title?: string;
  /** Snap the rack's corner to this grid. */
  gridSize?: number;
  /** The colors new nodes get (as Add Node gives them). */
  colors: Node['colors'];
  /** The U numbers' color: one that reads on the map's background. */
  markerColor: string;
  /** The map's node font size, which device labels are drawn at. */
  fontSize: number;
  /** The map's zone font size, for the frame's label. */
  zoneFontSize: number;
  /** Measures a label (the panel's own measure by default; tests pass their own). */
  measure?: (text: string, fontSize: number) => number;
}

export interface RackElevation {
  nodes: Node[];
  zone?: Zone;
}

// Between stacked devices, so neighbours don't touch.
export const DEVICE_GAP = 2;
// Between the rack and a 0U strip, and between strips.
export const LANE_GAP = 8;
// Between the rack (and its strips) and the faceplates.
export const FACE_GAP = 24;
// From the frame to the devices.
export const FRAME_PAD = 6;
// The U numbers.
export const MARKER_FONT = 9;
export const MARKER_OFFSET = FRAME_PAD + 12;
// Port boxes: 2 px around their labels.
export const PORT_PADDING = 2;
// Faceplates with more ports than this take two rows when the device is tall enough.
export const ONE_ROW_MAX = 12;
export const MAX_RACK_UNITS = 100;

const defaultMeasure = (text: string, fontSize: number) => measureText(text, fontSize).width;

/** Every problem with the options, each for the field it's about. Empty when they can be used. */
export function validateRackElevation(opts: RackElevationOptions): GeneratorIssue[] {
  const issues: GeneratorIssue[] = [];
  const R = opts.rackUnits;
  const rackOk = isWhole(R, 1, MAX_RACK_UNITS);
  if (!rackOk) {
    issues.push({ field: 'rackUnits', message: `Rack size must be a whole number of U from 1 to ${MAX_RACK_UNITS}.` });
  }
  const minU = Math.ceil(opts.fontSize + DEVICE_GAP);
  if (!(Number.isFinite(opts.uPx) && opts.uPx >= minU && opts.uPx <= 200)) {
    issues.push({
      field: 'uPx',
      message: `Height of 1U must be from ${minU} to 200 px, so a 1U device fits its label.`,
    });
  }
  if (!(Number.isFinite(opts.rackWidth) && opts.rackWidth >= 20)) {
    issues.push({ field: 'rackWidth', message: 'Rack width must be at least 20 px.' });
  }
  if (!(Number.isFinite(opts.portHSpacing) && opts.portHSpacing > 0)) {
    issues.push({ field: 'portHSpacing', message: 'Port spacing across must be more than 0.' });
  }
  if (!(Number.isFinite(opts.portVSpacing) && opts.portVSpacing > 0)) {
    issues.push({ field: 'portVSpacing', message: 'Port spacing down must be more than 0.' });
  }
  if (!Number.isFinite(opts.originX)) {
    issues.push({ field: 'originX', message: 'X must be a number.' });
  }
  if (!Number.isFinite(opts.originY)) {
    issues.push({ field: 'originY', message: 'Y must be a number.' });
  }
  if (opts.uMarkers && !isWhole(opts.uMarkerStep ?? 1, 1)) {
    issues.push({ field: 'uMarkerStep', message: 'Number every must be a whole number, 1 or more.' });
  }
  if (opts.devices.length === 0) {
    issues.push({ field: 'devices', message: 'Add at least one device.' });
  }
  // Which device holds each U, to report overlaps.
  const holder = new Map<number, string>();
  let nodes = 0;
  opts.devices.forEach((d, i) => {
    const f = (k: string) => `devices.${i}.${k}`;
    const name = d.label.trim() || `Device ${i + 1}`;
    nodes += 1;
    if (d.label.trim() === '') {
      issues.push({ field: f('label'), message: 'Enter a name.' });
    }
    const heightOk = isWhole(d.height, 0, rackOk ? R : MAX_RACK_UNITS);
    if (!heightOk) {
      issues.push({
        field: f('height'),
        message: rackOk ? `Height must be a whole number of U from 0 to ${R}.` : 'Height must be a whole number of U.',
      });
    }
    if (heightOk && d.height > 0) {
      if (!isWhole(d.u, 1, rackOk ? R : MAX_RACK_UNITS)) {
        issues.push({
          field: f('u'),
          message: rackOk ? `U must be a whole number from 1 to ${R}.` : 'U must be a whole number.',
        });
      } else if (rackOk && d.u + d.height - 1 > R) {
        issues.push({
          field: f('u'),
          message: `At U${d.u}, ${d.height}U high, ${name} goes past the top of a ${R}U rack.`,
        });
      } else if (rackOk) {
        const clash = Array.from({ length: d.height }, (_, k) => d.u + k).find((u) => holder.has(u));
        if (clash !== undefined) {
          issues.push({ field: f('u'), message: `${name} overlaps ${holder.get(clash)} at U${clash}.` });
        } else {
          for (let k = 0; k < d.height; k++) {
            holder.set(d.u + k, name);
          }
        }
      }
    }
    const ports = d.ports ?? 0;
    if (!isWhole(ports, 0, MAX_GENERATED_NODES)) {
      issues.push({ field: f('ports'), message: `Ports must be a whole number from 0 to ${MAX_GENERATED_NODES}.` });
    } else {
      nodes += ports;
      if (ports > 1 && !(d.portLabel?.trim() || '{n}').includes('{n}')) {
        issues.push({ field: f('portLabel'), message: 'Add {n} so each port gets its own number.' });
      }
    }
  });
  if (rackOk && opts.uMarkers) {
    nodes += Math.ceil(R / Math.max(1, Math.floor(opts.uMarkerStep ?? 1)));
  }
  if (nodes > MAX_GENERATED_NODES) {
    issues.push({
      field: 'devices',
      message: `That is ${nodes} nodes; one rack can add up to ${MAX_GENERATED_NODES}.`,
    });
  }
  return issues;
}

/**
 * The rack's nodes: devices in the order given, each followed by its ports,
 * then the U numbers. With `frame`, also a fixed zone around the rack. Throws
 * a GeneratorError when the options can't be used.
 */
export function generateRackElevation(opts: RackElevationOptions, theme: GrafanaTheme2): RackElevation {
  const issues = validateRackElevation(opts);
  if (issues.length > 0) {
    throw new GeneratorError(issues);
  }
  const measure = opts.measure ?? defaultMeasure;
  const R = opts.rackUnits;
  const bottomUp = (opts.numbering ?? 'bottom-up') === 'bottom-up';
  const grid = opts.gridSize && opts.gridSize > 0 ? opts.gridSize : 0;
  // Only the corner snaps: inside, the rack keeps its exact U pitch.
  const left = grid ? nearestMultiple(opts.originX, grid) : opts.originX;
  const top = grid ? nearestMultiple(opts.originY, grid) : opts.originY;
  const rackHeight = R * opts.uPx;
  const font = opts.fontSize;

  /** The top edge of the slot a device of height h at U u takes. */
  const slotTop = (u: number, h: number) => (bottomUp ? top + (R - (u + h - 1)) * opts.uPx : top + (u - 1) * opts.uPx);

  // A box exactly `width` wide and `height` high around a label: a node is its
  // label's width plus padding each side, and the font size plus padding.
  const sized = (label: string, center: [number, number], width: number, height: number): Node => {
    const node = plainNode(label, center, opts.colors, theme);
    node.padding = {
      horizontal: Math.max(2, (width - measure(label, font)) / 2),
      vertical: Math.max(0, (height - font) / 2),
    };
    return node;
  };

  const deviceNodes: Node[] = [];
  const faceplates: Node[][] = [];

  // 0U strips, left to right beside the rack, each with its ports beside it.
  let laneRight = left + opts.rackWidth;
  const zeroU = opts.devices.filter((d) => d.height === 0);
  const stripOf = new Map<RackDevice, { x: number; width: number }>();
  zeroU.forEach((d) => {
    const width = Math.max(16, measure(d.label, font) + 8);
    const x = laneRight + LANE_GAP;
    stripOf.set(d, { x, width });
    laneRight = x + width + ((d.ports ?? 0) > 0 ? opts.portHSpacing : 0);
  });
  const faceLeft = laneRight + FACE_GAP;

  opts.devices.forEach((d) => {
    const label = d.label.trim();
    const ports = d.ports ?? 0;
    let center: [number, number];
    let node: Node;
    const strip = stripOf.get(d);
    if (strip) {
      center = [strip.x + strip.width / 2, top + rackHeight / 2];
      node = sized(label, center, strip.width, rackHeight);
    } else {
      const y = slotTop(d.u, d.height);
      center = [left + opts.rackWidth / 2, y + (d.height * opts.uPx) / 2];
      node = sized(label, center, opts.rackWidth, d.height * opts.uPx - DEVICE_GAP);
    }
    const query = d.statusQuery?.trim();
    if (ports === 0 && query) {
      node.statusQuery = fillTemplate(query, { device: label });
      if (opts.statusColoring) {
        stampStatusColoring(node);
      }
    }
    deviceNodes.push(node);

    if (ports > 0) {
      const portLabel = fillTemplate(d.portLabel?.trim() || '{n}', { device: label });
      const queryTemplate = query ? fillTemplate(query, { device: label }) : undefined;
      let grid: Parameters<typeof generatePortGrid>[0];
      if (strip) {
        // A column down the strip's side, spread over the rack's height.
        const pitch = Math.min(opts.portVSpacing, rackHeight / ports);
        grid = {
          count: ports,
          rows: ports,
          cols: 1,
          ordering: 'column-major',
          originX: strip.x + strip.width + opts.portHSpacing / 2,
          originY: top + rackHeight / 2 - ((ports - 1) * pitch) / 2,
          hSpacing: opts.portHSpacing,
          vSpacing: pitch,
          labelPattern: portLabel,
          statusQueryTemplate: queryTemplate,
          statusColoring: opts.statusColoring,
          nodePadding: PORT_PADDING,
          colors: opts.colors,
        };
      } else {
        // Beside the device, on its row: two rows (odd over even) when there
        // are many ports and the device is tall enough for them.
        const rows = ports > ONE_ROW_MAX && d.height * opts.uPx >= 2 * opts.portVSpacing ? 2 : 1;
        grid = {
          count: ports,
          rows,
          cols: rows === 1 ? ports : Math.ceil(ports / 2),
          ordering: rows === 1 ? 'row-major' : 'odd-even',
          originX: faceLeft + opts.portHSpacing / 2,
          originY: center[1] - ((rows - 1) * opts.portVSpacing) / 2,
          hSpacing: opts.portHSpacing,
          vSpacing: opts.portVSpacing,
          labelPattern: portLabel,
          statusQueryTemplate: queryTemplate,
          statusColoring: opts.statusColoring,
          nodePadding: PORT_PADDING,
          colors: opts.colors,
        };
      }
      faceplates.push(generatePortGrid(grid, theme));
    } else {
      faceplates.push([]);
    }
  });

  const nodes: Node[] = [];
  deviceNodes.forEach((n, i) => nodes.push(n, ...faceplates[i]));

  if (opts.uMarkers) {
    const step = Math.floor(opts.uMarkerStep ?? 1);
    for (let u = 1; u <= R; u += step) {
      const marker = plainNode(`U${u}`, [left - MARKER_OFFSET, slotTop(u, 1) + opts.uPx / 2], opts.colors, theme);
      marker.fontSize = MARKER_FONT;
      marker.padding = { horizontal: 1, vertical: 0 };
      marker.colors = { ...marker.colors, font: opts.markerColor, background: 'transparent', border: 'transparent' };
      nodes.push(marker);
    }
  }

  let zone: Zone | undefined;
  if (opts.frame) {
    const header = zoneLabelLine(opts.zoneFontSize, false);
    zone = {
      id: uuidv4(),
      label: opts.title?.trim() || 'Rack',
      area: {
        x: left - FRAME_PAD,
        y: top - FRAME_PAD - header,
        width: laneRight - left + 2 * FRAME_PAD,
        height: rackHeight + 2 * FRAME_PAD + header,
      },
      style: { line: 'solid' },
    };
  }
  return { nodes, zone };
}

/** The form's device rows. */
export interface RackDeviceRow {
  label: string;
  u: string;
  height: string;
  ports: string;
  portLabel: string;
  statusQuery: string;
}

/** A small example rack, so the form starts with something to generate. */
export const RACK_DEFAULT_DEVICES: RackDeviceRow[] = [
  { label: 'Patch panel', u: '12', height: '1', ports: '12', portLabel: '{n}', statusQuery: '' },
  { label: 'Switch', u: '11', height: '1', ports: '12', portLabel: '{n}', statusQuery: '' },
  { label: 'Router', u: '9', height: '1', ports: '4', portLabel: '{n}', statusQuery: '' },
  { label: 'Server 1', u: '5', height: '2', ports: '0', portLabel: '', statusQuery: '' },
  { label: 'Server 2', u: '3', height: '2', ports: '0', portLabel: '', statusQuery: '' },
  { label: 'PDU-A', u: '', height: '0', ports: '0', portLabel: '', statusQuery: '' },
];
