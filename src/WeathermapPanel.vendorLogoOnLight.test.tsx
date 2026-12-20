// A plain vendor logo in a light brand colour, or the light neutral used where
// the brand colour is too dark for dark maps, fades into a light map (#722).
// On a light map the panel draws such a logo from its darker variant in
// icons/vendors/onlight/; everything else is drawn as saved. "Light" is read
// the way the node labels and the colour-scale legend read the map's own
// background colour.
import React from 'react';
import {
  dateTime,
  FieldType,
  getDefaultRelativeTimeRange,
  getTimeZone,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Icon, SimpleOptions, Weathermap } from './types';
import { handleVersionedStateUpdates } from './utils';
import { getData, theme } from './testData';
import { deepFreeze } from './test/deepFreeze';

const ICONS = 'public/plugins/tamirsuliman-weathermap-panel/icons/';
const LIGHT = '#ffffff';
const DARK = '#181b1f';

const icon = (src: string, name: string): Icon => ({
  src,
  name,
  size: { width: 40, height: 40 },
  padding: { vertical: 0, horizontal: 0 },
  drawInside: false,
});

// A map with one node per icon, on the given background.
const map = (background: string, ...icons: Icon[]): Weathermap => {
  const wm: Weathermap = JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(theme), theme)));
  wm.links = [];
  wm.nodes = icons.map((nodeIcon, i) => ({
    ...JSON.parse(JSON.stringify(wm.nodes[0])),
    id: `n${i}`,
    label: `N${i}`,
    position: [100 + i * 120, 200],
    nodeIcon,
  }));
  wm.settings.panel.backgroundColor = background;
  return wm;
};

const props = (weathermap: Weathermap) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 800,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const iconHrefs = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('image')).map((i) => i.getAttribute('href'));

const vendor = (name: string) => icon(`${ICONS}vendors/${name}.svg`, `vendors/${name}`);

