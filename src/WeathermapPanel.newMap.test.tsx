// A new map in a panel of the size Grafana gives a new panel (#720).
//
// The editor's starter map had a 600 x 600 Viewbox, and a new panel is wide
// and short: 12 x 8 grid units, which leaves the map 238 px high. The browser
// fits the Viewbox whole (the default preserveAspectRatio), so it was drawn
// at 238 / 600 = 0.4: node labels 4 px and link labels under 3 px high, with
// the legend beside them at full size. The rule pinned here: in a panel of
// the default size, in a dashboard and in the panel editor, a new map is
// drawn at full size or larger, so every label is at least the size the
// editor sets for it, and its starter nodes and link labels are in the
// panel. A saved map keeps the Viewbox it was saved with, so it is drawn
// exactly as before (the control below, and WeathermapBuilder.test.tsx).
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { getDefaultRelativeTimeRange, LoadingState, PanelProps, StandardEditorProps } from '@grafana/data';
import { WeathermapPanel } from 'WeathermapPanel';
import { WeathermapBuilder } from 'forms/WeathermapBuilder';
import { SimpleOptions, Weathermap } from 'types';
import { getData, theme } from 'testData';
import { handleVersionedStateUpdates } from 'utils';

// The map area of a new panel (its content box, which Grafana passes as the
// panel's width and height), measured in Chromium. Grafana docks its
// navigation menu by default on a wide screen, which leaves a 12-column
// panel 150 px narrower than with the menu closed; Grafana 13's menu is
// wider still. The height is the same at every screen width. (Grafana 11.0
// at 1440 x 900, menu docked: 532 x 246.)
const DEFAULT_PANEL: Array<[string, number, number]> = [
  ['a Grafana 12.4 dashboard at 1440 x 900, menu docked', 532, 238],
  ['a Grafana 12.4 dashboard at 1440 x 900, menu closed', 682, 238],
  ['a Grafana 12.4 dashboard at 1920 x 1080, menu docked', 772, 238],
  ['a Grafana 12.4 dashboard at 1920 x 1080, menu closed', 922, 238],
  ['a Grafana 13.4 dashboard at 1440 x 900, menu docked', 494, 246],
  ['the Grafana 12.4 panel editor at 1440 x 900, menu docked', 760, 312],
  ['the Grafana 12.4 panel editor at 1920 x 1080, menu closed', 1540, 402],
];

// The map the editor saves for a new panel, as Grafana hands it back.
const newMap = (): Weathermap => {
  const onChange = jest.fn();
  const props = {
    value: undefined,
    onChange,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  render(<WeathermapBuilder {...props} />);
  cleanup();
  return JSON.parse(JSON.stringify(onChange.mock.calls[0][0]));
};

const draw = (wm: Weathermap, width: number, height: number) => {
  const timeRange = getDefaultRelativeTimeRange();
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange },
    timeRange,
    timeZone: 'utc',
    options: { weathermap: wm },
    width,
    height,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  const { container } = render(<WeathermapPanel {...props} />);
  return container.querySelector<SVGSVGElement>('svg[id^="nw-"]')!;
};

// What the browser does with the svg: the viewBox fitted whole and centred
// (the default preserveAspectRatio), so a map unit is `scale` px, and a
// point in the map's units is drawn at `toPanel` of it.
const fitOf = (svg: SVGSVGElement) => {
  const [, , viewWidth, viewHeight] = svg.getAttribute('viewBox')!.split(' ').map(Number);
  const width = Number(svg.getAttribute('width'));
  const height = Number(svg.getAttribute('height'));
  const scale = Math.min(width / viewWidth, height / viewHeight);
  const toPanel = ([x, y]: [number, number]): [number, number] => [
    (width - viewWidth * scale) / 2 + x * scale,
    (height - viewHeight * scale) / 2 + y * scale,
  ];
  return { width, height, viewWidth, viewHeight, scale, toPanel };
};

// Where an element is in the map's units: the sum of its own and its
// ancestors' translate()s, up to the svg (the map is drawn with translates
// only: the map group's pan, each node's and label's position).
const mapPointOf = (el: Element, svg: SVGSVGElement): [number, number] => {
  let [x, y] = [0, 0];
  for (let e: Element | null = el; e && e !== svg; e = e.parentElement) {
    const t = /translate\(\s*([-\d.e]+)[\s,]+([-\d.e]+)\s*\)/.exec(e.getAttribute('transform') ?? '');
    if (t) {
      x += Number(t[1]);
      y += Number(t[2]);
    }
  }
  return [x, y];
};

const nodeLabels = (svg: SVGSVGElement) =>
  Array.from(svg.querySelectorAll('text')).filter((t) => t.textContent === 'Node A' || t.textContent === 'Node B');
const linkLabels = (svg: SVGSVGElement) => Array.from(svg.querySelectorAll('[data-testid="link-value-label"] text'));
const fontPx = (t: Element) => parseFloat(t.getAttribute('font-size')!);

describe('a new map is readable in a panel of the default size (#720)', () => {
  test.each(DEFAULT_PANEL)('in %s (%i x %i px), it is drawn at full size or larger', (_where, width, height) => {
    const svg = draw(newMap(), width, height);
    // The browser's own fitting: nothing set that would crop or stretch it.
    expect(svg.getAttribute('preserveAspectRatio')).toBeNull();
    const { scale } = fitOf(svg);

    expect(scale).toBeGreaterThanOrEqual(1);
    // So each label is at least the size the editor shows for it: node
    // labels 10 px (Grafana's smallest text size) and link labels 7 px.
    const nodes = nodeLabels(svg);
    const links = linkLabels(svg);
    expect(nodes).toHaveLength(2);
    expect(links).toHaveLength(2);
    for (const label of nodes) {
      expect(fontPx(label) * scale).toBeGreaterThanOrEqual(10);
    }
    for (const label of links) {
      expect(fontPx(label) * scale).toBeGreaterThanOrEqual(7);
    }
  });

  test.each(DEFAULT_PANEL)(
    'in %s (%i x %i px), both starter nodes and both link labels are in the panel',
    (_where, width, height) => {
      const svg = draw(newMap(), width, height);
      const fit = fitOf(svg);
      for (const label of [...nodeLabels(svg), ...linkLabels(svg)]) {
        const [x, y] = fit.toPanel(mapPointOf(label, svg));
        // The label's middle, with half a line of text above and below it.
        const halfLine = (fontPx(label) * fit.scale) / 2;
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(fit.width);
        expect(y - halfLine).toBeGreaterThanOrEqual(0);
        expect(y + halfLine).toBeLessThanOrEqual(fit.height);
      }
    }
  );

  // Control: the fix is in what a new map starts with, not in how the panel
  // fits a map. A saved 600 x 600 map in the same panel keeps its Viewbox and
  // is fitted by its height, exactly as before.
  test.each(DEFAULT_PANEL)('in %s (%i x %i px), a saved 600 x 600 map is drawn as before', (_where, width, height) => {
    const saved = handleVersionedStateUpdates(getData(theme), theme);
    expect(saved.settings.panel.panelSize).toEqual({ width: 600, height: 600 });
    const svg = draw(saved, width, height);
    expect(svg.getAttribute('viewBox')).toBe('0 0 600 600');
    expect(fitOf(svg).scale).toBeCloseTo(Math.min(width, height) / 600, 6);
  });
});
