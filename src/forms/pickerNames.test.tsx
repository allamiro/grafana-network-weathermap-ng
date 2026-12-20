// The node and link pickers on a map with VIA points, parallel links and
// long names (#722). On the WAN demo the pieces of a link through a VIA read
// "EDGE-2 <> " and " <> SITE-NYC", the node picker had a blank row for the
// VIA, the two parallel trunks were both "CORE-A <> CORE-B", and long names
// were cut at the end, so two that start the same looked alike.
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { Link, Node, Weathermap } from 'types';
import { generateBasicLink, generateBasicNode } from 'utils';
import { getData, theme } from '../testData';
import { WeathermapBuilder } from './WeathermapBuilder';
import { emotionStyle } from '../test/renderSnapshot';
import { joinLinkName, linkPickerNames, MiddleCut, nodeEndName, nodePickerNames } from './pickerNames';

const LONG_1 = 'CORE-AGGREGATION-SWITCH-FRANKFURT-DC2-ROW14';
const LONG_2 = 'CORE-AGGREGATION-SWITCH-FRANKFURT-DC2-ROW15';

// The WAN demo's shapes: a parallel pair told apart by port labels, a link
// through an unlabelled VIA, an unlabelled node, and two long names.
const wanMap = () => {
  const wm = getData(theme);
  const node = (label: string, x: number) => generateBasicNode(label, [x, 100], theme);
  const [coreA, coreB, edge2, siteNyc, via, blank, long1, long2] = [
    node('CORE-A', 0),
    node('CORE-B', 50),
    node('EDGE-2', 100),
    node('SITE-NYC', 150),
    { ...node('', 125), isConnection: true } as Node,
    node('', 200),
    node(LONG_1, 250),
    node(LONG_2, 300),
  ];
  wm.nodes = [...wm.nodes, coreA, coreB, edge2, siteNyc, via, blank, long1, long2];
  const link = (a: Node, z: Node, portA?: string) => {
    const l = generateBasicLink([a, z]);
    if (portA) {
      l.sides.A.portLabel = portA;
    }
    return l;
  };
  const trunk1 = link(coreA, coreB, 'Eth-Trunk1');
  const trunk2 = link(coreA, coreB, 'Eth-Trunk2');
  wm.links = [...wm.links, trunk1, trunk2, link(edge2, via), link(via, siteNyc), link(long1, long2)];
  return { wm, ids: { via: via.id, blank: blank.id, trunk1: trunk1.id, trunk2: trunk2.id } };
};

const parts = (wm: Weathermap) => (l: Link) => ({
  ends: `${nodeEndName(wm.nodes.find((n) => n.id === l.nodes[0]?.id))} <> ${nodeEndName(
    wm.nodes.find((n) => n.id === l.nodes[1]?.id)
  )}`,
});

describe('nodePickerNames', () => {
  test('an unlabelled VIA is named by the nodes it joins, and any other unlabelled node "No label"', () => {
    const { wm, ids } = wanMap();
    const names = nodePickerNames(wm);
    expect(names.get(ids.via)).toBe('VIA (EDGE-2 <> SITE-NYC)');
    expect(names.get(ids.blank)).toBe('No label');
    expect(Array.from(names.values()).every((n) => n.trim() !== '')).toBe(true);
  });

  test('names that would repeat are numbered, in map order', () => {
    const wm = getData(theme);
    wm.nodes = [
      generateBasicNode('R1', [0, 0], theme),
      generateBasicNode('R1', [9, 0], theme),
      generateBasicNode('R2', [0, 9], theme),
    ];
    expect(Array.from(nodePickerNames(wm).values())).toEqual(['R1 #1', 'R1 #2', 'R2']);
  });
});

