import { GrafanaTheme2 } from '@grafana/data';
import { Node } from 'types';
import { nearestMultiple } from 'utils';
import {
  fillTemplate,
  GeneratorError,
  GeneratorIssue,
  isWhole,
  MAX_GENERATED_NODES,
  plainNode,
  stampStatusColoring,
} from './shared';

// Port grid generator (#267): a block of aligned port nodes for a switch
// faceplate, patch panel, PDU strip or blade chassis. A visualization helper,
// not an inventory: it makes plain nodes from the numbers it is given and
// keeps no record of them.

/**
 * How ports are numbered across the grid. Row by row: left to right, then the
 * next row down (patch panels). Column by column: top to bottom, then the next
 * column (a PDU strip). Odd/even: two rows, odd ports on top and each even
 * port under the odd one before it, as on most switch faceplates.
 */
export type PortGridOrdering = 'row-major' | 'column-major' | 'odd-even';

export interface PortGridOptions {
  count: number;
  /** Ignored for odd/even, which always has two rows. */
  rows: number;
  /** Ignored for odd/even, which takes as many columns as it needs. */
  cols: number;
  ordering?: PortGridOrdering;
  /** `{n}` is the port number, e.g. "Gi1/0/{n}". */
  labelPattern: string;
  /** The first port's number. Default 1. */
  startNumber?: number;
  /** The first port's center, in map coordinates. */
  originX: number;
  originY: number;
  /** From one port's center to the next, across and down. */
  hSpacing: number;
  vSpacing: number;
  /** Padding on every side of each port's label. Default 4. */
  nodePadding?: number;
  /** Faceplate blocks: `groupGap` extra px after every `groupSize` columns. 0 = one even strip. */
  groupSize?: number;
  groupGap?: number;
  /** Each port's status query: `{n}` the number, `{label}` the label. */
  statusQueryTemplate?: string;
  /** Green when up (≥ 1), red when down (0). */
  statusColoring?: boolean;
  /** A bundled icon drawn with every port, e.g. "rack/rj45-port". */
  icon?: string;
  /** Snap to this grid (the panel's, when snapping is on). */
  gridSize?: number;
  /** The colors new nodes get (as Add Node gives them). */
  colors: Node['colors'];
}

/** The grid each port sits in, by its index, for the chosen order. */
export function portCell(
  i: number,
  rows: number,
  cols: number,
  ordering: PortGridOrdering
): { row: number; col: number } {
  switch (ordering) {
    case 'column-major':
      return { row: i % rows, col: Math.floor(i / rows) };
    case 'odd-even':
      return { row: i % 2, col: Math.floor(i / 2) };
    case 'row-major':
    default:
      return { row: Math.floor(i / cols), col: i % cols };
  }
}

