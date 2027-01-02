// No link label is the worse for the clearance step (labelClearance.ts,
// #722), on any saved map: the maps of the upgrade corpus and every
// weathermap panel of the demo dashboards. Each map is drawn twice, as a
// viewer sees it, with the corpus data: with the step, and with a stand-in
// that leaves every label where it is laid out, which is how the panel drew
// it before. The label problems of both drawings are read from the markup by
// the same detector (src/test/labelBoxes.ts), with no slack. Every value or
// port label that has a problem with the step had one without it, and none
// is further under a node or another label, or has the greater problem in
// all, than without it (worseOff, the step's own rule, on the detector's px).
//
// The step moves a label to clear it; where that would leave another label
// with a problem it did not have (a pill takes the spot a port label had,
// and the port label has nowhere clear to go), the move is not kept.
//
// And a port label the step moves is still read with its own link: the
// middle of its text is nearer its own link's line than any other link's,
// and one lifted further off its line than it was laid out has no value
// label between it and the line (portLabelLines, read from the markup).
// Since the second look (#722, clearLabelsAgain) one such label may have its
// own link's value label between, never another link's: a label the second
// look itself moved there, having had a problem and no other clear spot.
// Without the second look none has, as before.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMapsAtOwnSizes } from './test/savedMaps';
import { labelProblems, mapSvg, measureTextLikeABrowser, PortLabelLine, portLabelLines } from './test/labelBoxes';
import { Trouble, worseOff } from './labelClearance';

const step = { on: true, again: true };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (labels: unknown[], ...rest: unknown[]) =>
      step.on ? actual.clearLabels(labels, ...rest) : labels.map(() => null),
    clearLabelsAgain: (labels: unknown[], ...rest: unknown[]) =>
      step.again ? actual.clearLabelsAgain(labels, ...rest) : labels.map(() => null),
  };
});

jest.setTimeout(240000);
measureTextLikeABrowser();

type Json = any;
const DARK = createTheme({ colors: { mode: 'dark' } });

// The value and port labels of the map that have a problem, by name: how
// much of each is under a node or another label (or cut off by the map's
// edge), and how much another link's line or arrowhead crosses it.
// And every port label as it stands to the links.
// `again` false: with the step, without its second look.
const troubled = async (
  panel: Json,
  on: boolean,
  again = true
): Promise<{ trouble: Map<string, Trouble>; ports: PortLabelLine[] }> => {
  step.on = on;
  step.again = again;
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
    const out = new Map<string, Trouble>();
    for (const p of svg ? labelProblems(svg) : []) {
      const parts = p.key.replace(/ clipped$/, '').split(' × ');
      parts.forEach((k, n) => {
        if (/^(value|port) /.test(k)) {
          const t = out.get(k) ?? { covered: 0, crossed: 0 };
          t[parts.length === 2 && parts[1 - n].startsWith('link ') ? 'crossed' : 'covered'] += p.px;
          out.set(k, t);
        }
      });
    }
    return { trouble: out, ports: svg ? portLabelLines(svg) : [] };
  } finally {
    cleanup();
    quiet.forEach((s) => s.mockRestore());
    step.on = true;
    step.again = true;
  }
};

describe('no link label is the worse for the clearance step (#722)', () => {
  const totals = { maps: 0, before: 0, after: 0, worse: 0, ports: 0, portsMoved: 0, portsLifted: 0, portsBeyondOwn: 0 };

  test.each(savedMapsAtOwnSizes().map((m) => [m.name, m.panel] as const))('%s', async (_name, panel) => {
    const laidOut = await troubled(panel, false);
    const cleared = await troubled(panel, true);
    const [before, after] = [laidOut.trouble, cleared.trouble];
    // The port labels the step moved, and how each stands to the links now.
    const where = (l: PortLabelLine) => l.corners.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' ');
    expect(cleared.ports.map((l) => l.key)).toEqual(laidOut.ports.map((l) => l.key));
    const movedPorts = cleared.ports.filter((l, k) => where(l) !== where(laidOut.ports[k]));
    const lifted = cleared.ports.filter((l, k) => l.own > laidOut.ports[k].own + 0.5);
    expect(movedPorts.filter((l) => !(l.own < l.other)).map((l) => l.key)).toEqual([]);
    expect(lifted.filter((l) => l.between > 0.5).map((l) => l.key)).toEqual([]);
    const beyondOwn = lifted.filter((l) => l.betweenOwn > 0.5);
    if (beyondOwn.length > 0) {
      // Beyond its own link's value label: only where the second look put it, from a spot with a problem.
      const first = await troubled(panel, true, false);
      const liftedFirst = first.ports.filter((l, k) => l.own > laidOut.ports[k].own + 0.5);
      expect(liftedFirst.filter((l) => Math.max(l.between, l.betweenOwn) > 0.5).map((l) => l.key)).toEqual([]);
      const firstAt = new Map(first.ports.map((l) => [l.key, where(l)]));
      expect(beyondOwn.filter((l) => firstAt.get(l.key) === where(l)).map((l) => l.key)).toEqual([]);
      expect(beyondOwn.filter((l) => !first.trouble.has(l.key) || after.has(l.key)).map((l) => l.key)).toEqual([]);
      totals.portsBeyondOwn += beyondOwn.length;
    }
    expect(movedPorts.filter((l) => l.between > 0.5).map((l) => l.key)).toEqual([]);
    totals.ports += cleared.ports.length;
    totals.portsMoved += movedPorts.length;
    totals.portsLifted += lifted.length;
    const clear = { covered: 0, crossed: 0 };
    const worse = [...after].filter(([k, now]) => worseOff(now, before.get(k) ?? clear)).map(([k]) => k);
    // The plain statement of it: the labels with a problem are a subset of those that had one.
    expect([...after.keys()].filter((k) => !before.has(k))).toEqual([]);
    totals.maps++;
    totals.before += before.size;
    totals.after += after.size;
    totals.worse += worse.length;
    expect(worse).toEqual([]);
  });

  // Control: the maps do have labels with problems, the step clears most of
  // them outside the one huge generated map, and leaves none worse off.
  test('control: labels with a problem on the saved maps, without the step and with it', () => {
    expect(totals.maps).toBeGreaterThan(60);
    expect(totals.before).toBeGreaterThan(500);
    expect(totals.after).toBeLessThan(totals.before);
    expect(totals.worse).toBe(0);
    // And port labels do move: the rule about them is tested on something.
    expect(totals.portsMoved).toBeGreaterThan(20);
    // Three labels are beyond their own link's value label, on two maps: "GigabitEthernet0/2"
    // on drag-arrange and its corpus copy, and "HundredGigE0/0/1" on the corpus copy.
    expect(totals.portsBeyondOwn).toBe(3);
    if (process.env.LABEL_NO_WORSE_TOTALS) {
      require('fs').writeFileSync(process.env.LABEL_NO_WORSE_TOTALS, JSON.stringify(totals) + '\n');
    }
  });
});
