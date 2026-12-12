// The rack elevation generator (#319) is a pure function: these pin where each
// device goes by U, how tall and wide it is drawn, the 0U side rail, the
// faceplates it borrows from the port grid engine (#267), and validation.
import {
  DEVICE_GAP,
  FACE_GAP,
  FRAME_PAD,
  generateRackElevation,
  LANE_GAP,
  MARKER_FONT,
  MARKER_OFFSET,
  RackDevice,
  RackElevationOptions,
  validateRackElevation,
} from './rackElevation';
import { GeneratorError, PORT_STATUS_UP_COLOR } from './shared';
import { zoneLabelLine } from '../zones';
import { theme } from '../testData';
import { Node } from 'types';

const colors = { font: '#111111', background: '#222222', border: '#333333', statusDown: '#ff0000' };
// A fixed-width font: 6 px a character at any size, so widths are exact.
const measure = (text: string) => text.length * 6;
const FONT = 10;

const base = (devices: RackDevice[], extra: Partial<RackElevationOptions> = {}): RackElevationOptions => ({
  rackUnits: 12,
  uPx: 20,
  rackWidth: 160,
  originX: 100,
  originY: 100,
  portHSpacing: 24,
  portVSpacing: 20,
  devices,
  colors,
  markerColor: '#999999',
  fontSize: FONT,
  zoneFontSize: 12,
  measure,
  ...extra,
});

const dev = (label: string, u: number, height: number, more: Partial<RackDevice> = {}): RackDevice => ({
  label,
  u,
  height,
  ...more,
});

const gen = (devices: RackDevice[], extra: Partial<RackElevationOptions> = {}) =>
  generateRackElevation(base(devices, extra), theme);
const byLabel = (nodes: Node[], label: string) => nodes.find((n) => n.label === label)!;
// A node's drawn box: its label plus padding, as the panel sizes it.
const box = (n: Node) => ({
  width: measure(n.label!) + 2 * n.padding.horizontal,
  height: (n.fontSize ?? FONT) + 2 * n.padding.vertical,
});

describe('numbering', () => {
  const devices = [dev('Bottom', 1, 1), dev('Top', 12, 1), dev('Two-U', 3, 2)];

  test('bottom-up puts U1 at the bottom of the rack and U12 at the top', () => {
    const { nodes } = gen(devices);
    // The rack runs from y 100 to 100 + 12 × 20 = 340.
    expect(byLabel(nodes, 'Bottom').position).toEqual([180, 330]);
    expect(byLabel(nodes, 'Top').position).toEqual([180, 110]);
    // U3 and U4: the slot from y 260 to 300.
    expect(byLabel(nodes, 'Two-U').position).toEqual([180, 280]);
  });

  test('top-down puts U1 at the top', () => {
    const { nodes } = gen(devices, { numbering: 'top-down' });
    expect(byLabel(nodes, 'Bottom').position).toEqual([180, 110]);
    expect(byLabel(nodes, 'Top').position).toEqual([180, 330]);
    expect(byLabel(nodes, 'Two-U').position).toEqual([180, 160]);
  });
});

test('each device is drawn as tall as its U, less a gap, and every device as wide as the rack', () => {
  const { nodes } = gen([dev('A', 1, 1), dev('Server', 2, 2), dev('Storage array', 5, 4)]);
  expect(box(byLabel(nodes, 'A'))).toEqual({ width: 160, height: 20 - DEVICE_GAP });
  expect(box(byLabel(nodes, 'Server'))).toEqual({ width: 160, height: 40 - DEVICE_GAP });
  expect(box(byLabel(nodes, 'Storage array'))).toEqual({ width: 160, height: 80 - DEVICE_GAP });
});