describe('linkPickerNames', () => {
  test('a VIA end is "VIA", and a parallel pair gets its port labels', () => {
    const { wm, ids } = wanMap();
    const names = linkPickerNames(wm.links, parts(wm));
    expect(names.get(ids.trunk1)).toBe('CORE-A <> CORE-B (Eth-Trunk1)');
    expect(names.get(ids.trunk2)).toBe('CORE-A <> CORE-B (Eth-Trunk2)');
    expect(Array.from(names.values())).toEqual(expect.arrayContaining(['EDGE-2 <> VIA', 'VIA <> SITE-NYC']));
    expect(new Set(names.values()).size).toBe(wm.links.length);
  });

  test('without port labels that differ, a number', () => {
    const { wm, ids } = wanMap();
    wm.links.find((l) => l.id === ids.trunk2)!.sides.A.portLabel = 'Eth-Trunk1';
    const names = linkPickerNames(wm.links, parts(wm));
    expect([names.get(ids.trunk1), names.get(ids.trunk2)]).toEqual(['CORE-A <> CORE-B (#1)', 'CORE-A <> CORE-B (#2)']);
  });

  test('a named link keeps its name first', () => {
    expect(joinLinkName({ name: 'VPN 1', ends: 'FW <> TGW' })).toBe('VPN 1 (FW <> TGW)');
    expect(joinLinkName({ name: 'VPN 1', ends: 'FW <> TGW' }, 'Eth-Trunk1')).toBe('VPN 1 (FW <> TGW, Eth-Trunk1)');
    expect(joinLinkName({ ends: 'FW <> TGW' })).toBe('FW <> TGW');
  });
});

describe('MiddleCut', () => {
  test('a long name keeps its end, and its title and text are the whole name', () => {
    const { container } = render(<MiddleCut text={LONG_1} />);
    const cut = container.firstElementChild!;
    expect(cut).toHaveAttribute('title', LONG_1);
    expect(cut.textContent).toBe(LONG_1);
    // The part that may be cut is the start; the end (where two long names
    // differ) is never cut.
    expect(cut.lastElementChild!.textContent).toBe('RT-DC2-ROW14');
  });

  // The menu grew to fit the longest name and ran past the screen's edge,
  // where the end of the name was lost: a cut name adds nothing to the
  // menu's width and fills the picker, and keeps the space where it is split.
  test('a cut name is as wide as the picker, not as its text', () => {
    const { container } = render(<MiddleCut text="CORE-A <> CORE-B (Eth-Trunk1)" />);
    const style = emotionStyle(container.firstElementChild!);
    expect([style.width, style['min-width'], style['max-width']]).toEqual(['0', '100%', '100%']);
    expect(style['white-space']).toBe('pre');
    expect(container.firstElementChild!.firstElementChild!.textContent).toBe('CORE-A <> CORE-B ');
  });

  test('a short name is shown whole', () => {
    const { container } = render(<MiddleCut text="CORE-A" />);
    expect(container.textContent).toBe('CORE-A');
    expect(container.querySelector('[title]')).toBeNull();
  });
});

type Props = StandardEditorProps<Weathermap, { placeholder: string }>;
const Host = ({ initial }: { initial: Weathermap }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: wm,
    onChange: setWm,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as Props;
  return <WeathermapBuilder {...props} />;
};

const optionsOf = async (pickerId: string) => {
  fireEvent.keyDown(document.getElementById(pickerId)!, { key: 'ArrowDown' });
  const options = await screen.findAllByRole('option');
  const texts = options.map((o) => o.textContent ?? '');
  const titles = options.map((o) => o.querySelector('[title]')?.getAttribute('title') ?? null);
  fireEvent.keyDown(document.getElementById(pickerId)!, { key: 'Escape' });
  return { texts, titles };
};

describe('in the editor', () => {
  test('every link in the link picker has a name of its own, with no blank end', async () => {
    render(<Host initial={wanMap().wm} />);
    const { texts } = await optionsOf('nwm-link-picker');
    expect(new Set(texts).size).toBe(texts.length);
    expect(texts.filter((t) => /^\s*<>|<>\s*$|<>\s*\(|undefined/.test(t))).toEqual([]);
    expect(texts).toEqual(expect.arrayContaining(['CORE-A <> CORE-B (Eth-Trunk1)', 'EDGE-2 <> VIA']));
  });

  test('the node picker has no blank row, and a long name carries the whole name as its title', async () => {
    render(<Host initial={wanMap().wm} />);
    const { texts, titles } = await optionsOf('nwm-node-picker');
    expect(texts.filter((t) => t.trim() === '')).toEqual([]);
    expect(texts).toEqual(expect.arrayContaining(['VIA (EDGE-2 <> SITE-NYC)', 'No label', LONG_1, LONG_2]));
    expect(titles).toEqual(expect.arrayContaining([LONG_1, LONG_2]));
  });

  test("Add Link moves focus to the new link's A Side picker", async () => {
    render(<Host initial={wanMap().wm} />);
    const add = screen.getByRole('button', { name: /Add Link/ });
    add.focus();
    fireEvent.click(add);
    await waitFor(() => expect(document.getElementById('nwm-link-side-A')).toHaveFocus());
  });
});