describe('plain vendor logos on light maps (#722)', () => {
  test('a light map draws a logo that has a light-map variant from the variant, and one without as saved', () => {
    const { container } = render(
      <WeathermapPanel {...props(deepFreeze(map(LIGHT, vendor('cisco'), vendor('mikrotik'), vendor('checkpoint'))))} />
    );

    expect(iconHrefs(container)).toEqual([
      `${ICONS}vendors/onlight/cisco.svg`,
      `${ICONS}vendors/onlight/mikrotik.svg`,
      `${ICONS}vendors/checkpoint.svg`,
    ]);
  });

  test('a dark map draws every logo as saved', () => {
    const { container } = render(
      <WeathermapPanel {...props(deepFreeze(map(DARK, vendor('cisco'), vendor('mikrotik'), vendor('checkpoint'))))} />
    );

    expect(iconHrefs(container)).toEqual([
      `${ICONS}vendors/cisco.svg`,
      `${ICONS}vendors/mikrotik.svg`,
      `${ICONS}vendors/checkpoint.svg`,
    ]);
  });

  test.each([
    ['a device icon', vendor('cisco-router')],
    ['an icon from another set', icon(`${ICONS}cisco/router.svg`, 'cisco/router')],
    ['a custom URL', icon('https://example.com/icons/vendors/cisco.svg', 'custom_icon')],
    ['a custom URL with the bundled name', icon('https://example.com/cisco.svg', 'vendors/cisco')],
    ["another plugin's copy", icon('public/plugins/other-panel/icons/vendors/cisco.svg', 'vendors/cisco')],
  ])('control: %s is drawn as saved on a light map', (_what, saved) => {
    const { container } = render(<WeathermapPanel {...props(deepFreeze(map(LIGHT, saved)))} />);

    expect(iconHrefs(container)).toEqual([saved.src]);
  });

  test('a background image takes its colour part: light colour, variant; dark colour, as saved', () => {
    const light = render(
      <WeathermapPanel {...props(deepFreeze(map(`image|${LIGHT}|https://example.com/bg.png`, vendor('nvidia'))))} />
    );
    expect(iconHrefs(light.container)).toEqual([`${ICONS}vendors/onlight/nvidia.svg`]);
    light.unmount();

    const dark = render(
      <WeathermapPanel {...props(deepFreeze(map(`image|${DARK}|https://example.com/bg.png`, vendor('nvidia'))))} />
    );
    expect(iconHrefs(dark.container)).toEqual([`${ICONS}vendors/nvidia.svg`]);
  });

  test('changing the map background in the editor switches the logo in place, without remounting the panel', () => {
    const { container, rerender } = render(<WeathermapPanel {...props(deepFreeze(map(DARK, vendor('ubiquiti'))))} />);
    const panel = container.firstElementChild;
    const svg = container.querySelector('svg');
    expect(iconHrefs(container)).toEqual([`${ICONS}vendors/ubiquiti.svg`]);

    rerender(<WeathermapPanel {...props(deepFreeze(map(LIGHT, vendor('ubiquiti'))))} />);
    expect(iconHrefs(container)).toEqual([`${ICONS}vendors/onlight/ubiquiti.svg`]);

    rerender(<WeathermapPanel {...props(deepFreeze(map(DARK, vendor('ubiquiti'))))} />);
    expect(iconHrefs(container)).toEqual([`${ICONS}vendors/ubiquiti.svg`]);
    expect(container.firstElementChild).toBe(panel);
    expect(container.querySelector('svg')).toBe(svg);
  });

  // The icon the editor's picker saves for a choice (NodeForm's handleIconChange):
  // the size the node already has is kept.
  const picked = (choice: string): Icon => icon(choice === 'custom_icon' ? '' : `${ICONS}${choice}.svg`, choice);

  test.each([
    [
      'light',
      LIGHT,
      [
        `${ICONS}vendors/onlight/cisco.svg`,
        `${ICONS}vendors/cisco-router.svg`,
        `${ICONS}networking/biometric-reader.svg`,
        null,
        '/public/img/grafana_icon.svg',
        `${ICONS}vendors/onlight/mikrotik.svg`,
        `${ICONS}vendors/checkpoint.svg`,
      ],
    ],
    [
      'dark',
      DARK,
      [
        `${ICONS}vendors/cisco.svg`,
        `${ICONS}vendors/cisco-router.svg`,
        `${ICONS}networking/biometric-reader.svg`,
        null,
        '/public/img/grafana_icon.svg',
        `${ICONS}vendors/mikrotik.svg`,
        `${ICONS}vendors/checkpoint.svg`,
      ],
    ],
  ])(
    'picking icons in the editor on a %s map redraws the node at once, without remounting the panel',
    (_m, bg, want) => {
      const steps: Icon[] = [
        picked('vendors/cisco'),
        picked('vendors/cisco-router'),
        picked('networking/biometric-reader'),
        picked('custom_icon'),
        { ...picked('custom_icon'), src: '/public/img/grafana_icon.svg' },
        picked('vendors/mikrotik'),
        picked('vendors/checkpoint'),
      ];
      const { container, rerender } = render(
        <WeathermapPanel {...props(deepFreeze(map(bg, picked('vendors/juniper'))))} />
      );
      const panel = container.firstElementChild;
      const svg = container.querySelector('svg');

      const seen = steps.map((step) => {
        rerender(<WeathermapPanel {...props(deepFreeze(map(bg, step)))} />);
        const hrefs = iconHrefs(container);
        expect(hrefs.length).toBeLessThanOrEqual(1);
        return hrefs[0] ?? null;
      });

      expect(seen).toEqual(want);
      expect(container.firstElementChild).toBe(panel);
      expect(container.querySelector('svg')).toBe(svg);
    }
  );
});