describe('the 0U side rail', () => {
  test('a 0U device is a strip beside the rack, the rack’s full height, whatever its U', () => {
    const { nodes } = gen([dev('Switch', 10, 1), dev('PDU-A', NaN, 0)]);
    const strip = byLabel(nodes, 'PDU-A');
    // 'PDU-A' is 30 px wide, plus 4 px each side.
    expect(box(strip)).toEqual({ width: 38, height: 240 });
    expect(strip.position).toEqual([100 + 160 + LANE_GAP + 19, 220]);
  });

  test('several 0U devices stand side by side, and a strip’s outlets run down beside it', () => {
    const { nodes } = gen([
      dev('PDU-A', 1, 0, { ports: 4, portLabel: 'A{n}' }),
      dev('PDU-B', 1, 0),
      dev('Switch', 10, 1, { ports: 2 }),
    ]);
    const a = byLabel(nodes, 'PDU-A');
    const b = byLabel(nodes, 'PDU-B');
    const aLeft = 100 + 160 + LANE_GAP;
    expect(a.position[0]).toBe(aLeft + 19);
    // B starts after A and A's outlet column.
    const bLeft = aLeft + 38 + 24 + LANE_GAP;
    expect(b.position[0]).toBe(bLeft + 19);
    // A's four outlets: one column right of the strip, centered on the rack.
    expect(['A1', 'A2', 'A3', 'A4'].map((l) => byLabel(nodes, l).position)).toEqual([
      [aLeft + 38 + 12, 190],
      [aLeft + 38 + 12, 210],
      [aLeft + 38 + 12, 230],
      [aLeft + 38 + 12, 250],
    ]);
    // The switch's ports start after the whole rail.
    expect(byLabel(nodes, '1').position[0]).toBe(bLeft + 38 + FACE_GAP + 12);
  });

  test('outlets that would overrun the rack close up to fit it', () => {
    const { nodes } = gen([dev('PDU', 1, 0, { ports: 24, portLabel: 'O{n}' })], { rackUnits: 4 });
    // 80 px of rack for 24 outlets: 80 / 24 apart, all within the rack.
    const ys = nodes.filter((n) => n.label!.startsWith('O')).map((n) => n.position[1]);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(100);
    expect(Math.max(...ys)).toBeLessThanOrEqual(180);
    expect(ys[1] - ys[0]).toBeCloseTo(80 / 24);
  });
});

describe('faceplates, from the port grid engine', () => {
  test('a device’s ports run in one row beside the rack, on the device’s row', () => {
    const { nodes } = gen([dev('Router', 9, 1, { ports: 4 })]);
    const ports = nodes.slice(1);
    const y = byLabel(nodes, 'Router').position[1];
    const left = 100 + 160 + FACE_GAP;
    expect(ports.map((n) => n.position)).toEqual([0, 1, 2, 3].map((i) => [left + 12 + i * 24, y]));
    expect(ports.map((n) => n.label)).toEqual(['1', '2', '3', '4']);
  });

  test('more than 12 ports on a device tall enough take two rows, odd over even', () => {
    const { nodes } = gen([dev('Switch', 9, 2, { ports: 24, portLabel: 'Gi0/{n}' })]);
    const y = byLabel(nodes, 'Switch').position[1];
    expect(byLabel(nodes, 'Gi0/1').position[1]).toBe(y - 10);
    expect(byLabel(nodes, 'Gi0/2').position[1]).toBe(y + 10);
    expect(byLabel(nodes, 'Gi0/2').position[0]).toBe(byLabel(nodes, 'Gi0/1').position[0]);
    expect(byLabel(nodes, 'Gi0/3').position[0] - byLabel(nodes, 'Gi0/1').position[0]).toBe(24);
  });

  test('12 ports, the most one row takes, stay in one row even on a tall device', () => {
    const { nodes } = gen([dev('Switch', 9, 2, { ports: 12 })]);
    const y = byLabel(nodes, 'Switch').position[1];
    expect(nodes.slice(1).every((n) => n.position[1] === y)).toBe(true);
  });

  test('a 1U device too short for two rows keeps one', () => {
    const { nodes } = gen([dev('Switch', 9, 1, { ports: 24 })]);
    const y = byLabel(nodes, 'Switch').position[1];
    expect(nodes.slice(1).every((n) => n.position[1] === y)).toBe(true);
  });

  test('labels and queries fill {device}, {n} and {label}; the device itself then has no query', () => {
    const { nodes } = gen(
      [dev('SW1', 9, 1, { ports: 2, portLabel: '{device} p{n}', statusQuery: 'up {device} {n} {label}' })],
      { statusColoring: true }
    );
    expect(nodes.slice(1).map((n) => [n.label, n.statusQuery])).toEqual([
      ['SW1 p1', 'up SW1 1 SW1 p1'],
      ['SW1 p2', 'up SW1 2 SW1 p2'],
    ]);
    expect(nodes[0]).not.toHaveProperty('statusQuery');
    expect(nodes[0]).not.toHaveProperty('statusValueMappings');
    expect(nodes[1].statusValueMappings![1]).toEqual({ value: 1, color: PORT_STATUS_UP_COLOR });
  });
});

