// A value label on a link through a VIA point or waypoints is laid out back
// off the link's own arrowheads (offOwnArrowheads in WeathermapPanel.tsx,
// #722): which corpus maps that changes, and that it changes nothing else.
// Each corpus map is drawn as the upgrade corpus draws it (viewed, 1000 x
// 700, with jsdom's text widths, a px a character), with the corpus data and
// with no data (a link then writes "no data", a label of another width, laid
// out somewhere else), and each of those twice: with the rule, and with a
// stand-in for the test it rests on (labelClearance's overlapDepth) that
// finds no label on an arrowhead, which is how the panel laid them out
// before. Then:
//
// - the corpus maps on which anything is drawn differently are the ones
//   named below, with the value labels that moved and how far, in each of
//   the two renders;
// - each of those labels was on its own link's arrowheads and is clear of
//   them now;
// - every other element of the drawing is the same, attribute for attribute,
//   and no element is added or removed.
//
// This is what the entries of CHANGES in src/test/upgradeCorpusSuite.tsx for
// this rule rest on (`labelsOffOwnArrowheads`): the corpus digests can only
// say that the same elements and text are drawn somewhere else, and how much
// longer the markup is for it. src/labelOwnArrowheads.test.tsx checks the
// rule itself on every saved map and on maps drawn from a seed, with text as
// wide as a browser draws it. In the corpus project, beside the corpus
// (#559).
import fs from 'fs';
import path from 'path';
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { DataFrame, LoadingState, PanelProps } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { CorpusEntry, corpusFrames, normalizedMarkup, TIME_RANGE } from './test/upgradeCorpusHarness';
import { corpusOptions, replaceVariables } from './test/upgradeCorpusData';
import { mapSvg, OwnArrowheads, ownArrowheads } from './test/labelBoxes';

type Json = any;

// The rule, or a stand-in that finds no label on an arrowhead.
const rule = { on: true };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return { ...actual, overlapDepth: (...args: unknown[]) => (rule.on ? actual.overlapDepth(...args) : 0) };
});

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
    title: 'own arrowheads',
    transparent: false,
    renderCounter: 0,
    replaceVariables,
    onOptionsChange: jest.fn(),
    onFieldConfigChange: jest.fn(),
    onChangeTimeRange: jest.fn(),
    eventBus: { publish: jest.fn(), subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })), getStream: jest.fn() },
  }) as unknown as PanelProps<Json>;

interface Drawing {
  crashed: boolean;
  // every element in document order: its tag and attributes, its own text, and whether it is a value label's group
  elements: Array<{ tag: string; attrs: string; text: string; value: boolean }>;
  values: OwnArrowheads[];
}

const drawn = async (options: Json, series: DataFrame[], on: boolean): Promise<Drawing> => {
  rule.on = on;
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  try {
    const { container } = render(<WeathermapPanel {...panelProps(options, series)} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const svg = mapSvg(container);
    if (!svg) {
      return { crashed: false, elements: [], values: [] };
    }
    const values = ownArrowheads(svg);
    const isValue = [svg, ...Array.from(svg.querySelectorAll('*'))].map(
      (el) => el.getAttribute('data-testid') === 'link-value-label'
    );
    // Ids React and the map make differ from one drawing to the next: normalized, as the corpus does.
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
      value: isValue[k],
    }));
    return { crashed: false, elements, values };
  } catch {
    return { crashed: true, elements: [], values: [] };
  } finally {
    quiet.forEach((s) => s.mockRestore());
    rule.on = true;
    cleanup();
  }
};

jest.setTimeout(240000);

describe('laying value labels out off their own arrowheads moves only those labels (#722)', () => {
  // map -> render -> how far each value label that moved is from where it was, in map units
  const moves: Record<string, Record<string, string[]>> = {};

  test.each(manifest.map((e) => [e.id, e] as const))('%s', async (id, entry) => {
    const options = load(entry);
    // As the corpus draws it with its data, and with none: a link with no
    // data writes "no data", a label of another width, laid out somewhere else.
    for (const [name, series] of [
      ['view', corpusFrames(options?.weathermap)],
      ['noData', []],
    ] as const) {
      const before = await drawn(options, [...series], false);
      const after = await drawn(options, [...series], true);
      expect(after.crashed).toBe(before.crashed);

      // No element added or removed, and none changed but the value labels that moved: their group's transform.
      expect(after.elements.map((e) => e.tag)).toEqual(before.elements.map((e) => e.tag));
      expect(after.elements.map((e) => e.text)).toEqual(before.elements.map((e) => e.text));
      const changed = after.elements.filter((e, k) => e.attrs !== before.elements[k].attrs);
      expect(changed.filter((e) => !e.value).map((e) => `<${e.tag} ${e.attrs}>`)).toEqual([]);

      expect(after.values.map((v) => v.key)).toEqual(before.values.map((v) => v.key));
      const moved = after.values.flatMap((is, k) => {
        const was = before.values[k];
        const far = Math.hypot(is.at.x - was.at.x, is.at.y - was.at.y);
        return far > 0.005 ? [{ was, is, far }] : [];
      });
      expect(changed).toHaveLength(moved.length);
      moved.forEach(({ was, is }) => {
        // On its own link's arrowheads before, and clear of them now.
        expect(was.deepest).toBeGreaterThan(0.5);
        expect(is.deepest).toBe(0);
      });
      if (moved.length > 0) {
        moves[id] = {
          ...moves[id],
          [name]: moved.map((m) => `${m.is.key} ${(Math.round(m.far * 10) / 10).toFixed(1)}`),
        };
      }
    }
  });

  // Runs last: test.each above has filled the list.
  test('the corpus maps it changes, the labels it moves and by how much', () => {
    expect(manifest.length).toBeGreaterThan(94);
    expect(moves).toEqual({
      'v1.5.12-rack-cabling': { view: ['value "631.0  MW" #2 10.1'], noData: ['value "no data" #21 9.1'] },
      'v1.6.9-polyline-links': { view: ['value "857.0  Mb/s" 8.6'], noData: ['value "no data" #8 6.6'] },
    });
  });
});
