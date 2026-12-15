// Minimum Label Size does not undo what the clearance step achieved (#722),
// on any saved map: the maps of the upgrade corpus and every weathermap panel
// of the demo dashboards. The labels are cleared first, at their own sizes,
// exactly as with the option off (labelClearance.ts); then they grow from
// where that left them (labelGrowth.ts). So each map is drawn twice, as a
// viewer sees it, with the corpus data: with the option off, and with it
// forced on. The label problems of both drawings are read from the markup by
// the detector the clearance step is held to (src/test/labelBoxes.ts), with
// no slack: a label under a node or its icon, on another label, or with the
// line or an arrowhead of another link through it (for a pill, a line that
// runs along it). What the detector calls clipped is left out: it reads that
// against the map's Viewbox, and a label may grow into the panel's margin
// round it, which is shown (the Minimum Label Size tests hold the labels to
// the part of the map the panel shows: overlapsAndClips, labelGeometry.ts).
//
// Every problem the drawing has with the option on it has with it off, and
// no value or port label is the worse for it (worseOff, the clearance step's
// own rule, on the detector's px).
//
// Drawn in two ways, so the labels have both little to grow by and a lot:
// the new-map default (9 px) in a small panel, and the most the editor
// allows (16 px) in the panel the other sweeps use.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import {
  labelBoxes,
  labelProblems,
  mapSvg,
  measureTextLikeABrowser,
  PortLabelLine,
  portLabelLines,
} from './test/labelBoxes';
import { portLabelStacks } from './test/portLabelOrder';
import { Trouble, worseOff } from './labelClearance';
import { MIN_LABEL_SIZE_MAX, NEW_MAP_MIN_LABEL_SIZE } from './labelFloor';

jest.setTimeout(240000);
measureTextLikeABrowser();

type Json = any;
const DARK = createTheme({ colors: { mode: 'dark' } });

const WAYS = [
  { name: `${NEW_MAP_MIN_LABEL_SIZE} px in a 600 x 420 panel`, min: NEW_MAP_MIN_LABEL_SIZE, width: 600, height: 420 },
  { name: `${MIN_LABEL_SIZE_MAX} px in a 1000 x 700 panel`, min: MIN_LABEL_SIZE_MAX, width: 1000, height: 700 },
];

interface Drawing {
  // every problem, by the detector's key
  problems: Map<string, number>;
  // the value and port labels that have one: how much of each is under a
  // node or another label, and how much a line or arrowhead of another
  // link crosses it
  trouble: Map<string, Trouble>;
  // the font size of every label drawn, by the detector's key
  sizes: Map<string, number>;
  // every port label as it stands to the links
  ports: PortLabelLine[];
  // the port labels stacked beside links side by side, out of the order of their lines (portLabelOrder.ts)
  outOfOrder: string[];
}

const fontOf = (el: Element | null | undefined) => parseFloat(el?.getAttribute('font-size') ?? '') || 0;

