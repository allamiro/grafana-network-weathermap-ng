// Scale profiles (#469): one map, more than one color scale.
//
// A link with a `scaleProfile` takes its side colors, label sign and no-data
// handling from that profile; every other link (no profile, or an id that
// matches no profile) uses the default scale, which is today's panel-wide
// scale, Color Scale Mode, scale unit and Signed Values. Bandwidth, status
// and the animation dot count and speed don't change.
//
// The maps below are built from plain objects (no new imports), so on a
// build without profiles they render and fail on what they assert.
import React from 'react';
import { createTheme, dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Threshold, Weathermap } from './types';
import { getConnectedLinkData, getData, getData2, theme } from './testData';
import { addViaToLink, getSolidFromAlphaColor, handleVersionedStateUpdates, needsMigration, removeVia } from './utils';
import { emotionStyle, normalizeRender, scaleFacts } from './test/renderSnapshot';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'traffic-10', type: FieldType.number, values: [1, 10] },
      { name: 'traffic-60', type: FieldType.number, values: [1, 60] },
      { name: 'traffic-90', type: FieldType.number, values: [1, 90] },
      { name: 'value-negative', type: FieldType.number, values: [5, -5] },
      { name: 'rx-green', type: FieldType.number, values: [-50, -23] },
      { name: 'rx-red', type: FieldType.number, values: [-20, -45] },
      { name: 'rx-orange', type: FieldType.number, values: [-20, -38] },
    ],
  }),
];

const panelProps = (wm: Weathermap, data = series(), onOptionsChange = jest.fn()) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: data, timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange,
  }) as unknown as PanelProps<SimpleOptions>;

const plainColor = (wm: Weathermap) =>
  getSolidFromAlphaColor(wm.settings.link.stroke.color, wm.settings.panel.backgroundColor);

type Side = { query?: string; bandwidth?: number };
const bind = (wm: Weathermap, linkIndex: number, a: Side, z: Side) => {
  const link = wm.links[linkIndex];
  link.id = `profile-link-${linkIndex}`;
  link.sides.A = { ...link.sides.A, ...a };
  link.sides.Z = { ...link.sides.Z, ...z };
  return link;
};

// Assign a profile by id; written as a plain key so the test reads the same
// with or without the field in the Link type.
const assignProfile = (wm: Weathermap, linkIndex: number, id: unknown) => {
  (wm.links[linkIndex] as unknown as Record<string, unknown>).scaleProfile = id;
};
const setProfiles = (wm: Weathermap, profiles: unknown) => {
  (wm as unknown as Record<string, unknown>).scaleProfiles = profiles;
};

const percentScale = (): Threshold[] => [
  { percent: 0, color: '#111111' },
  { percent: 25, color: '#222222' },
  { percent: 50, color: '#333333' },
  { percent: 75, color: '#444444' },
];

const P = { purple: '#9900ff', orange: '#ff9900', red: '#ff0000', green: '#00ff00' };
// Saved out of order on purpose: a profile always sorts its thresholds.
const opticalThresholds = (): Threshold[] => [
  { percent: 0, color: P.purple },
  { percent: -41, color: P.orange },
  { percent: -100, color: P.red },
  { percent: -36, color: P.green },
];

const opticalProfile = (extra: Record<string, unknown> = {}) => ({
  id: 'rx',
  name: 'Optical Rx',
  mode: 'value',
  unit: 'dBm',
  signedValues: true,
  thresholds: opticalThresholds(),
  ...extra,
});

// A traffic map (default scale: percent, unsigned) with link 0 carrying
// traffic and link 1 carrying optical receive power on the "rx" profile.
const mixedMap = () => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  wm.scale = percentScale();
  setProfiles(wm, [opticalProfile()]);
  bind(wm, 0, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
  bind(wm, 1, { query: 'rx-green' }, { query: 'rx-red' }).units = 'dBm';
  assignProfile(wm, 1, 'rx');
  return wm;
};

const legendBlocks = (container: Element) =>
  Array.from(container.querySelectorAll('[data-testid="color-scale"]')).map((block) => ({
    title: block.firstElementChild!.textContent,
    rows: Array.from(block.querySelectorAll('[data-testid="scale-item"]')).map((row) => [
      row.lastElementChild!.textContent,
      emotionStyle(row.firstElementChild!).background,
    ]),
  }));

