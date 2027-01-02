// The second look at the port labels (#722): a port label that still has a
// problem where the label layout leaves it is looked for once more, further
// than the first look goes, and takes a spot that is clear of everything or
// stays exactly where it is (clearPortLabels in WeathermapPanel.tsx,
// clearLabelsAgain in labelClearance.ts).
//
// Three demo labels were left on a line: "HundredGigE0/0/9" across the two
// trunk lines and "GigabitEthernet0/2" on a value label (in a browser, where
// text is wider, on the next link's line) on drag-arrange, and "eth1" on the
// next link's line on layer-visibility. Each is named here, on the demo
// dashboard and on the corpus copy of it; and every saved map is drawn with
// the second look and without it, to see that it moves nothing else.
//
// "Without it" is the panel with clearLabelsAgain giving no spot (`again.on`
// false): what was drawn before. Text is measured as a browser does, about
// 0.55 em a character (measureTextLikeABrowser);
// src/upgradeCorpus.portLabelWiderLook.test.tsx has the corpus's own measure.
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMapsAtOwnSizes } from './test/savedMaps';
import { labelBoxes, labelProblems, mapSvg, measureTextLikeABrowser, portLabelLines } from './test/labelBoxes';

// The second look, switched and counted; and the first (`step.on` false: no label is cleared at all).
const again = { on: true, calls: 0, looked: 0 };
const step = { on: true };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (labels: unknown[], ...rest: unknown[]) =>
      step.on ? actual.clearLabels(labels, ...rest) : labels.map(() => null),
    clearLabelsAgain: (labels: Array<{ fixed?: boolean }>, ...rest: unknown[]) => {
      again.calls++;
      again.looked += labels.filter((l) => !l.fixed).length;
      return again.on ? actual.clearLabelsAgain(labels, ...rest) : labels.map(() => null);
    },
  };
});
jest.setTimeout(240000);
measureTextLikeABrowser();

type Json = any;
const DARK = createTheme({ colors: { mode: 'dark' } });
const ALL = savedMapsAtOwnSizes();
const saved = (name: string) => {
  const map = ALL.find((m) => m.name === name);
  if (!map) {
    throw new Error(`no saved map ${name}`);
  }
  return map.panel;
};