// A map drawn with Minimum Label Size at `min` screen px, or off (undefined).
const drawn = async (panel: Json, min: number | undefined, width: number, height: number): Promise<Drawing> => {
  const options = JSON.parse(JSON.stringify(corpusOptions(panel)));
  const sizing = options.weathermap?.settings?.fontSizing;
  if (sizing && typeof sizing === 'object') {
    if (min === undefined) {
      delete sizing.minOnScreen;
    } else {
      sizing.minOnScreen = min;
    }
  }
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(
      <ThemeContext.Provider value={DARK}>
        <WeathermapPanel {...savedMapProps(options, width, height)} />
      </ThemeContext.Provider>
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = mapSvg(container);
    const out: Drawing = { problems: new Map(), trouble: new Map(), sizes: new Map(), ports: [], outOfOrder: [] };
    if (!svg) {
      return out;
    }
    out.ports = portLabelLines(svg);
    out.outOfOrder = portLabelStacks(svg)
      .filter((s) => !s.inOrder)
      .map((s) => `${s.labels.join(' and ')} at ${s.node}`);
    for (const p of labelProblems(svg)) {
      if (/ clipped$/.test(p.key)) {
        continue;
      }
      out.problems.set(p.key, p.px);
      const parts = p.key.split(' × ');
      parts.forEach((k, n) => {
        if (/^(value|port) /.test(k)) {
          const t = out.trouble.get(k) ?? { covered: 0, crossed: 0 };
          t[parts.length === 2 && parts[1 - n].startsWith('link ') ? 'crossed' : 'covered'] += p.px;
          out.trouble.set(k, t);
        }
      });
    }
    // The sizes, in the detector's order: value labels, port labels, nodes.
    const boxes = labelBoxes(svg);
    const values = Array.from(svg.querySelectorAll('g[data-testid="link-value-label"]')).filter((g) =>
      g.querySelector(':scope > rect')
    );
    const ports = Array.from(svg.querySelectorAll('text[dominant-baseline="auto"]')).filter(
      (t) => (t.textContent ?? '').trim() !== ''
    );
    const fonts = [...values.map((g) => fontOf(g.querySelector('text'))), ...ports.map((t) => fontOf(t))];
    boxes.filter((b) => b.kind === 'value' || b.kind === 'port').forEach((b, k) => out.sizes.set(b.key, fonts[k] ?? 0));
    return out;
  } finally {
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

describe.each(WAYS)('Minimum Label Size leaves no label worse off than the clearance step did: $name (#722)', (way) => {
  const totals = { maps: 0, off: 0, on: 0, added: 0, worse: 0, labels: 0, grown: 0, gain: 0 };

  test.each(savedMaps().map((m) => [m.name, m.panel] as const))('%s', async (_name, panel) => {
    const off = await drawn(panel, undefined, way.width, way.height);
    const on = await drawn(panel, way.min, way.width, way.height);
    // The same labels are drawn, under the same names.
    expect([...on.sizes.keys()]).toEqual([...off.sizes.keys()]);
    // No problem that the map does not have with the option off.
    const added = [...on.problems.keys()].filter((k) => !off.problems.has(k));
    // No link label worse off, by the clearance step's own rule.
    const clear = { covered: 0, crossed: 0 };
    const worse = [...on.trouble].filter(([k, now]) => worseOff(now, off.trouble.get(k) ?? clear)).map(([k]) => k);
    const grown = [...on.sizes].filter(([k, size]) => size > (off.sizes.get(k) ?? 0) + 1e-9).map(([k]) => k);
    totals.maps++;
    totals.off += off.trouble.size;
    totals.on += on.trouble.size;
    totals.added += added.length;
    totals.worse += worse.length;
    totals.labels += on.sizes.size;
    totals.grown += grown.length;
    // By how much, in all, in map units of font size.
    totals.gain += grown.reduce((sum, k) => sum + on.sizes.get(k)! - (off.sizes.get(k) ?? 0), 0);
    expect(added).toEqual([]);
    expect(worse).toEqual([]);
    // A port label is still read with its own link: the middle of its text
    // is nearer its own link's line than any other link's, and no value
    // label of another link has come between it and its line, unless that
    // is so with the option off.
    expect(on.ports.map((l) => l.key)).toEqual(off.ports.map((l) => l.key));
    const astray = on.ports.filter((l, k) => !(l.own < l.other) && off.ports[k].own < off.ports[k].other);
    expect(astray.map((l) => l.key)).toEqual([]);
    const cutOff = on.ports.filter((l, k) => l.between > 0.5 && !(off.ports[k].between > 0.5));
    expect(cutOff.map((l) => l.key)).toEqual([]);
    // And the port labels stacked beside links side by side are still in
    // the order of their lines, where they are with the option off.
    expect(on.outOfOrder.filter((stack) => !off.outOfOrder.includes(stack))).toEqual([]);
  });

  // Control: the option does grow labels on these maps, so the rule is
  // tested on something, and the maps do have labels the clearance step
  // could not clear, which must stay as they are.
  test('control: labels grow on the saved maps, and none of them into a problem', () => {
    if (process.env.LABEL_GROWTH_NO_WORSE_TOTALS) {
      require('fs').appendFileSync(
        process.env.LABEL_GROWTH_NO_WORSE_TOTALS,
        JSON.stringify({ way: way.name, ...totals, gain: Math.round(totals.gain) }) + '\n'
      );
    }
    expect(totals.maps).toBeGreaterThan(60);
    expect(totals.grown).toBeGreaterThan(200);
    expect(totals.off).toBeGreaterThan(0);
    expect(totals.on).toBeLessThanOrEqual(totals.off);
    expect(totals.added).toBe(0);
    expect(totals.worse).toBe(0);
  });
});
