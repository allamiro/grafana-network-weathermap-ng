import { Anchor, Weathermap } from 'types';
import { generateBasicLink, generateBasicNode } from 'utils';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { autoOrigin, fillTemplate, newNodeColors, withoutItems } from './shared';

test('fillTemplate fills {n}, {label} and {device}, and leaves tokens it is not given', () => {
  expect(fillTemplate('{device} {label} #{n} {n}', { n: 3, label: 'Gi0/3', device: 'SW1' })).toBe('SW1 Gi0/3 #3 3');
  expect(fillTemplate('{device} {n}', { n: 1 })).toBe('{device} 1');
  // A device or label with a token-like name is put in as written, not filled again.
  expect(fillTemplate('{label}', { n: 1, label: 'port {n}' })).toBe('port {n}');
});

test('newNodeColors copies the first node’s colors, as Add Node does (#281)', () => {
  const wm = getData(theme);
  const colors = newNodeColors(wm.nodes, theme);
  expect(colors).toEqual(wm.nodes[0].colors);
  expect(colors).not.toBe(wm.nodes[0].colors);
});

describe('autoOrigin', () => {
  test('under the lowest node, lined up with the leftmost', () => {
    const wm = getData(theme);
    wm.nodes[0].position = [50, 300];
    wm.nodes[1].position = [400, 120];
    expect(autoOrigin(wm)).toEqual([50, 360]);
  });

  test('reads an unreadable saved position as the panel draws it, never throwing', () => {
    const wm = getData(theme);
    wm.nodes[0].position = null as unknown as [number, number];
    wm.nodes[1].position = [400, 120];
    expect(autoOrigin(wm)).toEqual([0, 180]);
  });

  test('a map with no nodes: the top left of the view', () => {
    const wm = getData(theme);
    wm.nodes = [];
    wm.settings.panel.offset = { x: 10, y: -20 };
    expect(autoOrigin(wm)).toEqual([30, 60]);
  });
});

describe('withoutItems', () => {
  const linked = (): Weathermap => {
    const wm = getData(theme);
    const extra = generateBasicNode('Port 1', [0, 400], theme);
    extra.id = 'port-1';
    wm.nodes.push(extra);
    const link = generateBasicLink([wm.nodes[0], extra]);
    link.id = 'to-port';
    link.sides.A.anchor = Anchor.Bottom;
    link.sides.Z.anchor = Anchor.Top;
    wm.nodes[0].anchors[Anchor.Bottom].numLinks = 1;
    extra.anchors[Anchor.Top].numLinks = 1;
    wm.links.push(link);
    wm.zones = [
      { id: 'rack', label: 'Rack', area: { x: 0, y: 0, width: 10, height: 10 } },
      { id: 'other', label: 'Other', nodes: ['port-1'] },
    ];
    return wm;
  };

  test('takes the nodes, their links and the zones given, and gives back the anchor slots', () => {
    const wm = deepFreeze(linked());
    const out = withoutItems(wm, ['port-1'], ['rack']);
    expect(out.nodes.map((n) => n.id)).toEqual(wm.nodes.slice(0, 2).map((n) => n.id));
    expect(out.links.map((l) => l.id)).toEqual(['nw-link-0']);
    expect(out.nodes[0].anchors[Anchor.Bottom].numLinks).toBe(0);
    // The other link's slot is untouched.
    expect(out.nodes[0].anchors[Anchor.Right].numLinks).toBe(1);
    expect(out.zones!.map((z) => z.id)).toEqual(['other']);
  });

  test('taking the last zone leaves a map with no zones, as one saved before zones has (#319)', () => {
    const wm = linked();
    wm.zones = [wm.zones![0]];
    expect(withoutItems(wm, [], ['rack'])).not.toHaveProperty('zones');
    // Taking no zones leaves the key as it was.
    expect(withoutItems(getData(theme), [])).not.toHaveProperty('zones');
  });

  test('a slot already at 0 (a drifted saved map) stays at 0', () => {
    const wm = linked();
    wm.nodes[0].anchors[Anchor.Bottom].numLinks = 0;
    expect(withoutItems(wm, ['port-1']).nodes[0].anchors[Anchor.Bottom].numLinks).toBe(0);
  });

  test('links with a missing end or side are read safely', () => {
    const wm = linked();
    (wm.links[1] as any).sides = undefined;
    wm.links.push({ ...wm.links[0], id: 'broken', nodes: undefined as any });
    const out = withoutItems(wm, ['port-1']);
    expect(out.links.map((l) => l.id)).toEqual(['nw-link-0', 'broken']);
  });
});
