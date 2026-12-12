import { addViaToLink, finitePosition, generateBasicLink, generateBasicNode } from 'utils';
import { Node } from 'types';
import { DEFAULT_SCALE, lastPlacedNode, newLinkEnds, newNodePosition, nextNodeLabel } from './newItemDefaults';
import { getData, theme } from '../testData';

const node = (label: string, position: [number, number]) => generateBasicNode(label, position, theme);
const panel = () => getData(theme).settings.panel; // 600 x 600 view, no offset, no zoom
const dist = (a: Node | [number, number], b: Node | [number, number]) => {
  const [p, q] = [Array.isArray(a) ? a : a.position, Array.isArray(b) ? b : b.position];
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
};
/** How close point p comes to the segment from a to b. */
const toSegment = (p: [number, number], a: [number, number], b: [number, number]) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};

test('the default scale is the demos’ five steps', () => {
  expect(DEFAULT_SCALE.map((t) => t.percent)).toEqual([0, 40, 60, 80, 95]);
});

describe('nextNodeLabel', () => {
  test('counts on from the nodes already there', () => {
    expect(nextNodeLabel([node('Node A', [0, 0]), node('Node B', [0, 0])])).toBe('Node 3');
    expect(nextNodeLabel([])).toBe('Node 1');
  });

  test('skips a label another node already has', () => {
    expect(nextNodeLabel([node('Node A', [0, 0]), node('Node 3', [0, 0]), node('Node 4', [0, 0])])).toBe('Node 5');
  });
});

test('lastPlacedNode skips connection (VIA) nodes', () => {
  const via = { ...node('VIA', [0, 0]), isConnection: true };
  expect(lastPlacedNode([node('A', [0, 0]), node('B', [0, 0]), via])!.label).toBe('B');
  expect(lastPlacedNode([via])!.label).toBe('VIA');
  expect(lastPlacedNode([])).toBeUndefined();
});

describe('newNodePosition', () => {
  test('goes one step from the source, on the side with the most room', () => {
    const [a, b] = [node('Node A', [200, 300]), node('Node B', [400, 300])];
    // Right of B is furthest from A.
    expect(newNodePosition([a, b], b, panel())).toEqual([500, 300]);
  });

  test('successive nodes placed from the same source spread round it, clear of each other', () => {
    const [a, b] = [node('Node A', [200, 300]), node('Node B', [400, 300])];
    const nodes = [a, b];
    for (let k = 0; k < 4; k++) {
      nodes.push(node(`Node ${k + 3}`, newNodePosition(nodes, b, panel())));
    }
    const added = nodes.slice(2);
    for (const n of added) {
      expect(dist(n, b)).toBeCloseTo(100, 0);
      for (const other of nodes.filter((o) => o !== n)) {
        expect(dist(n, other)).toBeGreaterThanOrEqual(60);
      }
      // The line back to the source passes no other node.
      for (const other of nodes.filter((o) => o !== n && o !== b)) {
        expect(toSegment(other.position, b.position, n.position)).toBeGreaterThanOrEqual(60);
      }
    }
    // Not a column: the four new nodes sit in four different directions.
    const directions = new Set(
      added.map((n) => Math.round((Math.atan2(n.position[1] - 300, n.position[0] - 400) * 4) / Math.PI))
    );
    expect(directions.size).toBe(4);
  });

  test('never lands where its line to the source would cross another node', () => {
    const from = node('From', [300, 300]);
    // Nodes further out on the right and below block those two lines.
    const blockers = [node('R', [420, 300]), node('D', [300, 420])];
    const spot = newNodePosition([from, ...blockers], from, panel());
    for (const b of blockers) {
      expect(toSegment(b.position, from.position, spot)).toBeGreaterThanOrEqual(60);
    }
  });

  test('with no clear spot round the source it goes to the middle of the view, not onto a crowded one', () => {
    const from = node('From', [200, 300]);
    // Eight nodes in a ring 100 px out, between the eight directions tried:
    // every spot one step out is under 60 px from two of them, and every line
    // further out passes within 60 px of one.
    const ring = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
      const rad = ((22.5 + 45 * k) * Math.PI) / 180;
      return node(`R${k}`, [200 + Math.round(Math.cos(rad) * 100), 300 + Math.round(Math.sin(rad) * 100)]);
    });
    expect(newNodePosition([from, ...ring], from, panel())).toEqual([300, 300]);
  });

  test('stays inside a view that is panned and zoomed', () => {
    const p = { ...panel(), offset: { x: -1000, y: 0 }, zoomScale: -2 }; // view centre x 1300, about 417 px wide
    const from = node('Far', [1300, 300]);
    const [x, y] = newNodePosition([from], from, p);
    expect(Math.abs(x - 1300)).toBeLessThanOrEqual((600 * Math.pow(1.2, -2)) / 2);
    expect(Math.abs(y - 300)).toBeLessThanOrEqual((600 * Math.pow(1.2, -2)) / 2);
  });

  test('snaps to the grid when grid snapping is on', () => {
    const p = { ...panel(), grid: { enabled: true, size: 25, guidesEnabled: false } };
    const from = node('Off grid', [203, 297]);
    const [x, y] = newNodePosition([from], from, p);
    expect([x % 25, y % 25]).toEqual([0, 0]);
  });

  test('the first node of a map goes to the middle of the view, as before', () => {
    expect(newNodePosition([], undefined, panel())).toEqual([300, 300]);
  });
});