// What a drawn map says of its link labels: where each is (its corners), the
// problems (labelProblems), and how each port label stands to the lines.
const read = (container: HTMLElement) => {
  const svg = mapSvg(container)!;
  const boxes = labelBoxes(svg).filter((b) => b.kind === 'value' || b.kind === 'port');
  return {
    spots: Object.fromEntries(
      boxes.map((b) => [b.key, b.corners.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')])
    ),
    problems: labelProblems(svg),
    lines: portLabelLines(svg),
  };
};
const mount = async (panel: Json) => {
  const view = render(
    <ThemeContext.Provider value={DARK}>
      <WeathermapPanel {...savedMapProps(corpusOptions(panel), 1000, 700)} />
    </ThemeContext.Provider>
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return view;
};
// A saved map as a viewer sees it, with the second look (`on`) or without.
const draw = async (panel: Json, on = true) => {
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  again.on = on;
  try {
    const { container } = await mount(panel);
    return mapSvg(container) ? read(container) : { spots: {}, problems: [], lines: [] };
  } finally {
    again.on = true;
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};
type Drawn = Awaited<ReturnType<typeof draw>>;
const movedBetween = (was: Drawn, now: Drawn) =>
  Object.keys(now.spots).filter((key) => now.spots[key] !== was.spots[key]);
// The problems a label is part of, as `other thing: px`.
const problemsOf = (drawn: Drawn, key: string) =>
  drawn.problems.filter((p) => p.key.split(' × ').includes(key)).map((p) => `${p.key}: ${p.px.toFixed(1)}`);
// The port labels with another link's line through them (`link "A–Z" × port "x"`), each once.
const onALine = (drawn: Drawn) => [
  ...new Set(drawn.problems.map((p) => /^link ".*" (?:#\d+ )?× (port ".*)$/.exec(p.key)?.[1]).filter(Boolean)),
];

afterEach(() => {
  again.on = true;
  step.on = true;
});

describe('the three demo port labels that were left on a line (#722)', () => {
  // Each map twice: without the second look (what was drawn before) and with it.
  const views = new Map<string, Promise<{ was: Drawn; now: Drawn }>>();
  const viewed = (name: string) => {
    if (!views.has(name)) {
      views.set(name, (async () => ({ was: await draw(saved(name), false), now: await draw(saved(name)) }))());
    }
    return views.get(name)!;
  };
  // A label that is by its own line: nearer it than any other link's, no other link's value label
  // between, and no further off it than a port label is ever lifted (4 em of an 8 px font, and beside).
  const byItsLine = (drawn: Drawn, key: string) => {
    const label = drawn.lines.find((l) => l.key === key)!;
    return [label.own < label.other, label.between, label.own < 4 * 8 + 16];
  };

  describe.each(['demo/wm-drag-arrange.json', 'corpus/v1.6.8-drag-arrange'])('%s', (name) => {
    test('"HundredGigE0/0/9" lay across the two trunk lines: it is clear of both, and of everything else', async () => {
      const { was, now } = await viewed(name);
      const key = 'port "HundredGigE0/0/9"';
      // Guard: without the second look both trunk lines run through it.
      expect(problemsOf(was, key).map((p) => p.replace(/: .*/, ''))).toEqual([
        `link "CORE-A–CORE-B" #2 × ${key}`,
        `link "CORE-A–CORE-B" × ${key}`,
      ]);
      expect(problemsOf(now, key)).toEqual([]);
      expect(now.spots[key]).not.toBe(was.spots[key]);
      expect(byItsLine(now, key)).toEqual([true, 0, true]);
    });

    test('"GigabitEthernet0/2" lay on its own link’s value label: it is clear, beyond that label, by its own line', async () => {
      const { was, now } = await viewed(name);
      const key = 'port "GigabitEthernet0/2"';
      expect(problemsOf(was, key)).toEqual([`${key} × value "749.0  Mb/s": 8.0`]);
      expect(problemsOf(now, key)).toEqual([]);
      expect(now.spots[key]).not.toBe(was.spots[key]);
      expect(byItsLine(now, key)).toEqual([true, 0, true]);
    });

    test('no other label of the map is drawn anywhere else, and none has a problem it had not', async () => {
      const { was, now } = await viewed(name);
      // "HundredGigE0/0/1" is on a value label with the corpus data's widths; on the dashboard it is clear.
      const lifted = was.problems.some((p) => p.key.includes('port "HundredGigE0/0/1"'));
      expect(lifted).toBe(name.startsWith('corpus/'));
      expect(movedBetween(was, now).sort()).toEqual(
        ['port "GigabitEthernet0/2"', ...(lifted ? ['port "HundredGigE0/0/1"'] : []), 'port "HundredGigE0/0/9"'].sort()
      );
      const before = new Map(was.problems.map((p) => [p.key, p.px]));
      expect(now.problems.filter((p) => !(p.px <= (before.get(p.key) ?? 0) + 0.01)).map((p) => p.key)).toEqual([]);
      expect(problemsOf(now, 'port "HundredGigE0/0/1"')).toEqual([]);
    });
  });

  // "HundredGigE0/0/1" on the dashboard: lifted off its line by its own two
  // value labels (#480), which lie along the slanted line under it. It has
  // no problem, and no value label moved from between it and its line: it
  // is not looked for, and stays where it is.
  test('demo/wm-drag-arrange.json: "HundredGigE0/0/1", lifted clear of its own value labels, stays where it is', async () => {
    const { was, now } = await viewed('demo/wm-drag-arrange.json');
    const key = 'port "HundredGigE0/0/1"';
    expect(problemsOf(was, key)).toEqual([]);
    expect(now.spots[key]).toBe(was.spots[key]);
    const label = now.lines.find((l) => l.key === key)!;
    // Guard: it is lifted (a label beside its line is about 10 px off it), with its own value label between.
    expect(label.own).toBeGreaterThan(20);
    expect(label.betweenOwn).toBeGreaterThan(0);
  });

  describe.each(['demo/wm-layer-visibility.json', 'corpus/v1.7.0-layer-visibility'])('%s', (name) => {
    test('the second "eth1" lay on the line of the link above: it is clear, between that line and its own', async () => {
      const { was, now } = await viewed(name);
      const key = 'port "eth1" #2';
      expect(problemsOf(was, key)).toEqual([`link "2–eth0" × ${key}: 4.0`]);
      expect(problemsOf(now, key)).toEqual([]);
      expect(movedBetween(was, now)).toEqual([key]);
      const [before, after] = [was, now].map((d) => d.lines.find((l) => l.key === key)!);
      // Nearer its own line than it was laid out (a Port Label Distance), and nearer it than the other.
      expect(after.own).toBeLessThan(before.own - 5);
      expect(after.own).toBeLessThan(after.other);
      expect(now.problems.length).toBe(was.problems.length - 1);
    });
  });
});

describe('every saved map, with the second look and without', () => {
  // The maps it changes, and nothing else: the two demos and their corpus copies.
  const CHANGED = [
    'corpus/v1.6.8-drag-arrange',
    'corpus/v1.7.0-layer-visibility',
    'demo/wm-drag-arrange.json',
    'demo/wm-layer-visibility.json',
  ];
  // Port labels with another link's line through them, on all the saved
  // maps: before ("HundredGigE0/0/9" and "eth1", each on a demo and on its
  // corpus copy), and now.
  const ON_A_LINE = { was: 4, now: 0 };

  test('it moves only port labels that had a problem, each to a spot with none; no map has more labels on a line, and all of them fewer', async () => {
    const changed: string[] = [];
    const wrong: string[] = [];
    const total = { was: 0, now: 0, ports: 0 };
    for (const map of ALL) {
      const [was, now] = [await draw(map.panel, false), await draw(map.panel)];
      const moved = movedBetween(was, now);
      if (moved.length > 0) {
        changed.push(map.name);
      }
      total.ports += Object.keys(now.spots).filter((key) => key.startsWith('port "')).length;
      // The same labels are drawn.
      if (Object.keys(now.spots).join('|') !== Object.keys(was.spots).join('|')) {
        wrong.push(`${map.name}: other labels are drawn`);
      }
      moved.forEach((key) => {
        if (!key.startsWith('port "')) {
          wrong.push(`${map.name}: ${key} moved, and is no port label`);
        }
        if (problemsOf(was, key).length === 0) {
          wrong.push(`${map.name}: ${key} moved, and had no problem`);
        }
        if (problemsOf(now, key).length > 0) {
          wrong.push(`${map.name}: ${key} moved to ${problemsOf(now, key).join(', ')}`);
        }
        const line = now.lines.find((l) => l.key === key);
        if (!line || !(line.own < line.other) || line.between > 0) {
          wrong.push(`${map.name}: ${key} is not by its own line (${JSON.stringify(line)})`);
        }
      });
      const before = new Map(was.problems.map((p) => [p.key, p.px]));
      now.problems
        .filter((p) => !(p.px <= (before.get(p.key) ?? 0) + 0.01))
        .forEach((p) => wrong.push(`${map.name}: ${p.key} ${p.px.toFixed(1)} px, was ${before.get(p.key) ?? 0}`));
      const [linesWas, linesNow] = [onALine(was).length, onALine(now).length];
      if (linesNow > linesWas) {
        wrong.push(`${map.name}: ${linesNow} port labels on a line, ${linesWas} before`);
      }
      total.was += linesWas;
      total.now += linesNow;
    }
    expect(wrong).toEqual([]);
    expect(changed).toEqual(CHANGED);
    // Guard: the saved maps have port labels, over a thousand.
    expect(total.ports).toBeGreaterThan(1000);
    expect({ was: total.was, now: total.now }).toEqual(ON_A_LINE);
    expect(total.now).toBeLessThan(total.was);
  });

  test('with no label cleared at all, the second look is not taken: the labels are as laid out', async () => {
    const panel = saved('demo/wm-drag-arrange.json');
    again.calls = again.looked = 0;
    step.on = false;
    const laidOut = await draw(panel);
    expect(again.calls).toBe(0);
    step.on = true;
    const now = await draw(panel);
    // Guard: with the step it is taken, once, and for a few labels only.
    expect(again.calls).toBe(1);
    expect(again.looked).toBeGreaterThan(0);
    expect(again.looked).toBeLessThan(Object.keys(now.spots).length);
    expect(movedBetween(laidOut, now).length).toBeGreaterThan(0);
  });
});

describe('while a node is dragged, the labels the second look moved keep their spots', () => {
  // mulberry32, as scripts/perf/large-map.js has it.
  const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const MOVED = ['port "GigabitEthernet0/2"', 'port "HundredGigE0/0/9"'];
  // The port label of each link of the demo, by the nodes it joins.
  const PORTS: Array<[string, string, string]> = [
    ['CORE-A', 'CORE-B', 'Eth-Trunk1'],
    ['CORE-A', 'CORE-B', 'Eth-Trunk2'],
    ['CORE-A', 'EDGE-1', 'HundredGigE0/0/1'],
    ['CORE-B', 'EDGE-2', 'HundredGigE0/0/2'],
    ['EDGE-1', 'SITE-ATL', 'GigabitEthernet0/1'],
    ['EDGE-1', 'SITE-DFW', 'GigabitEthernet0/2'],
    ['CORE-B', 'INET', 'HundredGigE0/0/9'],
  ];
  const NODES = ['CORE-A', 'CORE-B', 'EDGE-1', 'EDGE-2', 'SITE-ATL', 'SITE-DFW', 'SITE-NYC', 'INET'];

  // Twenty drags of the drag-arrange demo in the panel editor (a fixed
  // seed: the same twenty every time), each a node held and moved in four
  // steps. The labels are not cleared while it is held (heldLabelLayout):
  // every label of a link that does not move is drawn exactly where it was
  // before the drag at every step, the ones the second look moved among
  // them, and the second look is not taken again until the node is dropped.
  test('twenty drags, in steps: no label of a link that keeps still moves, and nothing is looked for until the drop', async () => {
    const editing = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
    const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    const rand = seeded(11);
    const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    const jumped: string[] = [];
    let held = 0;
    try {
      for (let n = 0; n < 20; n++) {
        const { container } = await mount(saved('demo/wm-drag-arrange.json'));
        const rest = read(container);
        // Guard: at rest the editor draws the two labels where a viewer sees them, clear.
        MOVED.forEach((key) => expect(problemsOf(rest, key)).toEqual([]));
        const name = NODES[int(0, NODES.length - 1)];
        const still = PORTS.filter(([a, z]) => a !== name && z !== name).map(([, , port]) => `port "${port}"`);
        const node = Array.from(container.querySelectorAll('text'))
          .find((t) => t.textContent === name)!
          .closest('g')!;
        const from = node.getAttribute('transform');
        again.calls = 0;
        fireEvent.mouseDown(node, { clientX: 0, clientY: 0, button: 0 });
        const to = [int(-60, 60), int(-60, 60)];
        for (let stepNo = 1; stepNo <= 4; stepNo++) {
          fireEvent.mouseMove(document, { clientX: (to[0] * stepNo) / 4, clientY: (to[1] * stepNo) / 4 });
          const now = read(container);
          still
            .filter((key) => now.spots[key] !== rest.spots[key])
            .forEach((key) => jumped.push(`drag ${n} of ${name}, step ${stepNo}: ${key}`));
          held += still.filter((key) => MOVED.includes(key)).length;
        }
        // Guard: the node did move, and no label was looked for while it was held.
        expect(node.getAttribute('transform')).not.toBe(from);
        expect(again.calls).toBe(0);
        fireEvent.mouseUp(document);
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });
        cleanup();
      }
    } finally {
      cleanup();
      quiet.forEach((s) => s.mockRestore());
      editing.mockRestore();
    }
    expect(jumped).toEqual([]);
    // Guard: the labels the second look moved were among the still ones, many times over.
    expect(held).toBeGreaterThan(40);
  });
});