/** Every problem with the options, each for the field it's about. Empty when they can be used. */
export function validatePortGrid(opts: PortGridOptions): GeneratorIssue[] {
  const issues: GeneratorIssue[] = [];
  const ordering = opts.ordering ?? 'row-major';
  if (!isWhole(opts.count, 1, MAX_GENERATED_NODES)) {
    issues.push({ field: 'count', message: `Port count must be a whole number from 1 to ${MAX_GENERATED_NODES}.` });
  }
  if (ordering !== 'odd-even') {
    if (!isWhole(opts.rows, 1)) {
      issues.push({ field: 'rows', message: 'Rows must be a whole number, 1 or more.' });
    }
    if (!isWhole(opts.cols, 1)) {
      issues.push({ field: 'cols', message: 'Columns must be a whole number, 1 or more.' });
    }
    if (
      isWhole(opts.rows, 1) &&
      isWhole(opts.cols, 1) &&
      isWhole(opts.count, 1) &&
      opts.rows * opts.cols < opts.count
    ) {
      issues.push({
        field: ordering === 'column-major' ? 'rows' : 'cols',
        message: `${opts.rows} × ${opts.cols} holds ${opts.rows * opts.cols} ports, fewer than ${opts.count}.`,
      });
    }
  }
  if (!Number.isInteger(opts.startNumber ?? 1)) {
    issues.push({ field: 'startNumber', message: 'Start number must be a whole number.' });
  }
  if (opts.labelPattern.trim() === '') {
    issues.push({ field: 'labelPattern', message: 'Enter a label pattern, such as Gi1/0/{n}.' });
  } else if (opts.count > 1 && !opts.labelPattern.includes('{n}')) {
    issues.push({ field: 'labelPattern', message: 'Add {n} to the pattern so each port gets its own number.' });
  }
  if (!(Number.isFinite(opts.hSpacing) && opts.hSpacing > 0)) {
    issues.push({ field: 'hSpacing', message: 'Horizontal spacing must be more than 0.' });
  }
  if (!(Number.isFinite(opts.vSpacing) && opts.vSpacing > 0)) {
    issues.push({ field: 'vSpacing', message: 'Vertical spacing must be more than 0.' });
  }
  if (opts.nodePadding !== undefined && !(Number.isFinite(opts.nodePadding) && opts.nodePadding >= 0)) {
    issues.push({ field: 'nodePadding', message: 'Port padding must be 0 or more.' });
  }
  if (opts.groupSize !== undefined && !isWhole(opts.groupSize, 0)) {
    issues.push({ field: 'groupSize', message: 'Block size must be a whole number, 0 or more.' });
  }
  if (opts.groupGap !== undefined && !(Number.isFinite(opts.groupGap) && opts.groupGap >= 0)) {
    issues.push({ field: 'groupGap', message: 'Block gap must be 0 or more.' });
  }
  if (!Number.isFinite(opts.originX)) {
    issues.push({ field: 'originX', message: 'X must be a number.' });
  }
  if (!Number.isFinite(opts.originY)) {
    issues.push({ field: 'originY', message: 'Y must be a number.' });
  }
  return issues;
}

/**
 * Where each port's center goes, in port order. With a grid, the origin snaps
 * as a dragged node does and both spacings round to whole grid steps, so
 * every port lands on the grid and the gaps stay even.
 */
export function portGridPositions(opts: PortGridOptions): Array<[number, number]> {
  const ordering = opts.ordering ?? 'row-major';
  const grid = opts.gridSize && opts.gridSize > 0 ? opts.gridSize : 0;
  const toGrid = (v: number) => (grid ? Math.max(grid, Math.round(v / grid) * grid) : v);
  const originX = grid ? nearestMultiple(opts.originX, grid) : opts.originX;
  const originY = grid ? nearestMultiple(opts.originY, grid) : opts.originY;
  const hSpacing = toGrid(opts.hSpacing);
  const vSpacing = toGrid(opts.vSpacing);
  const groupSize = opts.groupSize ?? 0;
  const groupGap = grid ? Math.round((opts.groupGap ?? 0) / grid) * grid : (opts.groupGap ?? 0);
  const positions: Array<[number, number]> = [];
  for (let i = 0; i < opts.count; i++) {
    const { row, col } = portCell(i, opts.rows, opts.cols, ordering);
    const blocks = groupSize > 0 ? Math.floor(col / groupSize) : 0;
    positions.push([originX + col * hSpacing + blocks * groupGap, originY + row * vSpacing]);
  }
  return positions;
}

/** The port labels, in port order. */
export const portLabels = (opts: Pick<PortGridOptions, 'count' | 'labelPattern' | 'startNumber'>): string[] =>
  Array.from({ length: opts.count }, (_, i) => fillTemplate(opts.labelPattern, { n: (opts.startNumber ?? 1) + i }));

/** The ports' status queries, in port order (empty without a template). */
export const portQueries = (
  opts: Pick<PortGridOptions, 'count' | 'labelPattern' | 'startNumber' | 'statusQueryTemplate'>
): string[] => {
  const template = opts.statusQueryTemplate?.trim();
  if (!template) {
    return [];
  }
  const labels = portLabels(opts);
  return labels.map((label, i) => fillTemplate(template, { n: (opts.startNumber ?? 1) + i, label }));
};

/** Icon size: 24 px, or less where the spacing is tighter. */
const iconSize = (opts: PortGridOptions) =>
  Math.max(8, Math.min(24, Math.round(Math.min(opts.hSpacing, opts.vSpacing)) - 8));

