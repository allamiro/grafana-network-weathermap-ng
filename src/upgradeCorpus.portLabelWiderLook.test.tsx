// The upgrade corpus maps that the second look at the port labels (#722,
// clearPortLabels in WeathermapPanel.tsx) draws differently, as the corpus
// suite draws them: there, and nowhere a person looks, text is measured by
// jsdom's canvas at 1 px a character, so a port label is a few px long and
// the value labels are short.
//
// Two labels move, one on each of two maps. The corpus suite sees a
// different digest for those maps and no more
// (src/test/upgradeCorpusSuite.tsx, CHANGES); this says what changed, and
// that nothing else did: every corpus map is drawn with the second look and
// without it (clearLabelsAgain giving no spot, which is the map as it was
// drawn before).
//
// With text measured as a browser measures it other labels move:
// src/WeathermapPanel.portLabelWiderLook.test.tsx draws every saved map
// that way.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { labelBoxes, labelProblems, mapSvg, portLabelLines } from './test/labelBoxes';

const again = { on: true };
jest.mock('./labelClearance', () => {
  const actual = jest.requireActual('./labelClearance');
  return {
    ...actual,
    clearLabelsAgain: (labels: unknown[], ...rest: unknown[]) =>
      again.on ? actual.clearLabelsAgain(labels, ...rest) : labels.map(() => null),
  };
});
jest.setTimeout(240000);

type Json = any;
const DARK = createTheme({ colors: { mode: 'dark' } });

const draw = async (panel: Json, on: boolean) => {
  const quiet = (['error', 'warn', 'log'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
  again.on = on;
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
    if (!svg) {
      return { spots: {} as Record<string, string>, problems: [], lines: [] };
    }
    const boxes = labelBoxes(svg).filter((b) => b.kind === 'value' || b.kind === 'port');
    return {
      spots: Object.fromEntries(
        boxes.map((b) => [b.key, b.corners.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')])
      ),
      problems: labelProblems(svg),
      lines: portLabelLines(svg),
    };
  } finally {
    again.on = true;
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

describe('the corpus maps as the corpus draws them, with the second look at the port labels and without (#722)', () => {
  const corpus = savedMaps().filter((m) => m.name.startsWith('corpus/'));
  // The label that moves on each map, and the line that ran through it.
  const MOVED: Record<string, [string, string]> = {
    'corpus/v1.7.0-global-backbone': ['port "EIG-1"', 'link "NYC–LON"'],
    'corpus/v1.7.0-layer-visibility': ['port "eth1" #2', 'link "2–eth0"'],
  };

  test('two labels move, each off another link’s line to a clear spot by its own; no other label of any map moves', async () => {
    // Guard: the corpus is here.
    expect(corpus.length).toBeGreaterThan(90);
    const moved: Record<string, string[]> = {};
    for (const map of corpus) {
      const [was, now] = [await draw(map.panel, false), await draw(map.panel, true)];
      expect(Object.keys(now.spots)).toEqual(Object.keys(was.spots));
      const keys = Object.keys(now.spots).filter((key) => now.spots[key] !== was.spots[key]);
      if (keys.length === 0) {
        expect(now.problems).toEqual(was.problems);
        continue;
      }
      moved[map.name] = keys;
      const [key, through] = MOVED[map.name] ?? ['', ''];
      const of = (d: typeof was) => d.problems.filter((p) => p.key.split(' × ').includes(key)).map((p) => p.key);
      expect(of(was)).toEqual([`${through} × ${key}`]);
      expect(of(now)).toEqual([]);
      // No problem is new or deeper, and the one it had is gone.
      expect(now.problems.map((p) => p.key)).toEqual(
        was.problems.map((p) => p.key).filter((k) => !of(was).includes(k))
      );
      const line = now.lines.find((l) => l.key === key)!;
      expect(line.own).toBeLessThan(line.other);
      // No value label of another link between it and its line (less than half a pixel is a touch).
      expect(line.between).toBeLessThan(0.5);
    }
    expect(moved).toEqual(Object.fromEntries(Object.entries(MOVED).map(([name, [key]]) => [name, [key]])));
  });
});
