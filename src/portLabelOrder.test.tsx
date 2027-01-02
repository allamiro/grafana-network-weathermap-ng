// Port labels stacked beside parallel links are in the order of their lines
// (#722), on every saved map: the maps of the upgrade corpus and every
// weathermap panel of the demo dashboards. On the WAN demos "Eth-Trunk2" was
// drawn above "Eth-Trunk1" while trunk 2 is the lower line, and that was
// only ever seen in a screenshot.
//
// Each map is drawn once, as a viewer sees it, with the corpus data and text
// measured as a browser measures it. src/test/portLabelOrder.ts reads from
// the markup every pair of port labels that are stacked at one node beside
// two links joining the same two nodes, and whether the pair is in the order
// of its lines, and for every port label how far it is from its own line
// and from the nearest other: a label in order but nearer the line beside
// its own, or with its own line through its text, still names the wrong
// line or none. The rule itself, at every angle, is tested in
// src/WeathermapPanel.portLabelOrder.test.tsx.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMapsAtOwnSizes } from './test/savedMaps';
import { mapSvg, measureTextLikeABrowser } from './test/labelBoxes';
import { PortLabelByLine, portLabelsByLine, PortLabelStack, portLabelStacks } from './test/portLabelOrder';

// Every saved map is drawn here, the 400-node generated one among them.
jest.setTimeout(120000);
measureTextLikeABrowser();

type Json = any;
const DARK = createTheme({ colors: { mode: 'dark' } });

// The stacked labels 1.8.9 already drew nearer another line than their own,
// in order all the same: links with waypoints, which bend beside the label.
const NEARER_ANOTHER_LINE: Record<string, string[]> = {
  'corpus/v1.6.9-polyline-links': ['port "Eth-Trunk2"'],
  'corpus/v1.6.9-polyline-offset': ['port "Te0/0/2"', 'port "Te0/0/3"'],
  'demo/wm-polyline-links.json': ['port "Eth-Trunk2"'],
  'demo/wm-polyline-offset.json': ['port "Te0/0/2"', 'port "Te0/0/3"'],
};

const drawnOf = async (panel: Json): Promise<{ stacks: PortLabelStack[]; byLine: PortLabelByLine[] }> => {
  // Many saved maps make the panel warn; that is the corpus suite's business.
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...savedMapProps(corpusOptions(panel), 1000, 700)} />
      </ThemeContext.Provider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = mapSvg(container);
    return svg ? { stacks: portLabelStacks(svg), byLine: portLabelsByLine(svg) } : { stacks: [], byLine: [] };
  } finally {
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

describe('port labels stacked beside parallel links are in the order of their lines (#722)', () => {
  const totals = { maps: 0, stacks: 0, mapsWithStacks: 0, labels: 0 };
  const stacked = new Map<string, number>();

  test.each(savedMapsAtOwnSizes().map((m) => [m.name, m.panel] as const))('%s', async (name, panel) => {
    const { stacks, byLine } = await drawnOf(panel);
    totals.maps++;
    totals.labels += byLine.length;
    totals.stacks += stacks.length;
    totals.mapsWithStacks += stacks.length > 0 ? 1 : 0;
    stacked.set(name, stacks.length);
    expect(
      stacks
        .filter((s) => !s.inOrder)
        .map(
          (s) =>
            `${s.labels[0]} and ${s.labels[1]} at ${s.node}: the second link's line is ${s.lines.toFixed(1)} px` +
            ` from the first's, its label ${s.texts.toFixed(1)} px from the first's`
        )
    ).toEqual([]);
    // A label of a stack is nearer its own line than any other.
    const stackedLabels = new Set(stacks.flatMap((s) => s.labels));
    expect(
      byLine
        .filter((l) => stackedLabels.has(l.key) && !(l.own < l.other))
        .map((l) => l.key)
        .filter((key) => !(NEARER_ANOTHER_LINE[name] ?? []).includes(key))
    ).toEqual([]);
    // And no port label at all has its own line through its text.
    expect(
      byLine
        .filter((l) => l.struck > 0.5)
        .map((l) => `${l.key}: its own line is ${l.struck.toFixed(1)} px into its text`)
    ).toEqual([]);
  });

  // Control: the saved maps do have such stacks, the WAN demos' trunks among them.
  test('control: the saved maps have stacked port labels beside parallel links', () => {
    expect(totals.maps).toBeGreaterThan(94);
    expect(totals.mapsWithStacks).toBeGreaterThan(30);
    expect(totals.stacks).toBeGreaterThan(50);
    expect(totals.labels).toBeGreaterThan(1000);
    expect(stacked.get('demo/wm-wan-utilization.json')).toBe(1);
    expect(stacked.get('demo/wm-parallel-lag.json')).toBe(3);
  });
});
