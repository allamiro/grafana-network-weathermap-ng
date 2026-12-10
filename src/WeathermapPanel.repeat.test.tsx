// Repeated and duplicated panels. A panel repeated by a variable (one map per
// site) and a duplicated panel carry the same saved map: the same map id and
// the same link ids. Each copy must resolve variables against its own repeat
// value and paint with its own SVG gradients and grid pattern.
import React from 'react';
import { FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { locationService, setTemplateSrv, TemplateSrv } from '@grafana/runtime';
import { fireEvent, render, within } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const GREEN = '#00ff00';
const RED = '#ff0000';

const series = (values: Record<string, number>) => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      ...Object.entries(values).map(([name, v]) => ({ name, type: FieldType.number, values: [v, v] })),
    ],
  }),
];

const panelProps = (wm: Weathermap, values: Record<string, number>, extra: Partial<PanelProps<SimpleOptions>> = {}) =>
  ({
    id: 7,
    data: { state: LoadingState.Done, series: series(values), timeRange: undefined },
    timeRange: { from: 1000, to: 2000 },
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
    ...extra,
  }) as unknown as PanelProps<SimpleOptions>;

// Render several panels into ONE document, as a dashboard does.
const renderPanels = (...panels: Array<PanelProps<SimpleOptions>>) => {
  const { container } = render(
    <>
      {panels.map((p, i) => (
        <div key={i} data-panel={i}>
          <WeathermapPanel {...p} />
        </div>
      ))}
    </>
  );
  return panels.map((_, i) => container.querySelector(`[data-panel="${i}"] svg[id^="nw-"]`) as SVGSVGElement);
};

// What the browser paints for url(#id): the FIRST element in the whole
// document with that id, wherever it is.
const paintServer = (ref: string | null) => {
  const m = /^url\(#(.+)\)$/.exec(ref ?? '');
  return m ? document.getElementById(m[1]) : null;
};
// Every url(#…) paint reference in the panel (attribute selectors on url(#
// values are unreliable in jsdom, so read the attributes directly).
const referencesIn = (svg: SVGSVGElement) =>
  Array.from(svg.querySelectorAll('*')).flatMap((el) =>
    ['fill', 'stroke'].map((a) => el.getAttribute(a)).filter((v): v is string => !!v && v.startsWith('url(#'))
  );

describe('duplicated or repeated panels with the same link ids', () => {
  let getSearchSpy: jest.SpyInstance | undefined;
  afterEach(() => getSearchSpy?.mockRestore());

  // The same map in both panels: gradient colouring on, colour by value, so
  // each panel's link colour follows its own data.
  const sharedMap = () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.settings.link.gradientColor = true;
    wm.settings.colorScaleMode = 'value';
    wm.scale = [
      { percent: 0, color: GREEN },
      { percent: 50, color: RED },
    ];
    wm.links[0].sides.A.query = 'traffic';
    wm.links[0].sides.Z.query = 'traffic';
    return wm;
  };

  test('each panel paints its links with its own gradients', () => {
    const [quiet, busy] = renderPanels(
      panelProps(sharedMap(), { traffic: 10 }),
      panelProps(sharedMap(), { traffic: 90 })
    );

    for (const [svg, colour] of [
      [quiet, GREEN],
      [busy, RED],
    ] as const) {
      const refs = referencesIn(svg);
      // Line halves and arrow heads all sample a gradient.
      expect(refs.length).toBeGreaterThanOrEqual(4);
      for (const ref of refs) {
        const gradient = paintServer(ref);
        expect(gradient).not.toBeNull();
        // The gradient the browser picks lives in THIS panel...
        expect(svg.contains(gradient)).toBe(true);
        // ...and carries this panel's colour.
        const stops = Array.from(gradient!.querySelectorAll('stop')).map((s) => s.getAttribute('stop-color'));
        expect(stops.every((c) => c === colour)).toBe(true);
      }
    }
  });

  test('each panel draws grid guides with its own grid size', () => {
    getSearchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=7'));
    const withGrid = (size: number) => {
      const wm = sharedMap();
      wm.settings.link.gradientColor = false;
      wm.settings.panel.grid = { enabled: true, size, guidesEnabled: true };
      return wm;
    };
    const [fine, coarse] = renderPanels(panelProps(withGrid(10), {}), panelProps(withGrid(40), {}));

    for (const [svg, size] of [
      [fine, '10'],
      [coarse, '40'],
    ] as const) {
      const refs = referencesIn(svg);
      expect(refs).toHaveLength(1);
      const pattern = paintServer(refs[0]);
      expect(svg.contains(pattern)).toBe(true);
      expect(pattern!.getAttribute('width')).toBe(size);
    }
  });

  test('ids stay unique across the document and every reference resolves', () => {
    const svgs = renderPanels(panelProps(sharedMap(), { traffic: 10 }), panelProps(sharedMap(), { traffic: 90 }));
    const ids = Array.from(document.querySelectorAll('svg [id]')).map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const svg of svgs) {
      for (const ref of referencesIn(svg)) {
        expect(svg.contains(paintServer(ref))).toBe(true);
      }
    }
  });
});

describe('panel repeated by a variable', () => {
  // The dashboard-wide value of $site is "All" (both sites); each repeat's
  // replaceVariables resolves $site to that repeat's own site.
  beforeAll(() => {
    setTemplateSrv({
      replace: (s: string) => s.replace(/\$site/g, '{atl,nyc}'),
    } as unknown as TemplateSrv);
  });
  afterAll(() => setTemplateSrv(undefined as unknown as TemplateSrv));

  const siteMap = () => {
    const wm = handleVersionedStateUpdates(getData(theme), theme);
    wm.nodes[0].label = 'core-$site';
    wm.links[0].sides.A.query = 'traffic-$site';
    wm.links[0].sides.A.bandwidth = 100;
    wm.links[0].units = 'percent';
    wm.links[0].sides.A.dashboardLink = '/d/site?var-site=$site';
    return wm;
  };
  const repeat = (site: string) =>
    panelProps(
      siteMap(),
      { 'traffic-atl': 11, 'traffic-nyc': 77 },
      { replaceVariables: (s: string) => s.replace(/\$site/g, site) }
    );

  test("each repeat shows its own site's node label and link value", () => {
    const [atl, nyc] = renderPanels(repeat('atl'), repeat('nyc'));

    expect(atl.textContent).toContain('core-atl');
    expect(atl.textContent).toContain('11 %');
    expect(atl.textContent).not.toContain('{atl,nyc}');

    expect(nyc.textContent).toContain('core-nyc');
    expect(nyc.textContent).toContain('77 %');
    expect(nyc.textContent).not.toContain('{atl,nyc}');
  });

  test("clicking a link opens the repeat's own drill-down link", () => {
    const open = jest.spyOn(window, 'open').mockImplementation(() => null);
    const [, nyc] = renderPanels(repeat('atl'), repeat('nyc'));
    fireEvent.click(
      within(nyc as unknown as HTMLElement)
        .getByTestId('link')
        .querySelector('polyline')!
    );
    expect(open).toHaveBeenCalledWith('/d/site?var-site=nyc', '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  test('without replaceVariables the global template service still resolves variables', () => {
    const [panel] = renderPanels(panelProps(siteMap(), {}));
    expect(panel.textContent).toContain('core-{atl,nyc}');
  });
});
