// A color scale with nothing to show takes no room (#722).
//
// A map with no thresholds and no Scale Title, the state the editor's Color
// Scale -> Clear All leaves, still drew its color scale: an element with
// nothing in it but padding, about 20 x 30 px and invisible, that the legend
// placement measured and kept the other legends clear of. On a narrow panel
// it was a bar-wide strip in the panel's background color over the map. With
// scale profiles, an empty block took a row of the stack, and a stack of
// empty blocks was still laid over the map.
//
// Nothing to show: no band to draw and no title, once the title's variables
// are resolved and the space around it is dropped. Such a block is not drawn
// at all, in any form: the full legend, the stack of profile blocks, the
// compact bar, viewed or in the editor. A scale with a title alone, or bands
// alone, is drawn exactly as before.
//
// Two kinds of test:
// - a scale with nothing to show leaves no element, and the rest of the
//   panel is drawn as it was;
// - a scale with a title or a band renders exactly as before: the snapshots
//   in __snapshots__/WeathermapPanel.emptyScale.test.tsx.snap were recorded
//   before the fix. Don't re-record them for a change to this feature; a
//   failure means a map that was fine now renders differently.
//
// Where the status legend then sits is in
// WeathermapPanel.legendPlacement.test.tsx, which fakes a layout.
import React from 'react';
import { dateTime, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { ScaleProfile, SimpleOptions, Threshold, Weathermap } from './types';
import { getData2, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { normalizeRender } from './test/renderSnapshot';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const panelProps = (wm: Weathermap, size: Size, replaceVariables?: (s: string) => string) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    ...size,
    replaceVariables,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

type Size = { width: number; height: number };
// The map is designed 600 px wide: shown 1000 px wide it has the full legend,
// shown 400 px wide, shrunk, the compact bar (#545).
const FULL: Size = { width: 1000, height: 600 };
const COMPACT: Size = { width: 400, height: 300 };

const BANDS: Threshold[] = [
  { percent: 0, color: '#73BF69' },
  { percent: 50, color: '#FF9830' },
  { percent: 90, color: '#C4162A' },
];

type Edit = (wm: Weathermap) => void;
// The testData map: two nodes and two links between them, with a status
// legend at its default spot beside the color scale's.
const mapWith = (title: unknown, thresholds: Threshold[], ...edits: Edit[]) => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  (wm.settings.scale as unknown as Record<string, unknown>).title = title;
  wm.scale = thresholds;
  wm.settings.statusLegend = {
    enabled: true,
    position: { x: 1, y: 1 },
    items: [
      { color: '#73BF69', label: 'up' },
      { color: '#F2495C', label: 'down' },
    ],
  };
  edits.forEach((edit) => edit(wm));
  return wm;
};
// A scale profile, with the map's link `link` on it.
const profileOn =
  (link: number, profile: Partial<ScaleProfile> & { id: string }): Edit =>
  (wm) => {
    wm.scaleProfiles = [...(wm.scaleProfiles ?? []), { name: '', thresholds: [], ...profile }];
    wm.links[link].scaleProfile = profile.id;
  };

const scaleEls = (container: Element) => Array.from(container.querySelectorAll('[data-testid="color-scale"]'));
const stackEl = (container: Element) => container.querySelector('[data-testid="color-scale-stack"]');
const titlesOf = (container: Element) => scaleEls(container).map((el) => el.firstElementChild?.textContent ?? null);
const panelSnapshot = (container: HTMLElement) => normalizeRender(container.firstElementChild!);
// The panel without its color scale: what must not change when an empty
// scale is no longer drawn.
const restOfPanel = (container: HTMLElement) =>
  normalizeRender(container.firstElementChild!, {
    omit: ['[data-testid="color-scale"]', '[data-testid="color-scale-stack"]'],
  });

let getSearchSpy: jest.SpyInstance | undefined;
afterEach(() => {
  getSearchSpy?.mockRestore();
  getSearchSpy = undefined;
});
const inEditMode = () => {
  getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
};

describe('a color scale with no thresholds and no title is not drawn (#722)', () => {
  test.each([
    ['the full legend', FULL],
    ['the compact bar on a narrow panel', COMPACT],
  ])('%s: no element, and the status legend is still there', (_, size) => {
    const { container } = render(<WeathermapPanel {...panelProps(mapWith('', []), size)} />);
    expect(scaleEls(container)).toEqual([]);
    expect(stackEl(container)).toBeNull();
    expect(container.querySelector('[data-testid="status-legend"]')!.textContent).toBe('updown');
  });

  test.each([
    ['the full legend', FULL],
    ['the compact bar on a narrow panel', COMPACT],
  ])('%s in the panel editor: no element either', (_, size) => {
    inEditMode();
    const { container } = render(<WeathermapPanel {...panelProps(mapWith('', []), size)} />);
    expect(scaleEls(container)).toEqual([]);
    expect(stackEl(container)).toBeNull();
  });

  test.each([
    ['the full legend', FULL],
    ['the compact bar on a narrow panel', COMPACT],
  ])('%s: the rest of the panel is drawn as it was with the empty box', (_, size) => {
    const { container } = render(<WeathermapPanel {...panelProps(mapWith('', []), size)} />);
    expect(restOfPanel(container)).toMatchSnapshot();
  });

  test.each([
    ['a title of spaces', '   '],
    ['no title at all', undefined],
  ])('%s is no title', (_, title) => {
    const { container, rerender } = render(<WeathermapPanel {...panelProps(mapWith(title, []), FULL)} />);
    expect(scaleEls(container)).toEqual([]);
    rerender(<WeathermapPanel {...panelProps(mapWith(title, []), COMPACT)} />);
    expect(scaleEls(container)).toEqual([]);
  });

  test('a title whose variable resolves to nothing is no title; resolved to text, it is drawn', () => {
    const wm = mapWith('$site', []);
    const { container, rerender } = render(
      <WeathermapPanel {...panelProps(wm, FULL, (s) => s.replace('$site', ''))} />
    );
    expect(scaleEls(container)).toEqual([]);
    rerender(<WeathermapPanel {...panelProps(wm, FULL, (s) => s.replace('$site', 'Paris'))} />);
    expect(titlesOf(container)).toEqual(['Paris']);
    rerender(<WeathermapPanel {...panelProps(wm, COMPACT, (s) => s.replace('$site', ''))} />);
    expect(scaleEls(container)).toEqual([]);
    rerender(<WeathermapPanel {...panelProps(wm, COMPACT, (s) => s.replace('$site', 'Paris'))} />);
    expect(titlesOf(container)).toEqual(['Paris']);
  });

  test('a Scale Background alone is nothing to show: no empty colored box', () => {
    const wm = mapWith('', [], (m) => (m.settings.scale.backgroundColor = 'rgb(24, 27, 31)'));
    const { container, rerender } = render(<WeathermapPanel {...panelProps(wm, FULL)} />);
    expect(scaleEls(container)).toEqual([]);
    rerender(<WeathermapPanel {...panelProps(wm, COMPACT)} />);
    expect(scaleEls(container)).toEqual([]);
  });

  test('each form goes by what it draws: thresholds the compact bar cannot draw leave it nothing to show', () => {
    // A hand-edited threshold with no number: the full legend lists it, as
    // before; the compact bar has no band for it, and so no bar.
    const wm = mapWith('', [{ percent: NaN, color: '#73BF69' }]);
    const { container, rerender } = render(<WeathermapPanel {...panelProps(wm, FULL)} />);
    expect(container.querySelectorAll('[data-testid="scale-item"]')).toHaveLength(1);
    rerender(<WeathermapPanel {...panelProps(wm, COMPACT)} />);
    expect(scaleEls(container)).toEqual([]);
  });

  test('typing a Scale Title or adding a threshold brings it back, and clearing them takes it away', () => {
    const { container, rerender } = render(<WeathermapPanel {...panelProps(mapWith('', []), FULL)} />);
    expect(scaleEls(container)).toEqual([]);
    rerender(<WeathermapPanel {...panelProps(mapWith('Load', []), FULL)} />);
    expect(titlesOf(container)).toEqual(['Load']);
    rerender(<WeathermapPanel {...panelProps(mapWith('', BANDS), FULL)} />);
    expect(container.querySelectorAll('[data-testid="scale-item"]')).toHaveLength(3);
    rerender(<WeathermapPanel {...panelProps(mapWith('', []), FULL)} />);
    expect(scaleEls(container)).toEqual([]);
  });
});

describe('with scale profiles, a block with nothing to show takes no row of the stack (#722)', () => {
  const RX = { id: 'rx', name: 'Optical Rx', thresholds: BANDS };

  test.each([
    ['the full legend', FULL],
    ['the compact bar on a narrow panel', COMPACT],
  ])("%s: an empty default block is left out, the profile's block stays in the stack", (_, size) => {
    // One link on the profile, the other on the empty default scale.
    const { container } = render(<WeathermapPanel {...panelProps(mapWith('', [], profileOn(0, RX)), size)} />);
    expect(titlesOf(container)).toEqual(['Optical Rx']);
    expect(stackEl(container)!.childElementCount).toBe(1);
  });

  test.each([
    ['the full legend', FULL],
    ['the compact bar on a narrow panel', COMPACT],
  ])('%s: an empty profile block is left out, the default block stays in the stack', (_, size) => {
    const wm = mapWith('Traffic Load', BANDS, profileOn(0, { id: 'bare' }));
    const { container } = render(<WeathermapPanel {...panelProps(wm, size)} />);
    expect(titlesOf(container)).toEqual(['Traffic Load']);
    expect(stackEl(container)!.childElementCount).toBe(1);
  });

  test.each([
    ['the full legend', FULL],
    ['the compact bar on a narrow panel', COMPACT],
  ])('%s: with every block empty there is no stack at all', (_, size) => {
    const wm = mapWith('', [], profileOn(0, { id: 'bare' }), profileOn(1, { id: 'bare-too', name: '  ' }));
    const { container } = render(<WeathermapPanel {...panelProps(wm, size)} />);
    expect(scaleEls(container)).toEqual([]);
    expect(stackEl(container)).toBeNull();
  });

  test.each([
    ['the full legend', FULL],
    ['the compact bar on a narrow panel', COMPACT],
  ])('%s: the rest of the panel is drawn as it was with the stack of empty blocks', (_, size) => {
    const wm = mapWith('', [], profileOn(0, { id: 'bare' }), profileOn(1, { id: 'bare-too', name: '  ' }));
    const { container } = render(<WeathermapPanel {...panelProps(wm, size)} />);
    expect(restOfPanel(container)).toMatchSnapshot();
  });
});

// Recorded before the fix: see the top of the file.
describe('a scale with a title or a band renders exactly as before (#722)', () => {
  const RX_TITLE_ONLY = { id: 'rx', name: 'Optical Rx' };
  const RX = { ...RX_TITLE_ONLY, thresholds: BANDS };
  const cases: Array<[string, () => Weathermap]> = [
    ['a title and no thresholds', () => mapWith('Traffic Load', [])],
    ['thresholds and no title', () => mapWith('', BANDS)],
    [
      'thresholds, no title, and a Scale Background',
      () => mapWith('', BANDS, (m) => (m.settings.scale.backgroundColor = '#181b1f')),
    ],
    [
      'a stack: the default block with a title alone, a profile with bands',
      () => mapWith('Traffic Load', [], profileOn(0, RX)),
    ],
    [
      'a stack: the default block with bands alone, a profile with a title alone',
      () => mapWith('', BANDS, profileOn(0, RX_TITLE_ONLY)),
    ],
    [
      'a stack of one profile block, every link on it',
      () => mapWith('', [], profileOn(0, RX), profileOn(1, { ...RX, id: 'rx2' })),
    ],
  ];

  test.each(cases)('the full legend: %s', (_, map) => {
    const { container } = render(<WeathermapPanel {...panelProps(map(), FULL)} />);
    expect(scaleEls(container).length).toBeGreaterThan(0);
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test.each(cases)('the compact bar: %s', (_, map) => {
    const { container } = render(<WeathermapPanel {...panelProps(map(), COMPACT)} />);
    expect(scaleEls(container).length).toBeGreaterThan(0);
    expect(panelSnapshot(container)).toMatchSnapshot();
  });

  test('in the panel editor: a title and no thresholds, and thresholds and no title', () => {
    inEditMode();
    const { container, rerender } = render(<WeathermapPanel {...panelProps(mapWith('Traffic Load', []), FULL)} />);
    expect(panelSnapshot(container)).toMatchSnapshot();
    rerender(<WeathermapPanel {...panelProps(mapWith('', BANDS), FULL)} />);
    expect(panelSnapshot(container)).toMatchSnapshot();
  });
});