describe('newLinkEnds', () => {
  const [a, b, c] = [node('A', [0, 0]), node('B', [100, 0]), node('C', [200, 0])];
  const ab = generateBasicLink([a, b]);

  test('goes from the last node to the nearest node it is not linked to', () => {
    expect(newLinkEnds([a, b, c], [ab])!.map((n) => n.label)).toEqual(['C', 'B']);
  });

  test('starts from the selected node, and passes over a node behind another', () => {
    const far = node('Far', [0, 300]);
    // B is linked already and C sits right behind it, so Far.
    expect(newLinkEnds([a, b, c, far], [ab], a.id)!.map((n) => n.label)).toEqual(['A', 'Far']);
  });

  test('skips a node whose line would pass through another node', () => {
    const from = node('From', [0, 0]);
    const middle = node('Middle', [150, 10]);
    const behind = node('Behind', [300, 0]); // nearer than Clear, but the line passes Middle
    const clear = node('Clear', [0, 400]);
    const linkedToMiddle = generateBasicLink([from, middle]);
    expect(newLinkEnds([from, middle, behind, clear], [linkedToMiddle], from.id)!.map((n) => n.label)).toEqual([
      'From',
      'Clear',
    ]);
  });

  test('adds a parallel link when the node already links to every other node', () => {
    expect(newLinkEnds([a, b], [ab], a.id)!.map((n) => n.label)).toEqual(['A', 'B']);
  });

  test('with no selection it starts from the last node that is not a connection (VIA) node', () => {
    const via = { ...node('VIA', [200, 100]), isConnection: true };
    expect(newLinkEnds([a, b, c, via], [ab])![0].label).toBe('C');
  });

  test('a selection that no longer exists falls back to the last node', () => {
    expect(newLinkEnds([a, b, c], [], 'deleted')!.map((n) => n.label)).toEqual(['C', 'B']);
  });

  // A connection (VIA) node takes one link in and one link out.
  describe('connection nodes', () => {
    const via = (position: [number, number]) => ({ ...node('VIA', position), isConnection: true });

    test('one that already has its incoming link is not picked as the end', () => {
      const v = via([0, -80]);
      const cv = generateBasicLink([c, v]); // C -> VIA
      // VIA is nearest to A, but already has its one link in: C instead.
      expect(newLinkEnds([a, v, c], [cv], a.id)!.map((n) => n.label)).toEqual(['A', 'C']);
    });

    test('one that already has its outgoing link does not start the link; the nearest node that can does', () => {
      const v = via([100, 100]);
      const vc = generateBasicLink([v, c]); // VIA -> C
      const [from, to] = newLinkEnds([a, b, c, v], [vc], v.id)!;
      expect(from.label).not.toBe('VIA');
      expect(to).toBeDefined();
    });

    test('a free connection node is still used', () => {
      const v = via([100, 0]);
      expect(newLinkEnds([a, v], [], a.id)!.map((n) => n.label)).toEqual(['A', 'VIA']);
    });

    // A VIA inserted on a link is appended as the last node and already has
    // its one link in and one link out. A third segment would break the chain
    // the tooltip follows to the far end, so it is never an end of a new link,
    // whether it is selected or not.
    test.each([
      ['with no selection', false],
      ['when the VIA is selected', true],
    ])('a VIA inserted with addViaToLink is neither end of a new link, %s', (_, selectVia) => {
      const [p, q, r] = [node('P', [0, 0]), node('Q', [300, 0]), node('R', [150, 200])];
      const pq = generateBasicLink([p, q]);
      const wm = addViaToLink({ ...getData(theme), nodes: [p, q, r], links: [pq] }, pq.id, theme);
      const v = wm.nodes[wm.nodes.length - 1];
      expect(v.isConnection).toBe(true);
      const ends = newLinkEnds(wm.nodes, wm.links, selectVia ? v.id : undefined)!;
      expect(ends.map((n) => n.id)).not.toContain(v.id);
    });

    test('with no allowed pair there is nothing to add', () => {
      const v1 = { ...via([0, 0]), label: 'VIA 1' };
      const v2 = { ...via([100, 0]), label: 'VIA 2' };
      const both = [generateBasicLink([v1, v2]), generateBasicLink([v2, v1])];
      expect(newLinkEnds([v1, v2], both)).toBeUndefined();
    });
  });

  test('never a self-link: with fewer than two nodes there is nothing to link', () => {
    expect(newLinkEnds([a], [])).toBeUndefined();
    expect(newLinkEnds([], [])).toBeUndefined();
  });
});