test('a device without ports reads its own status query, filled with {device}', () => {
  const { nodes } = gen([dev('SRV-1', 1, 2, { statusQuery: 'STATUS {device}' })], { statusColoring: true });
  expect(nodes[0].statusQuery).toBe('STATUS SRV-1');
  expect(nodes[0].nodeStatusColorTarget).toBe('background');
  // Status colors only go on nodes with a query.
  expect(gen([dev('Blank', 1, 1)], { statusColoring: true }).nodes[0]).not.toHaveProperty('statusValueMappings');
});

describe('U numbers', () => {
  test('one per U down the left, small and see-through, in a color that reads on the map', () => {
    const { nodes } = gen([dev('A', 1, 1)], { uMarkers: true });
    const markers = nodes.filter((n) => /^U\d+$/.test(n.label!));
    expect(markers.map((m) => m.label)).toEqual(Array.from({ length: 12 }, (_, i) => `U${i + 1}`));
    expect(byLabel(nodes, 'U1').position).toEqual([100 - MARKER_OFFSET, 330]);
    expect(byLabel(nodes, 'U12').position).toEqual([100 - MARKER_OFFSET, 110]);
    for (const m of markers) {
      expect(m.fontSize).toBe(MARKER_FONT);
      expect(m.colors).toEqual({ ...colors, font: '#999999', background: 'transparent', border: 'transparent' });
    }
  });

  test('every Nth U, from U1', () => {
    const { nodes } = gen([dev('A', 1, 1)], { uMarkers: true, uMarkerStep: 5 });
    expect(nodes.filter((n) => /^U\d+$/.test(n.label!)).map((m) => m.label)).toEqual(['U1', 'U6', 'U11']);
  });

  test('they follow top-down numbering', () => {
    const { nodes } = gen([dev('A', 1, 1)], { uMarkers: true, numbering: 'top-down' });
    expect(byLabel(nodes, 'U1').position[1]).toBe(110);
  });
});

describe('the frame', () => {
  test('a solid fixed zone round the rack and its 0U rail, with room for its label', () => {
    const { zone } = gen([dev('A', 1, 1), dev('PDU', 1, 0)], { frame: true, title: ' Rack A1 ' });
    const header = zoneLabelLine(12, false);
    expect(zone).toEqual({
      id: expect.any(String),
      label: 'Rack A1',
      area: {
        x: 100 - FRAME_PAD,
        y: 100 - FRAME_PAD - header,
        // Rack, gap, the 26 px strip ('PDU' is 18 px, plus 4 each side), padding each side.
        width: 160 + LANE_GAP + 26 + 2 * FRAME_PAD,
        height: 240 + 2 * FRAME_PAD + header,
      },
      style: { line: 'solid' },
    });
  });

  test('untitled, it is called Rack; off, there is no zone', () => {
    expect(gen([dev('A', 1, 1)], { frame: true }).zone!.label).toBe('Rack');
    expect(gen([dev('A', 1, 1)]).zone).toBeUndefined();
  });
});

test('with grid snapping on, the rack’s corner snaps and the U pitch stays exact', () => {
  const { nodes } = gen([dev('Bottom', 1, 1), dev('Next', 2, 1)], { originX: 103, originY: 97, gridSize: 10 });
  // nearestMultiple rounds up, as a dragged node does: 103 -> 110, 97 -> 100.
  expect(byLabel(nodes, 'Bottom').position).toEqual([190, 330]);
  expect(byLabel(nodes, 'Next').position).toEqual([190, 310]);
});

test('nodes come device by device, each followed by its ports, then the U numbers', () => {
  const { nodes } = gen([dev('B', 2, 1, { ports: 2 }), dev('A', 1, 1)], { uMarkers: true, uMarkerStep: 6 });
  expect(nodes.map((n) => n.label)).toEqual(['B', '1', '2', 'A', 'U1', 'U7']);
});