// An icon drawn inside its node's box sits on the box's fill, not on the map:
// its version is read from the fill as painted (a status colour included),
// laid over the map where it is see-through. A box with no fill shows the map.
describe('plain vendor logos drawn inside the node box (#722)', () => {
  const inside = (name: string): Icon => ({ ...vendor(name), drawInside: true });

  // A map of nodes, each with its icon and box fill.
  const boxes = (background: string, ...nodes: Array<[Icon, string]>): Weathermap => {
    const wm = map(background, ...nodes.map(([i]) => i));
    wm.nodes.forEach((n, i) => (n.colors.background = nodes[i][1]));
    return wm;
  };

  test('an inside icon on a dark box on a white map keeps the plain logo; an outside one follows the map', () => {
    const { container } = render(
      <WeathermapPanel
        {...props(deepFreeze(boxes(LIGHT, [inside('mikrotik'), '#444444'], [vendor('mikrotik'), '#444444'])))}
      />
    );

    expect(iconHrefs(container)).toEqual([`${ICONS}vendors/mikrotik.svg`, `${ICONS}vendors/onlight/mikrotik.svg`]);
  });

  test('an inside icon on a light box on a dark map takes the variant; an outside one follows the map', () => {
    const { container } = render(
      <WeathermapPanel
        {...props(deepFreeze(boxes(DARK, [inside('cisco'), '#f0f0f0'], [vendor('cisco'), '#f0f0f0'])))}
      />
    );

    expect(iconHrefs(container)).toEqual([`${ICONS}vendors/onlight/cisco.svg`, `${ICONS}vendors/cisco.svg`]);
  });

  test.each([
    ['transparent', 'transparent'],
    ['fully transparent rgba', 'rgba(0, 0, 0, 0)'],
    ['fully transparent hex', '#00000000'],
  ])('a %s box shows the map: the inside icon follows the map', (_what, fill) => {
    const light = render(<WeathermapPanel {...props(deepFreeze(boxes(LIGHT, [inside('nvidia'), fill])))} />);
    expect(iconHrefs(light.container)).toEqual([`${ICONS}vendors/onlight/nvidia.svg`]);
    light.unmount();

    const dark = render(<WeathermapPanel {...props(deepFreeze(boxes(DARK, [inside('nvidia'), fill])))} />);
    expect(iconHrefs(dark.container)).toEqual([`${ICONS}vendors/nvidia.svg`]);
  });

  test('a see-through box fill is read laid over the map, not over the panel colour', () => {
    // 30% black over white is a light grey (#b3b3b3): the variant reads there.
    const { container } = render(
      <WeathermapPanel
        {...props(
          deepFreeze(boxes(LIGHT, [inside('ubiquiti'), '#0000004d'], [inside('ubiquiti'), 'rgba(0, 0, 0, 0.3)']))
        )}
      />
    );

    expect(iconHrefs(container)).toEqual([
      `${ICONS}vendors/onlight/ubiquiti.svg`,
      `${ICONS}vendors/onlight/ubiquiti.svg`,
    ]);
  });

  test('a node status that changes the box fill switches the inside icon, without remounting the panel', () => {
    const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
    const withStatus = (value: number) =>
      ({
        ...props(
          deepFreeze(
            (() => {
              const wm = boxes(DARK, [inside('mikrotik'), '#444444']);
              const n = wm.nodes[0];
              n.statusQuery = 'status';
              n.statusValueMappings = [
                { value: 1, color: '#f2f2f2' },
                { value: 2, color: '#202020' },
              ];
              n.nodeStatusColorTarget = 'background';
              return wm;
            })()
          )
        ),
        timeRange,
        data: {
          state: LoadingState.Done,
          timeRange,
          series: [
            toDataFrame({
              fields: [
                { name: 'Time', type: FieldType.time, values: [1000, 2000] },
                { name: 'status', type: FieldType.number, values: [value, value] },
              ],
            }),
          ],
        },
      }) as unknown as PanelProps<SimpleOptions>;

    const { container, rerender } = render(<WeathermapPanel {...withStatus(1)} />);
    const panel = container.firstElementChild;
    const svg = container.querySelector('svg');
    expect(container.querySelector('rect')?.getAttribute('fill')).toBe('#f2f2f2');
    expect(iconHrefs(container)).toEqual([`${ICONS}vendors/onlight/mikrotik.svg`]);

    rerender(<WeathermapPanel {...withStatus(2)} />);
    expect(iconHrefs(container)).toEqual([`${ICONS}vendors/mikrotik.svg`]);

    rerender(<WeathermapPanel {...withStatus(1)} />);
    expect(iconHrefs(container)).toEqual([`${ICONS}vendors/onlight/mikrotik.svg`]);
    expect(container.firstElementChild).toBe(panel);
    expect(container.querySelector('svg')).toBe(svg);
  });
});