/**
 * The ports, as plain nodes in port order. Throws a GeneratorError when the
 * options can't be used.
 */
export function generatePortGrid(opts: PortGridOptions, theme: GrafanaTheme2): Node[] {
  const issues = validatePortGrid(opts);
  if (issues.length > 0) {
    throw new GeneratorError(issues);
  }
  const positions = portGridPositions(opts);
  const labels = portLabels(opts);
  const queries = portQueries(opts);
  const padding = opts.nodePadding ?? 4;
  return positions.map((position, i) => {
    const node = plainNode(labels[i], position, opts.colors, theme);
    node.padding = { horizontal: padding, vertical: padding };
    if (queries.length > 0) {
      node.statusQuery = queries[i];
    }
    if (opts.statusColoring) {
      stampStatusColoring(node);
    }
    if (opts.icon) {
      const size = iconSize(opts);
      node.nodeIcon = {
        src: 'public/plugins/tamirsuliman-weathermap-panel/icons/' + opts.icon + '.svg',
        name: opts.icon,
        size: { width: size, height: size },
        padding: { vertical: 0, horizontal: 0 },
        drawInside: false,
      };
    }
    return node;
  });
}

/** The fields the editor form holds. */
export interface PortGridFormValues {
  count: number;
  rows: number;
  cols: number;
  ordering: PortGridOrdering;
  labelPattern: string;
  startNumber: number;
  nodePadding: number;
  hSpacing: number;
  vSpacing: number;
  groupSize: number;
  groupGap: number;
  statusQueryTemplate: string;
  statusColoring: boolean;
  icon: string;
}

/**
 * Starting points for common devices. Only parameter sets: the generator has
 * no device-specific code. A preset leaves the position, query and icon as
 * they are.
 */
export const PORT_GRID_PRESETS: Array<{ label: string; values: Partial<PortGridFormValues> }> = [
  {
    label: '24-port switch',
    values: {
      count: 24,
      rows: 2,
      cols: 12,
      ordering: 'odd-even',
      labelPattern: 'Gi1/0/{n}',
      startNumber: 1,
      nodePadding: 4,
      hSpacing: 56,
      vSpacing: 32,
      groupSize: 6,
      groupGap: 20,
    },
  },
  {
    label: '48-port switch',
    values: {
      count: 48,
      rows: 2,
      cols: 24,
      ordering: 'odd-even',
      labelPattern: 'Gi1/0/{n}',
      startNumber: 1,
      nodePadding: 4,
      hSpacing: 56,
      vSpacing: 32,
      groupSize: 6,
      groupGap: 20,
    },
  },
  {
    label: '24-port patch panel',
    values: {
      count: 24,
      rows: 1,
      cols: 24,
      ordering: 'row-major',
      labelPattern: '{n}',
      startNumber: 1,
      nodePadding: 4,
      hSpacing: 30,
      vSpacing: 30,
      groupSize: 6,
      groupGap: 10,
    },
  },
  {
    label: 'PDU strip (24 outlets)',
    values: {
      count: 24,
      rows: 24,
      cols: 1,
      ordering: 'column-major',
      labelPattern: 'Outlet {n}',
      startNumber: 1,
      nodePadding: 3,
      hSpacing: 60,
      vSpacing: 22,
      groupSize: 0,
      groupGap: 0,
    },
  },
  {
    label: 'Blade chassis (16 bays)',
    values: {
      count: 16,
      rows: 2,
      cols: 8,
      ordering: 'row-major',
      labelPattern: 'Blade {n}',
      startNumber: 1,
      nodePadding: 8,
      hSpacing: 70,
      vSpacing: 40,
      groupSize: 0,
      groupGap: 0,
    },
  },
];

export const PORT_GRID_DEFAULTS: PortGridFormValues = {
  ...(PORT_GRID_PRESETS[0].values as Omit<PortGridFormValues, 'statusQueryTemplate' | 'statusColoring' | 'icon'>),
  statusQueryTemplate: '',
  statusColoring: true,
  icon: '',
};