// A saved node position that can't be read stays as saved (#339, #654), and
// the panel draws the node at its finite copy (finitePosition). New nodes and
// links read it the same way, and never write over the saved value.
describe('a node whose saved position is null, missing or not a number', () => {
  const saved = (label: string, position: unknown) => ({ ...node(label, [0, 0]), position }) as unknown as Node;
  const drawn = (n: Node) => node(n.label ?? '', finitePosition(n.position));
  const positions: Array<[string, unknown]> = [
    ['null', null],
    ['missing', undefined],
    ['[NaN, 300]', [NaN, 300]],
  ];

  test.each(positions)(
    'a new node placed from a node at %s goes where it would from that node as drawn',
    (_, position) => {
      const from = saved('Node A', position);
      const b = node('Node B', [400, 300]);
      const spot = newNodePosition([from, b], from, panel());
      const asDrawn = drawn(from);
      expect(spot).toEqual(newNodePosition([asDrawn, b], asDrawn, panel()));
      expect(dist(spot, finitePosition(position))).toBeCloseTo(100, 0);
      expect(from.position).toBe(position);
    }
  );

  test.each(positions)('a new node keeps clear of another node at %s as drawn', (_, position) => {
    const a = node('Node A', [100, 100]);
    const other = saved('Node S', position);
    expect(newNodePosition([other, a], a, panel())).toEqual(newNodePosition([drawn(other), a], a, panel()));
    expect(other.position).toBe(position);
  });

  test.each(positions)('a new link reads a node at %s as drawn, at either end', (_, position) => {
    const c = node('Node C', [300, 450]);
    for (const nodes of [
      [saved('Node A', position), node('Node B', [400, 300]), c],
      [node('Node A', [200, 300]), node('Node B', [400, 300]), saved('Node C', position)],
    ]) {
      const asDrawn = nodes.map(drawn);
      expect(newLinkEnds(nodes, [])!.map((n) => n.label)).toEqual(newLinkEnds(asDrawn, [])!.map((n) => n.label));
    }
  });
});
