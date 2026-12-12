import { getData, theme } from 'testData';
import { Link, Node, Weathermap } from 'types';
import { handleVersionedStateUpdates, normalizeWeathermap } from 'utils';
import { deepFreeze } from './test/deepFreeze';

// A link keeps a copy of each end node in link.nodes. A node edit puts a new
// node object in wm.nodes, so a copy can keep an old label, position or VIA
// flag, and maps saved since v1.5.14 carry such copies. The panel and the
// editor's forms read the map through normalizeWeathermap, so the rule is
// stated there: every end that names a node of the map IS that node.

// A map as Grafana hands it back after a save: a JSON round trip, so each
// link's copies are objects of their own and no longer the nodes themselves.
const saved = (): Weathermap => JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(theme), theme)));

const nodeById = (wm: Weathermap, id: string) => wm.nodes.find((n) => n.id === id);

// Each shape makes a link's saved copy differ from the node it names, and says
// how: the check below confirms the copy really is stale before normalizing.
const shapes: Array<[string, (wm: Weathermap) => void, (copy: Node, node: Node) => boolean]> = [
  ['a node renamed after its link was drawn', (wm) => (wm.nodes[0].label = 'SW-CORE'), (c, n) => c.label !== n.label],
  ['a node moved', (wm) => (wm.nodes[1].position = [987, 123]), (c, n) => c.position[0] !== n.position[0]],
  ['a node made a VIA', (wm) => (wm.nodes[1].isConnection = true), (c, n) => c.isConnection !== n.isConnection],
  [
    'a copy that kept only the id (hand-edited JSON)',
    (wm) => (wm.links[0].nodes = [{ id: wm.nodes[0].id } as Node, wm.links[0].nodes[1]]),
    (c, n) => c.label !== n.label,
  ],
  [
    'a null entry before the nodes (#581)',
    (wm) => {
      wm.nodes[0].label = 'SW-CORE';
      (wm.nodes as Array<Node | null>).unshift(null);
    },
    (c, n) => c.label !== n.label,
  ],
];

describe('normalizeWeathermap: each link end is the map node with its id', () => {
  test.each(shapes)('%s', (_, change, isStale) => {
    const wm = saved();
    change(wm);
    // Not vacuous: some end's saved copy differs from its node before.
    const stale = wm.links.flatMap((l) =>
      l.nodes.filter((c) => {
        const n = c && nodeById({ ...wm, nodes: wm.nodes.filter(Boolean) }, c.id);
        return n && isStale(c, n);
      })
    );
    expect(stale.length).toBeGreaterThan(0);

    // Frozen: normalizing must not write into the saved options.
    const out = normalizeWeathermap(deepFreeze(wm))!;
    let checked = 0;
    for (const link of out.links) {
      link.nodes.forEach((end) => {
        expect(end).toBe(nodeById(out, end.id));
        checked++;
      });
    }
    expect(checked).toBe(2 * out.links.length);
  });

  test('a renamed node: the link names it by its new label, the other end keeps its own', () => {
    const wm = saved();
    wm.nodes[0].label = 'SW-CORE';
    const [a, z] = normalizeWeathermap(wm)!.links[0].nodes;
    expect([a.label, z.label]).toEqual(['SW-CORE', 'Node B']);
  });

  // Controls: what has no node in the map, or is already in step, is left as
  // it is.
  test('an end whose node is not in the map keeps its copy', () => {
    const wm = saved();
    const ghost = { ...wm.links[0].nodes[1], id: 'not-in-the-map', label: 'GHOST' };
    wm.links[0].nodes = [wm.links[0].nodes[0], ghost];
    const [a, z] = normalizeWeathermap(wm)!.links[0].nodes;
    expect(a).toBe(wm.nodes[0]);
    expect(z).toBe(ghost);
  });

  // Two nodes with one id (hand-edited or merged JSON): the first is the
  // node, as the panel and the link editor look it up.
  test('of two nodes with the same id, the end is the first', () => {
    const wm = saved();
    wm.nodes.push({ ...wm.nodes[0], label: 'DUPLICATE', position: [999, 999] });
    const [a] = normalizeWeathermap(wm)!.links[0].nodes;
    expect(a).toBe(wm.nodes[0]);
    expect(a.label).toBe('Node A');
  });

  test('a link with no ends, or one end only (#392), keeps what it has', () => {
    const wm = saved();
    const partial: Link = { ...wm.links[0], id: 'partial', nodes: [wm.links[0].nodes[0]] as unknown as Link['nodes'] };
    const bare = { ...wm.links[0], id: 'bare', nodes: undefined } as unknown as Link;
    wm.links.push(partial, bare);
    const out = normalizeWeathermap(wm)!;
    expect(out.links.find((l) => l.id === 'partial')!.nodes).toEqual([wm.nodes[0]]);
    expect(out.links.find((l) => l.id === 'bare')!.nodes).toBeUndefined();
  });

  test('a map whose links already hold its nodes comes back with the same links', () => {
    const wm = saved();
    wm.links = wm.links.map((l) => ({ ...l, nodes: l.nodes.map((c) => nodeById(wm, c.id)!) as Link['nodes'] }));
    expect(normalizeWeathermap(wm)!.links).toBe(wm.links);
  });
});