const tooltipBorder = (link: number, half: 0 | 1) => {
  const polyline = screen.getAllByTestId('link')[link].querySelectorAll('polyline')[half];
  fireEvent.mouseMove(polyline, { clientX: 100, clientY: 150 });
  const border = emotionStyle(screen.getByTestId('weathermap-link-tooltip')).border;
  fireEvent.mouseOut(polyline);
  return border;
};

const snapshotOf = (container: HTMLElement) => normalizeRender(container.firstElementChild!).outerHTML;

describe('scale profiles: links on a profile (#469)', () => {
  test('a traffic link and an optical link on one map each get their own colors and signs', () => {
    const wm = mixedMap();
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container).links).toEqual([
      // Default scale: 60 % and 10 % of 100.
      { strokes: ['#333333', '#111111'], arrows: ['#333333', '#111111'] },
      // "rx" profile: -23 dBm is in the -36 band, -45 dBm in the -100 band.
      { strokes: [P.green, P.red], arrows: [P.green, P.red] },
    ]);
    // The optical link keeps its sign; the traffic link is unchanged.
    expect(scaleFacts(container).labels).toEqual(['60  b/s', '-23  dBm', '10  b/s', '-45  dBm']);
    expect(tooltipBorder(1, 0)).toBe(`1px solid ${P.green}`);
    expect(tooltipBorder(0, 0)).toBe('1px solid #333333');
  });

  test('a signed profile: a side with no reading reads n/a in the plain link color', () => {
    const wm = mixedMap();
    bind(wm, 1, { query: 'rx-green' }, { query: 'missing' });
    // The traffic link on the unsigned default keeps throughput behavior:
    // a missing series reads n/a, with no percent sign (#695), and colors as
    // 0 %.
    bind(
      wm,
      0,
      { query: 'missing', bandwidth: 100 },
      { query: 'traffic-10', bandwidth: 100 }
    ).showThroughputPercentage = true;
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container).links).toEqual([
      { strokes: ['#111111', '#111111'], arrows: ['#111111', '#111111'] },
      { strokes: [P.green, plainColor(wm)], arrows: [P.green, plainColor(wm)] },
    ]);
    expect(scaleFacts(container).labels).toEqual(['n/a', '-23  dBm', '10.00%', 'n/a']);
  });

  test('an unsigned traffic profile on a signed default map clamps negatives, as traffic does', () => {
    const wm = handleVersionedStateUpdates(getData2(theme), theme);
    wm.settings.link.signedValues = true;
    wm.settings.colorScaleMode = 'value';
    wm.settings.scale.scaleUnit = 'dBm';
    wm.scale = opticalThresholds();
    setProfiles(wm, [{ id: 'traffic', name: 'Traffic', mode: 'percent', thresholds: percentScale() }]);
    bind(wm, 0, { query: 'value-negative', bandwidth: 100 }, { query: 'traffic-90', bandwidth: 100 });
    assignProfile(wm, 0, 'traffic');
    bind(wm, 1, { query: 'rx-green' }, { query: 'rx-red' }).units = 'dBm';
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(scaleFacts(container).links).toEqual([
      { strokes: ['#111111', '#444444'], arrows: ['#111111', '#444444'] },
      { strokes: [P.green, P.red], arrows: [P.green, P.red] },
    ]);
    expect(scaleFacts(container).labels).toEqual(['0  b/s', '-23  dBm', '90  b/s', '-45  dBm']);
  });

  test('an unknown, empty or malformed profile id uses the default scale', () => {
    const facts = (id: unknown) => {
      const wm = mixedMap();
      assignProfile(wm, 1, id);
      wm.links[1].units = undefined;
      bind(wm, 1, { query: 'traffic-90', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
      const { container, unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
      const result = scaleFacts(container);
      unmount();
      return result;
    };
    const expected = {
      links: [
        { strokes: ['#333333', '#111111'], arrows: ['#333333', '#111111'] },
        { strokes: ['#444444', '#111111'], arrows: ['#444444', '#111111'] },
      ],
      labels: ['60  b/s', '90  b/s', '10  b/s', '10  b/s'],
    };
    for (const id of ['deleted-profile', '', 42, null, { id: 'rx' }]) {
      expect(facts(id)).toEqual(expect.objectContaining(expected));
    }
    // The control: the real id does change the link.
    expect(facts('rx').links[1]).not.toEqual(expected.links[1]);
  });

  test('malformed saved profiles never break the map', () => {
    const hostile: unknown[] = [
      'not-a-list',
      { rx: opticalProfile() },
      [null, 7, 'rx', { name: 'no id' }, { id: 'rx', name: 'Optical Rx', thresholds: 'nope' }],
      [{ id: 'rx', name: 'Optical Rx', mode: 'value', thresholds: [null, { percent: 'x', color: '#fff' }] }],
    ];
    for (const profiles of hostile) {
      const wm = mixedMap();
      setProfiles(wm, profiles);
      const { container, unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
      // The traffic link is untouched whatever the profiles hold.
      expect(scaleFacts(container).links[0]).toEqual({
        strokes: ['#333333', '#111111'],
        arrows: ['#333333', '#111111'],
      });
      unmount();
    }
  });

  test('duplicate profile ids: the first one wins', () => {
    const wm = mixedMap();
    setProfiles(wm, [
      opticalProfile(),
      opticalProfile({ name: 'Shadow', thresholds: [{ percent: -100, color: '#abcdef' }] }),
    ]);
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(scaleFacts(container).links[1]).toEqual({ strokes: [P.green, P.red], arrows: [P.green, P.red] });
    expect(legendBlocks(container).map((b) => b.title)).toEqual(['Traffic Load', 'Optical Rx']);
  });

  test('gradients, animation dots and the junction dot of a VIA chain follow the profile', () => {
    const wm = handleVersionedStateUpdates(getData2(theme), theme);
    wm.scale = percentScale();
    wm.settings.link.gradientColor = true;
    wm.settings.animation = { enabled: true };
    setProfiles(wm, [
      {
        id: 'core',
        name: 'Core',
        thresholds: [
          { percent: 50, color: '#bb0000' },
          { percent: 0, color: '#aa0000' },
        ],
      },
    ]);
    bind(wm, 0, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
    bind(wm, 1, { query: 'traffic-60', bandwidth: 100 }, { query: 'traffic-10', bandwidth: 100 });
    assignProfile(wm, 1, 'core');
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    const gradient = (id: string) =>
      Array.from(container.querySelectorAll(`[id$="-${id}"] stop`)).map((s) => s.getAttribute('stop-color'));
    expect(gradient('grad-a-profile-link-0')).toEqual(['#333333', '#111111']);
    expect(gradient('grad-a-profile-link-1')).toEqual(['#bb0000', '#aa0000']);
    expect(gradient('grad-z-profile-link-1')).toEqual(['#bb0000', '#aa0000']);
    // Dot count and speed come from bandwidth, as before; only their color
    // follows the profile.
    expect(scaleFacts(container).dots).toEqual([
      ...Array(5).fill('#333333'),
      ...Array(2).fill('#111111'),
      ...Array(5).fill('#bb0000'),
      ...Array(2).fill('#aa0000'),
    ]);
  });

  test('a VIA chain on a profile: both segments keep it, and the junction dot takes its color', () => {
    const wm = handleVersionedStateUpdates(getConnectedLinkData(theme), theme);
    wm.scale = percentScale();
    setProfiles(wm, [opticalProfile()]);
    bind(wm, 0, { query: 'rx-green' }, { query: 'rx-orange' });
    bind(wm, 1, { query: 'rx-orange' }, { query: 'rx-red' });
    wm.links.forEach((l, i) => {
      l.units = 'dBm';
      assignProfile(wm, i, 'rx');
    });
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    // The segment out of the connection shows the incoming A side (-23 dBm).
    expect(scaleFacts(container).links).toEqual([
      { strokes: [P.green], arrows: [] },
      { strokes: [P.green, P.red], arrows: [P.green, P.red] },
    ]);
    expect(scaleFacts(container).labels).toEqual(['-23  dBm', '-23  dBm', '-45  dBm']);
    const junction = screen.getAllByTestId('link')[1].querySelector('circle');
    expect(junction!.getAttribute('fill')).toBe(P.green);
  });

  test('a VIA split and merge keep the link profile', () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    assignProfile(wm, 0, 'rx');
    const split = addViaToLink(wm, wm.links[0].id, theme);
    expect(split.links).toHaveLength(2);
    split.links.forEach((l) => expect((l as unknown as Record<string, unknown>).scaleProfile).toBe('rx'));
    const via = split.nodes.find((n) => n.isConnection)!;
    const merged = removeVia(split, via.id);
    expect(merged.links).toHaveLength(1);
    expect((merged.links[0] as unknown as Record<string, unknown>).scaleProfile).toBe('rx');
  });

  test('a link on a value-mode profile without Link Units reads in the profile unit', () => {
    const wm = mixedMap();
    wm.links[1].units = undefined;
    // Link 0 (default scale) has no units either: it keeps the panel chain.
    wm.links[0].units = undefined;
    wm.settings.link.defaultUnits = 'bps';
    const { container, unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(scaleFacts(container).labels).toEqual(['60  b/s', '-23  dBm', '10  b/s', '-45  dBm']);
    unmount();

    // A percent-mode profile has no unit to lend: the panel chain applies.
    setProfiles(wm, [opticalProfile({ mode: 'percent' })]);
    const again = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(scaleFacts(again.container).labels[1]).toBe('-23  b/s');
  });

  test('"Toggle all as Percentage" leaves a value-mode profile link on its value', () => {
    const wm = mixedMap();
    wm.settings.link.showAllWithPercentage = true;
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(scaleFacts(container).labels).toEqual(['60.00%', '-23  dBm', '10.00%', '-45  dBm']);
  });

  test('the tooltip of a signed profile link shows its readings and no capacity rows', () => {
    const wm = mixedMap();
    wm.links[1].sides.A.bandwidth = 1000;
    wm.links[1].sides.Z.bandwidth = 1000;
    render(<WeathermapPanel {...panelProps(wm)} />);
    const tip = () => {
      const text = screen.getByTestId('weathermap-link-tooltip').textContent;
      return text;
    };
    fireEvent.mouseMove(screen.getAllByTestId('link')[1].querySelector('polyline')!, { clientX: 100, clientY: 150 });
    expect(tip()).toContain('-23  dBm');
    expect(tip()).toContain('-45  dBm');
    expect(tip()).not.toContain('Bandwidth');
    expect(tip()).not.toContain('Throughput');
    fireEvent.mouseOut(screen.getAllByTestId('link')[1].querySelector('polyline')!);
    // The traffic link keeps its capacity rows.
    const traffic = screen.getAllByTestId('link')[0].querySelector('polyline')!;
    fireEvent.mouseMove(traffic, { clientX: 100, clientY: 150 });
    expect(tip()).toContain('Bandwidth');
    // Leave the link, so the tooltip's chart doesn't update after the test.
    fireEvent.mouseOut(traffic);
    expect(screen.queryByTestId('weathermap-link-tooltip')).toBeNull();
  });

  test('timeline scrubbing keeps each link on its own profile', () => {
    const wm = mixedMap();
    wm.settings.link.timeline = { enabled: true };
    bind(wm, 0, { query: 'traffic', bandwidth: 100 }, { query: 'traffic', bandwidth: 100 });
    bind(wm, 1, { query: 'rx-a' }, { query: 'rx-z' });
    const frame = (refId: string, name: string, values: Array<number | null>) =>
      toDataFrame({
        refId,
        fields: [
          { name: 'Time', values: [1200, 2000] },
          { name: 'Value', values, config: { displayNameFromDS: name } },
        ],
      });
    const data = [frame('A', 'rx-a', [-38, -23]), frame('B', 'rx-z', [null, -20]), frame('C', 'traffic', [30, 60])];
    const { container } = render(<WeathermapPanel {...panelProps(wm, data)} />);
    expect(scaleFacts(container).labels).toEqual(['60  b/s', '-23  dBm', '60  b/s', '-20  dBm']);

    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowLeft', keyCode: 37 });
    expect(screen.getByTestId('weathermap-timeline').firstElementChild!.textContent).toBe('1970-01-01 00:00:01');

    // The optical link: -38 dBm at A, and Z has no sample yet, so n/a in
    // the plain color. The traffic link reads its sample at that time.
    const facts = scaleFacts(container);
    expect(facts.labels).toEqual(['30  b/s', '-38  dBm', '30  b/s', 'n/a']);
    expect(facts.links).toEqual([
      { strokes: ['#222222', '#222222'], arrows: ['#222222', '#222222'] },
      { strokes: [P.orange, plainColor(wm)], arrows: [P.orange, plainColor(wm)] },
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Live' }));
    expect(scaleFacts(container).labels).toEqual(['60  b/s', '-23  dBm', '60  b/s', '-20  dBm']);
  });
});

describe('scale profiles: the legend (#469)', () => {
  test('one block per profile in use, in profile order, after the default block', () => {
    const wm = mixedMap();
    setProfiles(wm, [
      { id: 'pon', name: 'PON B+', mode: 'value', unit: 'dBm', signedValues: true, thresholds: opticalThresholds() },
      opticalProfile({ legend: { title: 'Rx power' } }),
      { id: 'unused', name: 'Unused', thresholds: percentScale() },
      { id: 'hidden', name: 'Hidden', legend: { show: false }, thresholds: percentScale() },
    ]);
    // Link 0 stays on the default scale. Add a third link on "pon", and a
    // fourth on "hidden": colored by it, but its legend block is switched off.
    wm.links.push({ ...structuredClone(wm.links[1]), id: 'profile-link-2' });
    assignProfile(wm, 2, 'pon');
    wm.links.push({ ...structuredClone(wm.links[1]), id: 'profile-link-3' });
    assignProfile(wm, 3, 'hidden');
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);

    expect(legendBlocks(container)).toEqual([
      {
        title: 'Traffic Load',
        rows: [
          ['0% - 25%', '#111111'],
          ['25% - 50%', '#222222'],
          ['50% - 75%', '#333333'],
          ['75% - 100%', '#444444'],
        ],
      },
      // The profile's name is its legend title unless it sets one.
      {
        title: 'PON B+',
        rows: [
          ['-100 dBm to -41 dBm', P.red],
          ['-41 dBm to -36 dBm', P.orange],
          ['-36 dBm to 0 dBm', P.green],
          ['≥ 0 dBm', P.purple],
        ],
      },
      {
        title: 'Rx power',
        rows: [
          ['-100 dBm to -41 dBm', P.red],
          ['-41 dBm to -36 dBm', P.orange],
          ['-36 dBm to 0 dBm', P.green],
          ['≥ 0 dBm', P.purple],
        ],
      },
    ]);
    // One column at the default block's place, kept inside the panel: it
    // scrolls rather than spilling past the panel's edge.
    const stack = screen.getByTestId('color-scale-stack');
    expect(emotionStyle(stack)).toEqual(
      expect.objectContaining({
        position: 'relative',
        'flex-direction': 'column',
        overflow: 'auto',
        top: `${wm.settings.scale.position.y}%`,
        left: `${wm.settings.scale.position.x}%`,
        'max-height': `calc(${100 - wm.settings.scale.position.y}% - 8px)`,
        'max-width': `calc(${100 - wm.settings.scale.position.x}% - 8px)`,
      })
    );
    // The blocks inside take no position of their own.
    Array.from(stack.children).forEach((block) => {
      expect(emotionStyle(block)).toEqual(expect.objectContaining({ top: '0', left: '0', 'flex-shrink': '0' }));
    });
  });

  test('profile blocks are compact and the stack has a backing; the default block keeps its bands', () => {
    const bandHeights = (block: Element) =>
      Array.from(block.querySelectorAll('[data-testid="scale-item"]')).map(
        (row) => emotionStyle(row.firstElementChild!).height
      );
    // The same map without profiles in use: the default block's bands.
    const plain = mixedMap();
    delete (plain.links[1] as unknown as Record<string, unknown>).scaleProfile;
    const before = render(<WeathermapPanel {...panelProps(plain)} />);
    const defaultBands = bandHeights(before.container.querySelector('[data-testid="color-scale"]')!);
    before.unmount();

    const wm = mixedMap();
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    const [defaultBlock, profileBlock] = Array.from(container.querySelectorAll('[data-testid="color-scale"]'));
    expect(bandHeights(defaultBlock)).toEqual(defaultBands);
    // Every profile band at the minimum height: threshold font size + 4.
    const min = `${wm.settings.scale.fontSizing.threshold + 4}px`;
    expect(bandHeights(profileBlock)).toEqual(Array(4).fill(min));
    // The stack is backed in the panel background color, so links under it
    // don't cross its text.
    expect(emotionStyle(screen.getByTestId('color-scale-stack')).background.toLowerCase()).toBe(
      wm.settings.panel.backgroundColor.toLowerCase()
    );
  });

  test('the stack fades each edge that has blocks hidden past it, top and bottom', () => {
    const wm = mixedMap();
    render(<WeathermapPanel {...panelProps(wm)} />);
    const stack = screen.getByTestId('color-scale-stack');
    // jsdom has no layout: give the stack a scrollable height by hand.
    const size = (scrollHeight: number, clientHeight: number, scrollTop: number) => {
      Object.defineProperty(stack, 'scrollHeight', { value: scrollHeight, configurable: true });
      Object.defineProperty(stack, 'clientHeight', { value: clientHeight, configurable: true });
      Object.defineProperty(stack, 'scrollTop', { value: scrollTop, configurable: true });
      fireEvent.scroll(stack);
    };
    const edges = () => [stack.getAttribute('data-more-above'), stack.getAttribute('data-more-below')];
    // Everything fits: no fade.
    expect(edges()).toEqual([null, null]);
    // At the top, more below.
    size(600, 300, 0);
    expect(edges()).toEqual([null, 'true']);
    // Scrolled part way: blocks are hidden past both edges.
    size(600, 300, 150);
    expect(edges()).toEqual(['true', 'true']);
    // At the end: only the top edge hides a block.
    size(600, 300, 300);
    expect(edges()).toEqual(['true', null]);
  });

  test('the stack scrolls with a thin scrollbar in theme colors and soft edges sized by the theme (#528)', () => {
    const wm = mixedMap();
    render(<WeathermapPanel {...panelProps(wm)} />);
    const css = (normalizeRender(screen.getByTestId('color-scale-stack')).getAttribute('css') ?? '')
      .replace(/\s+/g, ' ')
      .replace(/\( /g, '(')
      .replace(/ \)/g, ')');
    // The panel draws with Grafana's own theme (dark by default here).
    const grafana = createTheme();
    // No native scrollbar: a thin one in the theme's border color.
    expect(emotionStyle(screen.getByTestId('color-scale-stack'))).toEqual(
      expect.objectContaining({
        'scrollbar-width': 'thin',
        'scrollbar-color': `${grafana.colors.border.strong} transparent`,
      })
    );
    // Each edge fades over theme.spacing(3) only while blocks are hidden past it.
    const fade = grafana.spacing(3);
    expect(css).toContain(`&[data-more-above='true'] { --nwm-legend-fade-top: ${fade}; }`);
    expect(css).toContain(`&[data-more-below='true'] { --nwm-legend-fade-bottom: ${fade}; }`);
    expect(css).toMatch(
      /mask-image: linear-gradient\(to bottom, transparent 0(px)?, black var\(--nwm-legend-fade-top\), black calc\(100% - var\(--nwm-legend-fade-bottom\)\), transparent 100%\)/
    );
  });

  // Template variables (#565) resolve on a profile as on the default scale:
  // in each block's title and in a profile link's own Link Units.
  test('template variables resolve in every block title and in a profile link units', () => {
    const wm = mixedMap();
    wm.settings.scale.title = 'Traffic $site';
    setProfiles(wm, [opticalProfile({ legend: { title: 'Rx power $site' } })]);
    wm.links[1].units = '$rxunit';
    const vars: Record<string, string> = { $site: 'east', $rxunit: 'dBm' };
    const replaceVariables = (s: string) => s.replace(/\$\w+/g, (v) => vars[v] ?? v);
    const { container } = render(<WeathermapPanel {...panelProps(wm)} replaceVariables={replaceVariables} />);
    expect(legendBlocks(container).map((b) => b.title)).toEqual(['Traffic east', 'Rx power east']);
    expect(scaleFacts(container).labels).toEqual(['60  b/s', '-23  dBm', '10  b/s', '-45  dBm']);
  });

  test('a long profile title is one line, cut with an ellipsis, with the full text on hover', () => {
    const wm = mixedMap();
    const long = 'ZR+ coherent 400G long-haul optics (C-band, amplified spans)';
    setProfiles(wm, [opticalProfile({ legend: { title: long } })]);
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    const [defaultTitle, profileTitle] = Array.from(container.querySelectorAll('[data-testid="color-scale"]')).map(
      (b) => b.firstElementChild!
    );
    expect(profileTitle.textContent).toBe(long);
    expect(profileTitle.getAttribute('title')).toBe(long);
    expect(emotionStyle(profileTitle)).toEqual(
      expect.objectContaining({ 'white-space': 'nowrap', overflow: 'hidden', 'text-overflow': 'ellipsis' })
    );
    // The default block's title is as before: no tooltip, no clamp.
    expect(defaultTitle.hasAttribute('title')).toBe(false);
    expect(emotionStyle(defaultTitle)['text-overflow']).toBeUndefined();
  });

  test('a value-mode profile without signed values labels its bands like the default does', () => {
    const wm = mixedMap();
    setProfiles(wm, [
      {
        id: 'rx',
        name: 'Temperature',
        mode: 'value',
        unit: 'celsius',
        thresholds: [
          { percent: 70, color: '#cc0000' },
          { percent: 0, color: '#00cc00' },
        ],
      },
    ]);
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(legendBlocks(container)[1]).toEqual({
      title: 'Temperature',
      rows: [
        ['0 °C – 70 °C', '#00cc00'],
        ['70 °C+', '#cc0000'],
      ],
    });
  });

  test('a map whose links all use profiles shows only their blocks, not the unused default (#588)', () => {
    const wm = mixedMap();
    assignProfile(wm, 0, 'rx');
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(legendBlocks(container).map((b) => b.title)).toEqual(['Optical Rx']);
    // Still in the stack, so it keeps its backing and is fitted into the panel.
    expect(screen.getByTestId('color-scale-stack').children).toHaveLength(1);
  });

  test('the default block stays, first, while any link uses the default scale (#588)', () => {
    const { container } = render(<WeathermapPanel {...panelProps(mixedMap())} />);
    expect(legendBlocks(container).map((b) => b.title)).toEqual(['Traffic Load', 'Optical Rx']);
  });

  test('links only on profiles with their legend switched off: no legend block at all (#588)', () => {
    const wm = mixedMap();
    setProfiles(wm, [opticalProfile({ legend: { show: false } })]);
    assignProfile(wm, 0, 'rx');
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(legendBlocks(container)).toEqual([]);
    expect(screen.queryByTestId('color-scale-stack')).toBeNull();
  });

  test('a map with profiles and no links keeps the default block alone, as before (#588)', () => {
    const wm = mixedMap();
    wm.links = [];
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(legendBlocks(container).map((b) => b.title)).toEqual(['Traffic Load']);
    expect(screen.queryByTestId('color-scale-stack')).toBeNull();
  });

  test('profiles no link uses add no legend block and no wrapper', () => {
    const wm = mixedMap();
    assignProfile(wm, 1, undefined);
    delete (wm.links[1] as unknown as Record<string, unknown>).scaleProfile;
    const { container } = render(<WeathermapPanel {...panelProps(wm)} />);
    expect(legendBlocks(container).map((b) => b.title)).toEqual(['Traffic Load']);
    expect(screen.queryByTestId('color-scale-stack')).toBeNull();
  });
});

describe('scale profiles: saved maps without them do not change (#469)', () => {
  // Rendered side by side: the same map with and without profiles that no
  // link uses must produce the same DOM (SVG, legend, timeline row).
  const compare = (withProfiles: unknown) => {
    const base = () => {
      const wm = mixedMap();
      delete (wm.links[1] as unknown as Record<string, unknown>).scaleProfile;
      delete (wm as unknown as Record<string, unknown>).scaleProfiles;
      wm.settings.link.gradientColor = true;
      wm.settings.animation = { enabled: true };
      return wm;
    };
    const a = render(<WeathermapPanel {...panelProps(base())} />);
    const without = snapshotOf(a.container);
    a.unmount();
    const wm = base();
    setProfiles(wm, withProfiles);
    const b = render(<WeathermapPanel {...panelProps(wm)} />);
    const withThem = snapshotOf(b.container);
    b.unmount();
    expect(withThem).toBe(without);
  };

  test('an empty profile list', () => compare([]));
  test('profiles that no link uses', () => compare([opticalProfile(), { id: 'pon', name: 'PON', thresholds: [] }]));

  test('a current map with profiles is not migrated or written back', () => {
    const wm = mixedMap();
    expect(needsMigration(wm)).toBe(false);
    const onOptionsChange = jest.fn();
    render(<WeathermapPanel {...panelProps(wm, series(), onOptionsChange)} />);
    expect(onOptionsChange).not.toHaveBeenCalled();
  });
});
