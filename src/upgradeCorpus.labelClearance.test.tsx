// The clearance step for link labels (labelClearance.ts, #722) moves only
// labels that had a problem, and changes nothing else. Each corpus map is
// drawn twice, as the upgrade corpus draws it (viewed, 1000 x 700, with the
// corpus data): with the step, and with a stand-in that leaves every label
// where it is laid out, which is how the panel drew it before. Then:
//
// - a value or port label drawn somewhere else had a problem where it was (it
//   is named in a label problem of the drawing without the step), or it made
//   way for a label that moved onto it, or it is a port label beside a value
//   label that moved: a port label is placed clear of the value labels
//   (#480), so where one of those goes, it is placed anew;
// - every other element of the drawing is the same, attribute for attribute,
//   but for the ✕ and ! badges of a down or degraded link, which are placed
//   clear of the value labels and so follow them;
// - no element is added or removed.
//
// This is what the `labelsCleared` entries of CHANGES in
// src/test/upgradeCorpusSuite.tsx rest on: the corpus digests can only say
// that the same elements and text are drawn somewhere else. In the corpus
// project (it draws every corpus map twice more), beside the corpus (#559).
import fs from 'fs';
import path from 'path';
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { DataFrame, LoadingState, PanelProps } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { CorpusEntry, corpusFrames, normalizedMarkup, TIME_RANGE } from './test/upgradeCorpusHarness';
import { corpusOptions, replaceVariables } from './test/upgradeCorpusData';
import { labelBoxes, labelProblems, mapSvg, measureTextLikeABrowser, overlapDepth, Point } from './test/labelBoxes';

type Json = any;

// The step, or a stand-in that moves nothing.
const step = { on: true, moved: 0 };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabels: (labels: unknown[], ...rest: unknown[]) => {
      if (!step.on) {
        return labels.map(() => null);
      }
      const spots: unknown[] = actual.clearLabels(labels, ...rest);
      step.moved += spots.filter((s) => s !== null).length;
      return spots;
    },
  };
});

// Text measured as a browser does, so labels have their real widths.
measureTextLikeABrowser();

const DIR = path.join(__dirname, 'test', 'upgrade-corpus');
const manifest: CorpusEntry[] = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
const load = (entry: CorpusEntry): Json =>
  corpusOptions(JSON.parse(fs.readFileSync(path.join(DIR, entry.file), 'utf8')));

const panelProps = (options: Json, series: DataFrame[]) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series, timeRange: TIME_RANGE },
    timeRange: TIME_RANGE,
    timeZone: 'utc',
    options,
    fieldConfig: { defaults: {}, overrides: [] },
    width: 1000,
    height: 700,
    title: 'label clearance',
    transparent: false,
    renderCounter: 0,
    replaceVariables,
    onOptionsChange: jest.fn(),
    onFieldConfigChange: jest.fn(),
    onChangeTimeRange: jest.fn(),
    eventBus: { publish: jest.fn(), subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })), getStream: jest.fn() },
  }) as unknown as PanelProps<Json>;

// What an element of the drawing is part of, when the step may move it.
const BADGES = '[data-testid="link-down-marker"], [data-testid="link-degraded-marker"]';
const partOf = (el: Element): 'value' | 'port' | 'badge' | null => {
  if (el.closest('g[data-testid="link-value-label"]')) {
    return 'value';
  }
  const isPortText = (e: Element | null) =>
    e?.tagName.toLowerCase() === 'text' && e.getAttribute('dominant-baseline') === 'auto';
  if (isPortText(el) || (el.tagName.toLowerCase() === 'g' && Array.from(el.children).some(isPortText))) {
    return 'port';
  }
  return el.closest(BADGES) ? 'badge' : null;
};

interface Drawing {
  crashed: boolean;
  // every element in document order: its tag and attributes, its own text, and what it is part of
  elements: Array<{ tag: string; attrs: string; text: string; part: ReturnType<typeof partOf> }>;
  labels: Map<string, Point[]>;
  // the value and port labels with a problem
  troubled: Set<string>;
}

const drawn = async (options: Json, series: DataFrame[], on: boolean): Promise<Drawing> => {
  step.on = on;
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(<WeathermapPanel {...panelProps(options, series)} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = mapSvg(container);
    if (!svg) {
      return { crashed: false, elements: [], labels: new Map(), troubled: new Set() };
    }
    const labels = new Map(
      labelBoxes(svg)
        .filter((b) => b.kind === 'value' || b.kind === 'port')
        .map((b) => [b.key, b.corners])
    );
    const troubled = new Set(
      labelProblems(svg)
        .flatMap((p) => p.key.replace(/ clipped$/, '').split(' × '))
        .filter((k) => labels.has(k))
    );
    // Ids React and the map make differ from one drawing to the next: normalized, as the corpus does.
    const parts = [svg, ...Array.from(svg.querySelectorAll('*'))].map(partOf);
    const holder = document.createElement('div');
    holder.innerHTML = normalizedMarkup(svg);
    const elements = Array.from(holder.querySelectorAll('*')).map((el, k) => ({
      tag: el.tagName.toLowerCase(),
      attrs: Array.from(el.attributes)
        .map((a) => `${a.name}=${JSON.stringify(a.value)}`)
        .sort()
        .join(' '),
      text: Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent)
        .join(''),
      part: parts[k],
    }));
    return { crashed: false, elements, labels, troubled };
  } catch {
    return { crashed: true, elements: [], labels: new Map(), troubled: new Set() };
  } finally {
    quiet.forEach((s) => s.mockRestore());
    step.on = true;
    cleanup();
  }
};

