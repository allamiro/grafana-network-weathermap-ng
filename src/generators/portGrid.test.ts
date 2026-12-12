// The port grid generator (#267) is a pure function: these pin its geometry,
// labels, queries and validation without rendering anything.
import {
  generatePortGrid,
  PortGridOptions,
  PORT_GRID_DEFAULTS,
  PORT_GRID_PRESETS,
  portGridPositions,
  validatePortGrid,
} from './portGrid';
import { GeneratorError, MAX_GENERATED_NODES, PORT_STATUS_DOWN_COLOR, PORT_STATUS_UP_COLOR } from './shared';
import { theme } from '../testData';

const colors = { font: '#111111', background: '#222222', border: '#333333', statusDown: '#ff0000' };
const base: PortGridOptions = {
  count: 24,
  rows: 1,
  cols: 24,
  labelPattern: 'Gi1/0/{n}',
  originX: 100,
  originY: 100,
  hSpacing: 20,
  vSpacing: 30,
  colors,
};

const issuesOf = (opts: Partial<PortGridOptions>) =>
  validatePortGrid({ ...base, ...opts }).map((i) => [i.field, i.message]);

test('a 24-port single row numbers left to right', () => {
  const nodes = generatePortGrid(base, theme);
  expect(nodes).toHaveLength(24);
  expect(nodes.map((n) => n.label)).toEqual(Array.from({ length: 24 }, (_, i) => `Gi1/0/${i + 1}`));
  expect(nodes.map((n) => n.position)).toEqual(Array.from({ length: 24 }, (_, i) => [100 + i * 20, 100]));
});

test('a 48-port odd/even faceplate puts odd ports on top and each even port under the odd one before it', () => {
  const nodes = generatePortGrid({ ...base, count: 48, rows: 7, cols: 3, ordering: 'odd-even' }, theme);
  // rows and cols are ignored: odd/even is two rows of as many columns as needed.
  expect(nodes).toHaveLength(48);
  const at = (port: number) => nodes[port - 1].position;
  expect(at(1)).toEqual([100, 100]);
  expect(at(2)).toEqual([100, 130]);
  expect(at(3)).toEqual([120, 100]);
  expect(at(4)).toEqual([120, 130]);
  expect(at(47)).toEqual([100 + 23 * 20, 100]);
  expect(at(48)).toEqual([100 + 23 * 20, 130]);
  expect(nodes[47].label).toBe('Gi1/0/48');
});

test('column by column fills top to bottom, then the next column', () => {
  const nodes = generatePortGrid({ ...base, count: 5, rows: 3, cols: 2, ordering: 'column-major' }, theme);
  expect(nodes.map((n) => n.position)).toEqual([
    [100, 100],
    [100, 130],
    [100, 160],
    [120, 100],
    [120, 130],
  ]);
});

test('row by row wraps to the next row after the last column', () => {
  const nodes = generatePortGrid({ ...base, count: 5, rows: 2, cols: 3 }, theme);
  expect(nodes.map((n) => n.position)).toEqual([
    [100, 100],
    [120, 100],
    [140, 100],
    [100, 130],
    [120, 130],
  ]);
});

test('the label pattern and first number make the labels', () => {
  const nodes = generatePortGrid({ ...base, count: 3, labelPattern: 'Te2/1/{n}', startNumber: 49 }, theme);
  expect(nodes.map((n) => n.label)).toEqual(['Te2/1/49', 'Te2/1/50', 'Te2/1/51']);
});

test('the status query template binds every port: {n} the number, {label} the label', () => {
  const byLabel = generatePortGrid({ ...base, count: 2, statusQueryTemplate: 'ifOperStatus {label}' }, theme);
  expect(byLabel.map((n) => n.statusQuery)).toEqual(['ifOperStatus Gi1/0/1', 'ifOperStatus Gi1/0/2']);
  const byNumber = generatePortGrid(
    { ...base, count: 2, startNumber: 7, statusQueryTemplate: 'port_up{port="{n}"}' },
    theme
  );
  expect(byNumber.map((n) => n.statusQuery)).toEqual(['port_up{port="7"}', 'port_up{port="8"}']);
  // No template: no query at all, not an empty one.
  expect(generatePortGrid({ ...base, count: 1 }, theme)[0]).not.toHaveProperty('statusQuery');
});

test('blocks add a gap after every N columns', () => {
  const xs = portGridPositions({ ...base, count: 8, cols: 8, groupSize: 3, groupGap: 15 }).map((p) => p[0]);
  expect(xs).toEqual([100, 120, 140, 175, 195, 215, 250, 270]);
});

describe('with grid snapping on', () => {
  const snapped = {
    ...base,
    count: 12,
    rows: 2,
    cols: 6,
    originX: 103,
    originY: 97,
    hSpacing: 46,
    vSpacing: 34,
    gridSize: 10,
  };

  test('the origin snaps as a dragged node does, and spacing rounds to whole grid steps', () => {
    const positions = portGridPositions(snapped);
    // nearestMultiple rounds up: 103 -> 110, 97 -> 100. 46 -> 50, 34 -> 30.
    expect(positions[0]).toEqual([110, 100]);
    expect(positions[1]).toEqual([160, 100]);
    expect(positions[6]).toEqual([110, 130]);
  });

  test('every port lands on the grid, with even gaps', () => {
    const positions = portGridPositions({ ...snapped, groupSize: 2, groupGap: 13 });
    for (const [x, y] of positions) {
      expect(x % 10).toBe(0);
      expect(y % 10).toBe(0);
    }
    const row = positions.slice(0, 6).map((p) => p[0]);
    // Blocks of two, with the 13 px gap rounded to 10.
    expect(row.slice(1).map((x, i) => x - row[i])).toEqual([50, 60, 50, 60, 50]);
  });

  test('a spacing under one grid step becomes one step, never 0', () => {
    expect(portGridPositions({ ...snapped, count: 2, hSpacing: 3 }).map((p) => p[0])).toEqual([110, 120]);
  });
});