test('every node is a plain node with its own colors and id', () => {
  const { nodes } = gen([dev('SW', 2, 1, { ports: 3 }), dev('PDU', 1, 0)], { uMarkers: true });
  expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
  for (const n of nodes) {
    expect(n.isConnection).toBe(false);
    expect(n.colors).not.toBe(colors);
  }
});

describe('settings it cannot use are reported for their field, and nothing is made', () => {
  const fields = (devices: RackDevice[], extra: Partial<RackElevationOptions> = {}) =>
    validateRackElevation(base(devices, extra)).map((i) => i.field);
  const ok = [dev('A', 1, 1)];

  test.each([
    [{ rackUnits: 0 }, 'rackUnits'],
    [{ rackUnits: 101 }, 'rackUnits'],
    [{ rackUnits: 4.5 }, 'rackUnits'],
    [{ uPx: 11 }, 'uPx'],
    [{ uPx: NaN }, 'uPx'],
    [{ rackWidth: 10 }, 'rackWidth'],
    [{ portHSpacing: 0 }, 'portHSpacing'],
    [{ portVSpacing: -1 }, 'portVSpacing'],
    [{ originX: NaN }, 'originX'],
    [{ originY: NaN }, 'originY'],
    [{ uMarkers: true, uMarkerStep: 0 }, 'uMarkerStep'],
  ] as Array<[Partial<RackElevationOptions>, string]>)('%j -> %s', (extra, field) => {
    expect(fields(ok, extra)).toEqual([field]);
    expect(() => generateRackElevation(base(ok, extra), theme)).toThrow(GeneratorError);
  });

  test('a 1U slot must fit a label: the least height of 1U follows the font size', () => {
    expect(fields(ok, { uPx: 12 })).toEqual([]);
    expect(fields(ok, { uPx: 15, fontSize: 14 })).toEqual(['uPx']);
  });

  test('no devices', () => {
    expect(fields([])).toEqual(['devices']);
  });

  test.each([
    [dev(' ', 1, 1), 'devices.0.label'],
    [dev('A', 0, 1), 'devices.0.u'],
    [dev('A', 1.5, 1), 'devices.0.u'],
    [dev('A', 1, 13), 'devices.0.height'],
    [dev('A', 1, -1), 'devices.0.height'],
    [dev('A', 1, 1.5), 'devices.0.height'],
    [dev('A', 1, 1, { ports: 2.5 }), 'devices.0.ports'],
    [dev('A', 1, 1, { ports: 2, portLabel: 'eth0' }), 'devices.0.portLabel'],
  ])('%j -> %s', (d, field) => {
    expect(fields([d])).toEqual([field]);
  });

  // Add device and the example rows give a new device a blank port pattern;
  // blank means the default {n}, as when the ports are made, so it is valid.
  test.each(['', '  '])('a blank port pattern %j is the default {n}, not an error', (portLabel) => {
    expect(fields([dev('A', 1, 1, { ports: 4, portLabel })])).toEqual([]);
  });

  test('a device that runs past the top of the rack says so', () => {
    expect(validateRackElevation(base([dev('Switch', 11, 2), dev('Big', 12, 2)]))).toEqual([
      { field: 'devices.1.u', message: 'At U12, 2U high, Big goes past the top of a 12U rack.' },
    ]);
  });

  test('two devices in one U: the later one is reported, naming the other', () => {
    expect(validateRackElevation(base([dev('Switch', 10, 2), dev('Router', 11, 1)]))).toEqual([
      { field: 'devices.1.u', message: 'Router overlaps Switch at U11.' },
    ]);
    // Neighbours and 0U devices never overlap.
    expect(fields([dev('Switch', 10, 2), dev('Router', 9, 1), dev('PDU', 10, 0), dev('PDU-B', 10, 0)])).toEqual([]);
  });

  test('a 0U device needs no U', () => {
    expect(fields([dev('PDU', NaN, 0)])).toEqual([]);
  });

  test('more than 1000 nodes in all', () => {
    const many = Array.from({ length: 11 }, (_, i) => dev(`S${i}`, i + 1, 1, { ports: 95 }));
    expect(fields(many)).toEqual(['devices']);
  });

  test('every issue is reported at once', () => {
    expect(fields([dev('', 1, 1), dev('B', 1, 1)], { rackWidth: 0 })).toEqual([
      'rackWidth',
      'devices.0.label',
      'devices.1.u',
    ]);
  });
});