// How far apart the boxes round two labels are (0 when they meet).
const apart = (a: Point[], b: Point[]) => {
  const span = (pts: Point[], axis: 'x' | 'y') => [
    Math.min(...pts.map((p) => p[axis])),
    Math.max(...pts.map((p) => p[axis])),
  ];
  const gap = (axis: 'x' | 'y') => {
    const [[a1, a2], [b1, b2]] = [span(a, axis), span(b, axis)];
    return Math.max(0, a1 - b2, b1 - a2);
  };
  return Math.hypot(gap('x'), gap('y'));
};
// A port label lifts up to 4 em off its line to clear a value label (#480): 4 em of the corpus's largest link font.
const BESIDE = 48;

const same = (a: Point[], b: Point[]) =>
  a.every((p, k) => Math.abs(p.x - b[k].x) < 0.01 && Math.abs(p.y - b[k].y) < 0.01);

jest.setTimeout(240000);

describe('the clearance step moves only labels that had a problem, and nothing else (#722)', () => {
  const totals = { maps: 0, moved: 0, madeWay: 0, followed: 0, badges: 0 };

  test.each(manifest.map((e) => [e.id, e] as const))('%s', async (_id, entry) => {
    const options = load(entry);
    const series = corpusFrames(options?.weathermap);
    const before = await drawn(options, series, false);
    step.moved = 0;
    const after = await drawn(options, series, true);
    expect(after.crashed).toBe(before.crashed);

    // The same labels, by name.
    expect([...after.labels.keys()]).toEqual([...before.labels.keys()]);
    const moved = [...before.labels.keys()].filter((k) => !same(before.labels.get(k)!, after.labels.get(k)!));
    // A label that moved had a problem, or made way for one that moved onto
    // it, or is a port label beside a value label that moved.
    const madeWay = (k: string) =>
      moved.some((other) => other !== k && overlapDepth(before.labels.get(k)!, after.labels.get(other)!) > 0);
    const followed = (k: string) =>
      k.startsWith('port ') &&
      moved.some(
        (other) =>
          other.startsWith('value ') &&
          Math.min(
            apart(before.labels.get(k)!, before.labels.get(other)!),
            apart(before.labels.get(k)!, after.labels.get(other)!)
          ) <= BESIDE
      );
    const others = moved.filter((k) => !before.troubled.has(k));
    expect(others.filter((k) => !madeWay(k) && !followed(k))).toEqual([]);
    totals.madeWay += others.filter(madeWay).length;
    totals.followed += others.filter((k) => !madeWay(k)).length;

    // No element added or removed, none changed but the labels that moved and the badges that follow them.
    expect(after.elements.map((e) => e.tag)).toEqual(before.elements.map((e) => e.tag));
    const changed = after.elements.filter(
      (e, k) => e.attrs !== before.elements[k].attrs || e.text !== before.elements[k].text
    );
    expect(changed.filter((e) => e.part === null).map((e) => `<${e.tag} ${e.attrs}>`)).toEqual([]);
    expect(after.elements.map((e) => e.text)).toEqual(before.elements.map((e) => e.text));
    // Nothing is drawn differently where no label moved.
    if (moved.length === 0) {
      expect(changed).toEqual([]);
    }
    // And the step is what moved them: it moved nothing where no label is drawn elsewhere.
    expect(step.moved > 0).toBe(moved.length > 0);

    totals.maps += moved.length > 0 ? 1 : 0;
    totals.moved += moved.length;
    totals.badges += changed.filter((e) => e.part === 'badge').length;
  });

  // The control: the corpus has labels to move, so the comparisons above compare something.
  test('control: labels moved on the corpus maps', () => {
    expect(totals.maps).toBeGreaterThan(10);
    expect(totals.moved).toBeGreaterThan(100);
    // Most of them for a problem of its own.
    expect(totals.madeWay + totals.followed).toBeLessThan(totals.moved / 4);
    if (process.env.LABEL_CLEARANCE_TOTALS) {
      fs.writeFileSync(process.env.LABEL_CLEARANCE_TOTALS, JSON.stringify(totals) + '\n');
    }
  });
});
