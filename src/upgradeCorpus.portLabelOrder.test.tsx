// The upgrade corpus maps that the port label rule for parallel links (#722)
// draws differently: the three BGP neighbour maps, as the corpus suite draws
// them. There, and nowhere a person looks, text is measured by jsdom's canvas
// at 1 px a character, so a port label is a few px long and its value labels
// are short.
//
// EDGE1 has two sessions to TRANSIT-A, drawn as two lines side by side, each
// with the port label "AS64500" at EDGE1. One of them was lifted off a value
// label (#480) past the other session's line, and read as that session's
// label: 38 px from its own line and 24 px from the other (35 and 21 in the
// 1.7.0 map). It now stays by its own line. The corpus suite sees a different digest for these maps and
// no more (src/test/upgradeCorpusSuite.tsx, CHANGES); this says what changed.
//
// With text measured as a browser measures it these maps are drawn as before:
// src/portLabelOrder.test.tsx draws every saved map that way.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createTheme, ThemeContext } from '@grafana/data';
import { WeathermapPanel } from './WeathermapPanel';
import { corpusOptions } from './test/upgradeCorpusData';
import { savedMapProps, savedMaps } from './test/savedMaps';
import { mapSvg, portLabelLines } from './test/labelBoxes';

type Json = any;
const DARK = createTheme({ colors: { mode: 'dark' } });

const portLabelsOf = async (panel: Json) => {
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
    return portLabelLines(mapSvg(container)!);
  } finally {
    cleanup();
    quiet.forEach((s) => s.mockRestore());
  }
};

describe('the BGP neighbour maps as the corpus draws them (#722)', () => {
  const maps = ['corpus/v1.6.0-bgp-neighbor-map.example', 'corpus/v1.6.0-bgp-neighbors', 'corpus/v1.7.0-bgp-neighbors'];

  test.each(maps)('%s: each "AS64500" at EDGE1 is nearer its own session\'s line than any other', async (name) => {
    const saved = savedMaps().find((m) => m.name === name);
    expect(saved).toBeDefined();
    const labels = (await portLabelsOf(saved!.panel)).filter((l) => l.key.startsWith('port "AS64500"'));
    // Guard: one for each of the two sessions to TRANSIT-A.
    expect(labels.map((l) => l.key)).toEqual(['port "AS64500"', 'port "AS64500" #2']);
    expect(labels.filter((l) => !(l.own < l.other)).map((l) => `${l.key}: own ${l.own}, other ${l.other}`)).toEqual([]);
  });
});