test('generated ports are plain nodes, with the colors Add Node would give', () => {
  const nodes = generatePortGrid({ ...base, count: 3 }, theme);
  expect(new Set(nodes.map((n) => n.id)).size).toBe(3);
  for (const n of nodes) {
    expect(n.isConnection).toBe(false);
    expect(n.colors).toEqual(colors);
    // A copy each, so recoloring one port leaves the others alone.
    expect(n.colors).not.toBe(colors);
    expect(Object.values(n.anchors).every((a) => a.numLinks === 0 && a.numFilledLinks === 0)).toBe(true);
    expect(n.padding).toEqual({ horizontal: 4, vertical: 4 });
    // Nothing marks a node as generated: only fields any node has.
    expect(Object.keys(n).sort()).toEqual(
      [
        'anchors',
        'colors',
        'compactVerticalLinks',
        'id',
        'isConnection',
        'label',
        'nodeIcon',
        'padding',
        'position',
        'useConstantSpacing',
      ].sort()
    );
  }
  expect(nodes[0].colors).not.toBe(nodes[1].colors);
});

test('status colors fill each port green when up and red when down', () => {
  const [node] = generatePortGrid({ ...base, count: 1, statusColoring: true }, theme);
  expect(node.statusValueMappings).toEqual([
    { value: 0, color: PORT_STATUS_DOWN_COLOR },
    { value: 1, color: PORT_STATUS_UP_COLOR },
  ]);
  expect(node.nodeStatusColorTarget).toBe('background');
  expect(generatePortGrid({ ...base, count: 1 }, theme)[0]).not.toHaveProperty('statusValueMappings');
});

test('an icon is drawn with every port, no larger than the spacing allows', () => {
  const [node] = generatePortGrid({ ...base, count: 1, icon: 'rack/rj45-port', hSpacing: 20, vSpacing: 30 }, theme);
  expect(node.nodeIcon).toEqual({
    src: 'public/plugins/tamirsuliman-weathermap-panel/icons/rack/rj45-port.svg',
    name: 'rack/rj45-port',
    size: { width: 12, height: 12 },
    padding: { vertical: 0, horizontal: 0 },
    drawInside: false,
  });
});

test('padding sets each port box', () => {
  expect(generatePortGrid({ ...base, count: 1, nodePadding: 9 }, theme)[0].padding).toEqual({
    horizontal: 9,
    vertical: 9,
  });
});

describe('settings it cannot use are reported for their field, and nothing is made', () => {
  test.each([
    [{ count: 0 }, 'count'],
    [{ count: 2.5 }, 'count'],
    [{ count: NaN }, 'count'],
    [{ count: MAX_GENERATED_NODES + 1, rows: 1, cols: 2000 }, 'count'],
    [{ rows: 0 }, 'rows'],
    [{ cols: 1.5 }, 'cols'],
    [{ startNumber: 1.5 }, 'startNumber'],
    [{ labelPattern: '  ' }, 'labelPattern'],
    [{ labelPattern: 'Gi1/0/1' }, 'labelPattern'],
    [{ hSpacing: 0 }, 'hSpacing'],
    [{ vSpacing: NaN }, 'vSpacing'],
    [{ nodePadding: -1 }, 'nodePadding'],
    [{ groupSize: 1.5 }, 'groupSize'],
    [{ groupGap: -2 }, 'groupGap'],
    [{ originX: NaN }, 'originX'],
    [{ originY: Infinity }, 'originY'],
  ] as Array<[Partial<PortGridOptions>, string]>)('%j -> %s', (opts, field) => {
    expect(issuesOf(opts).map(([f]) => f)).toEqual([field]);
    expect(() => generatePortGrid({ ...base, ...opts }, theme)).toThrow(GeneratorError);
  });

  test('a grid too small for the ports names the side that runs out', () => {
    expect(issuesOf({ count: 48, rows: 2, cols: 20 })).toEqual([['cols', '2 × 20 holds 40 ports, fewer than 48.']]);
    expect(issuesOf({ count: 48, rows: 20, cols: 2, ordering: 'column-major' })[0][0]).toBe('rows');
    // Odd/even doesn't use rows or columns, so they aren't checked.
    expect(issuesOf({ count: 48, rows: 0, cols: 0, ordering: 'odd-even' })).toEqual([]);
  });

  test('one port may have a fixed label', () => {
    expect(issuesOf({ count: 1, labelPattern: 'Console' })).toEqual([]);
  });

  test('every issue is reported at once', () => {
    expect(issuesOf({ count: 0, hSpacing: 0, originY: NaN }).map(([f]) => f)).toEqual(['count', 'hSpacing', 'originY']);
  });
});

test('every preset, with the form defaults, generates', () => {
  for (const preset of PORT_GRID_PRESETS) {
    const v = { ...PORT_GRID_DEFAULTS, ...preset.values };
    const nodes = generatePortGrid({ ...v, originX: 0, originY: 0, colors }, theme);
    expect(nodes).toHaveLength(v.count);
  }
});
