// Hostile-data render matrix: shapes that have crashed the panel in the wild
// (#178 was one instance) or can appear via hand-edited/provisioned
// dashboards. The panel must render — degraded, never thrown.
import React from 'react';
import {
  getDefaultRelativeTimeRange,
  StandardEditorProps,
  getTimeZone,
  locationUtil,
  LoadingState,
  PanelProps,
  toDataFrame,
} from '@grafana/data';
import { config, locationService } from '@grafana/runtime';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { Anchor, SimpleOptions, Weathermap } from 'types';
import { getData, getData2, theme } from 'testData';
import { handleVersionedStateUpdates, isSafeUrl, sanitizeImageSource } from 'utils';
import { corpusMap } from './test/corpusMap';
import { ExportForm } from './forms/ExportForm';

const renderPanel = (
  series: unknown[],
  mutate?: (wm: Weathermap) => void,
  onOptionsChange: (o: unknown) => void = () => {}
) => {
  const wm = getData(theme);
  wm.links[0].sides.A.query = 'A QUERY';
  wm.links[0].sides.Z.query = 'Z QUERY';
  wm.nodes.forEach((n) => (n.statusQuery = 'STATUS X'));
  if (mutate) {
    mutate(wm);
  }
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    transparent: false,
    width: 600,
    height: 400,
    fieldConfig: {},
    renderCounter: 1,
    title: 'T',
    eventBus: {},
    onOptionsChange,
  } as unknown as PanelProps<SimpleOptions>;
  return { ...render(<WeathermapPanel {...props} />), props };
};

const expectRendered = () => expect(screen.getAllByTestId('link').length).toBeGreaterThan(0);

const goodFrame = (name: string, values: number[] = [1, 2, 3]) =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', values: values.map((_, i) => i * 1000) },
      { name: 'Value', values, config: { displayNameFromDS: name } },
    ],
  });

// Draws a saved map, its options as Grafana hands them over, and unmounts it.
// Returns the markup, with the React id in the panel's SVG ids made the same
// for every render, and the panel's onOptionsChange.
const drawSaved = (weathermap: Weathermap, series: unknown[]) => {
  const onOptionsChange = jest.fn();
  const props = {
    id: 1,
    data: { state: LoadingState.Done, series, timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    width: 600,
    height: 400,
    fieldConfig: {},
    renderCounter: 1,
    title: 'T',
    eventBus: {},
    onOptionsChange,
  } as unknown as PanelProps<SimpleOptions>;
  const { container, unmount } = render(<WeathermapPanel {...props} />);
  const markup = container.innerHTML.replace(/wm-1-r\w+?-/g, 'wm-1-ID-');
  unmount();
  return { markup, onOptionsChange };
};

test('frame with a time field but no value field', () => {
  renderPanel([toDataFrame({ fields: [{ name: 'Time', values: [1, 2, 3] }] })]);
  expectRendered();
});

test('frame with all-NaN values', () => {
  renderPanel([goodFrame('A QUERY', [NaN, NaN, NaN] as unknown as number[])]);
  expectRendered();
});

test('frames with duplicate display names', () => {
  renderPanel([goodFrame('A QUERY'), goodFrame('A QUERY'), goodFrame('Z QUERY')]);
  expectRendered();
});

test('value field without a time field', () => {
  renderPanel([
    toDataFrame({
      refId: 'A',
      fields: [{ name: 'Value', values: [5, 6], config: { displayNameFromDS: 'A QUERY' } }],
    }),
  ]);
  expectRendered();
});

test('link whose queries match no frame', () => {
  renderPanel([goodFrame('SOMETHING ELSE ENTIRELY')]);
  expectRendered();
});

test('zero and negative panel-ish values', () => {
  renderPanel([goodFrame('A QUERY', [0, -100, 0])]);
  expectRendered();
});

test('node icon pointing at a nonexistent bundled icon still renders', () => {
  renderPanel([goodFrame('A QUERY')], (wm) => {
    wm.nodes[0].nodeIcon = {
      src: 'public/plugins/tamirsuliman-weathermap-panel/icons/networking/does-not-exist.svg',
      name: 'networking/does-not-exist',
      size: { width: 40, height: 40 },
      padding: { vertical: 0, horizontal: 0 },
      drawInside: false,
    };
  });
  expectRendered();
});

test('scale with a single threshold and out-of-range utilization', () => {
  renderPanel([goodFrame('A QUERY', [10_000_000_000])], (wm) => {
    wm.scale = [{ percent: 0, color: '#00ff00' }];
    wm.links[0].sides.A.bandwidth = 1; // utilization far above 100%
  });
  expectRendered();
});

// #580: a current-version map whose `scale` is still the old object form,
// {"<percent>": "<color>"}, which the migration converts only for maps saved
// before v14. The panel crashed on it ("scaleThresholds.forEach is not a
// function"). The map is the upgrade corpus's (#559).
describe('a current-version map with the old object scale (#580)', () => {
  const savedObjectScale = () => corpusMap('scale-object-on-v14');
  // The same map with its scale saved as an array, as the migration converts
  // it: the map the panel must draw.
  const savedArrayScale = () => ({
    ...savedObjectScale(),
    scale: [
      { percent: 0, color: '#37872D' },
      { percent: 30, color: '#FADE2A' },
      { percent: 60, color: '#FF9830' },
      { percent: 85, color: '#C4162A' },
    ],
  });
  // One series per bound query, at 10%, 40%, 70% and 90% of the link's
  // bandwidth, so each link side takes a different color of the scale.
  const series = [
    goodFrame('core-1 out', [100_000_000]),
    goodFrame('edge-2 out', [400_000_000]),
    goodFrame('core-1 out 2', [7_000_000_000]),
    goodFrame('edge-3 out', [900_000_000]),
    goodFrame('edge-3 speed', [1_000_000_000]),
  ];

  test('draws exactly as the same map with the scale saved as an array', () => {
    const expected = drawSaved(savedArrayScale(), series).markup;
    // Not vacuous: the four link sides are drawn in the four scale colors,
    // and the legend lists the four bands.
    for (const color of ['#37872D', '#FADE2A', '#FF9830', '#C4162A']) {
      expect(expected).toContain(`fill="${color}"`);
    }
    for (const band of ['0% - 30%', '30% - 60%', '60% - 85%', '85% - 100%']) {
      expect(expected).toContain(band);
    }

    expect(drawSaved(savedObjectScale(), series).markup).toBe(expected);
  });

  test('loading it writes nothing back: the saved map keeps its form until it is edited', () => {
    const saved = savedObjectScale();
    const before = JSON.stringify(saved);

    expect(drawSaved(saved, series).onOptionsChange).not.toHaveBeenCalled();
    expect(JSON.stringify(saved)).toBe(before);
  });
});

test('connection node with fewer than two links (corrupt VIA) does not crash', () => {
  renderPanel([goodFrame('A QUERY')], (wm) => {
    wm.nodes.push({
      ...JSON.parse(JSON.stringify(wm.nodes[0])),
      id: 'dangling-via',
      label: 'C0',
      isConnection: true,
    });
  });
  expectRendered();
});

describe('malformed links and geometry (#198)', () => {
  test('skips links with missing endpoint nodes but renders valid links', () => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      const ghost = { ...JSON.parse(JSON.stringify(wm.nodes[0])), id: 'ghost-node' };
      const mkLink = (a: unknown, z: unknown, id: string) => ({
        ...JSON.parse(JSON.stringify(wm.links[0])),
        id,
        nodes: [a, z],
      });
      // Malformed links FIRST, proving they are skipped rather than aborting
      // processing before the valid link is reached.
      wm.links.unshift(mkLink(ghost, wm.nodes[1], 'missing-source'));
      wm.links.unshift(mkLink(wm.nodes[0], ghost, 'missing-target'));
      wm.links.unshift(mkLink(ghost, ghost, 'missing-both'));
    });
    // Only the one valid link renders; the three malformed ones are skipped.
    expect(screen.getAllByTestId('link')).toHaveLength(1);
  });

  // A hand-edited or partially provisioned link can lack endpoints entirely,
  // not just point at a deleted node (#392). Each shape is tested on its own
  // so one crash cannot hide another.
  test.each([
    ['no nodes array', (l: Record<string, unknown>) => delete l.nodes],
    ['empty nodes array', (l: Record<string, unknown>) => (l.nodes = [])],
    ['only one endpoint', (l: Record<string, unknown>) => (l.nodes = (l.nodes as unknown[]).slice(0, 1))],
    ['a null endpoint', (l: Record<string, unknown>) => (l.nodes = [(l.nodes as unknown[])[0], null])],
  ])('skips a link with %s and renders the valid one', (_shape, breakLink) => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      const partial = { ...JSON.parse(JSON.stringify(wm.links[0])), id: 'partial' };
      breakLink(partial);
      wm.links.unshift(partial);
    });
    expect(screen.getAllByTestId('link')).toHaveLength(1);
  });

  test('a link missing a side is repaired by migration and drawn (control)', () => {
    // needsMigration checks every renderer-required leaf (#232), so a missing
    // side is filled in rather than skipped; this passed before #392 too.
    renderPanel([goodFrame('A QUERY')], (wm) => {
      const partial = { ...JSON.parse(JSON.stringify(wm.links[0])), id: 'no-z-side' };
      delete partial.sides.Z;
      wm.links.unshift(partial);
    });
    expect(screen.getAllByTestId('link')).toHaveLength(2);
  });

  test('overlapping nodes do not emit NaN geometry', () => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      wm.nodes[1].position = [...wm.nodes[0].position] as [number, number];
    });
    expect(screen.getAllByTestId('link').length).toBeGreaterThan(0);
    expect(document.body.innerHTML).not.toContain('NaN');
  });

  // #198 (dc59251): with both link ends anchored at Center on overlapping
  // nodes, the arrow's direction vector has length 0. Without the guard,
  // normalising divides 0/0 and both arrow polygons get NaN points. The
  // default Right/Left anchors keep the ends apart, so Center is what makes
  // the length exactly 0.
  test('a zero-length link does not emit NaN arrow polygons', () => {
    renderPanel([], (wm) => {
      wm.nodes[1].position = [...wm.nodes[0].position] as [number, number];
      wm.links[0].sides.A.anchor = Anchor.Center;
      wm.links[0].sides.Z.anchor = Anchor.Center;
    });
    const polygons = document.querySelectorAll('polygon');
    expect(polygons).toHaveLength(2);
    polygons.forEach((p) => expect(p.getAttribute('points')).not.toContain('NaN'));
  });

  // #339: every one of these came from a real failure mode. `null` and a
  // missing key threw and took down the WHOLE panel; the rest rendered NaN
  // into link points, arrow polygons and gradient axes with no error shown.
  describe.each([
    ['a NaN coordinate', [NaN, 300]],
    ['an Infinity coordinate', [Infinity, 300]],
    ['a short array', [200]],
    ['an empty array', []],
    ['a null position', null],
    ['a missing position', undefined],
    ['a non-array position', {}],
    ['numeric strings', ['200', '300']],
  ])('node with %s (#339)', (_name, position) => {
    const withPosition = (wm: Weathermap) => {
      (wm.nodes[1] as unknown as { position: unknown }).position = position;
    };

    test('renders without throwing, and emits no NaN geometry', () => {
      expect(() => renderPanel([goodFrame('A QUERY')], withPosition)).not.toThrow();
      expect(screen.getAllByTestId('link').length).toBeGreaterThan(0);
      expect(document.body.innerHTML).not.toContain('NaN');
    });

    test('still renders with gradient coloring and grid guides on', () => {
      // These read node positions by paths separate from the link geometry —
      // and the grid-guide rect specifically reads nodes[0], so the malformed
      // value has to go there as well or that path is never actually stressed.
      expect(() =>
        renderPanel([goodFrame('A QUERY')], (wm) => {
          withPosition(wm);
          (wm.nodes[0] as unknown as { position: unknown }).position = position;
          wm.settings.link.gradientColor = true;
          wm.settings.panel.grid.guidesEnabled = true;
        })
      ).not.toThrow();
      expect(document.body.innerHTML).not.toContain('NaN');
    });
  });

  test('a malformed position is never repaired in the saved options', () => {
    // The coercion is render-only: options.weathermap is user data, and a bad
    // coordinate must not be silently overwritten with a guess. This fixture
    // is pre-migration, so the version migration does persist once — what
    // matters is that the position it writes is still the user's original.
    const onOptionsChange = jest.fn();
    renderPanel(
      [goodFrame('A QUERY')],
      (wm) => {
        (wm.nodes[1] as unknown as { position: unknown }).position = null;
      },
      onOptionsChange
    );
    for (const [saved] of onOptionsChange.mock.calls) {
      expect((saved as { weathermap: Weathermap }).weathermap.nodes[1].position).toBeNull();
    }
  });
});

describe('drill-down URLs under a Grafana sub-path', () => {
  const initializeLocation = (appSubUrl: string) =>
    locationUtil.initialize({
      config: { ...config, appSubUrl },
      getTimeRangeForUrl: () => ({ from: 'now-6h', to: 'now' }),
      getVariablesUrlParams: () => ({}),
    });
  let open: jest.SpyInstance;
  beforeEach(() => {
    initializeLocation('/grafana');
    open = jest.spyOn(window, 'open').mockImplementation(() => null);
  });
  afterEach(() => {
    initializeLocation(config.appSubUrl);
    open.mockRestore();
  });

  test.each([
    ['/d/site?var-site=nyc#panel-2', '/grafana/d/site?var-site=nyc#panel-2'],
    ['d/site?var-site=nyc#panel-2', '/grafana/d/site?var-site=nyc#panel-2'],
    ['/grafana/d/site', '/grafana/d/site'],
    ['https://external.example/d/site', 'https://external.example/d/site'],
    ['http://external.example/d/site', 'http://external.example/d/site'],
    ['#panel-2', '#panel-2'],
    ['?var-site=nyc', '?var-site=nyc'],
    ['/explore?left=%7B%7D', '/grafana/explore?left=%7B%7D'],
    ['/a/some-app/page', '/grafana/a/some-app/page'],
    ['/d', '/grafana/d'],
    // Other apps on the same host keep the path they were saved with: a map
    // linking to NetBox beside Grafana at /grafana must not gain /grafana.
    ['/netbox/dcim/devices/1', '/netbox/dcim/devices/1'],
    ['/librenms/device/device=1/', '/librenms/device/device=1/'],
    ['/dashboards-old/x', '/dashboards-old/x'],
    ['public/img/x.svg', 'public/img/x.svg'],
  ])('node URL %s opens %s', (saved, expected) => {
    renderPanel([], (wm) => {
      wm.nodes[0].dashboardLink = saved;
    });
    fireEvent.click(screen.getByText('Node A').closest('g')!);
    expect(open).toHaveBeenCalledWith(expected, '_blank', 'noopener,noreferrer');
  });

  test('link URLs use the same sub-path resolution', () => {
    renderPanel([], (wm) => {
      wm.links[0].sides.A.dashboardLink = '/d/link?var-port=1';
    });
    fireEvent.click(screen.getAllByTestId('link')[0].querySelector('polyline')!);
    expect(open).toHaveBeenCalledWith('/grafana/d/link?var-port=1', '_blank', 'noopener,noreferrer');
  });

  test('same-tab node navigation keeps its target and security options', () => {
    renderPanel([], (wm) => {
      wm.nodes[0].dashboardLink = '/d/site';
      wm.nodes[0].openInSameTab = true;
    });
    fireEvent.click(screen.getByText('Node A').closest('g')!);
    expect(open).toHaveBeenCalledWith('/grafana/d/site', '_self', 'noopener,noreferrer');
  });

  test('root-hosted Grafana keeps root-relative paths', () => {
    initializeLocation('');
    renderPanel([], (wm) => {
      wm.nodes[0].dashboardLink = '/d/site';
    });
    fireEvent.click(screen.getByText('Node A').closest('g')!);
    expect(open).toHaveBeenCalledWith('/d/site', '_blank', 'noopener,noreferrer');
  });
});

// #133 review (d8a582d): dashboard links and icon srcs are user data (and may
// come from template-variable substitution), so unsafe schemes must be dropped
// at the point of use. The fixtures set them directly in saved options, which
// is how a hand-edited or provisioned dashboard would deliver them. Since
// #722 the editor saves what is typed, a bad address included, so this is
// the only guard: every unsafe shape the editor can now save is here.
describe('unsafe URLs never reach the browser (#133, #722)', () => {
  const UNSAFE = [
    'javascript:alert(1)',
    ' JaVaScRiPt:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIi8+',
    '//evil.example/x',
    'localhost:3000/d/abc',
  ];
  // No element anywhere in the page carries an address the panel would refuse.
  const expectNoUnsafeAttribute = () => {
    const unsafe = Array.from(document.querySelectorAll('*')).flatMap((el) =>
      ['href', 'src', 'xlink:href']
        .map((name) => el.getAttribute(name))
        .filter((v): v is string => v !== null && v !== '' && !v.startsWith('#') && !isSafeUrl(v))
    );
    expect(unsafe).toEqual([]);
  };

  let openSpy: jest.SpyInstance;
  beforeEach(() => {
    openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
  });
  afterEach(() => {
    openSpy.mockRestore();
  });

  // View mode: no editPanel in the URL, so a click opens the dashboard link.
  test.each(UNSAFE)('a node dashboard link %p is never passed to window.open', (link) => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      wm.nodes[0].dashboardLink = link;
    });
    fireEvent.click(screen.getByText('Node A').closest('g')!);
    expect(openSpy).not.toHaveBeenCalled();
    expectNoUnsafeAttribute();
  });

  test('a safe node dashboard link opens in a new tab (control)', () => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      wm.nodes[0].dashboardLink = '/d/abc';
    });
    fireEvent.click(screen.getByText('Node A').closest('g')!);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith('/d/abc', '_blank', 'noopener,noreferrer');
  });

  // The click opens the address sanitizeUrl gives back, not the saved text:
  // spaces typed round it (the editor now keeps them) are not sent on.
  test('a node dashboard link saved with spaces round it opens without them', () => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      wm.nodes[0].dashboardLink = '  /d/abc  ';
    });
    fireEvent.click(screen.getByText('Node A').closest('g')!);
    expect(openSpy).toHaveBeenCalledWith('/d/abc', '_blank', 'noopener,noreferrer');
  });

  // Link clicks go through the same openDashboardLink; firstChild is the
  // A-side polyline.
  test.each(UNSAFE)('a link dashboard link %p is never passed to window.open', (link) => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      wm.links[0].sides.A.dashboardLink = link;
    });
    fireEvent.click(screen.getAllByTestId('link')[0].firstChild!);
    expect(openSpy).not.toHaveBeenCalled();
    expectNoUnsafeAttribute();
  });

  test('a safe link dashboard link opens in a new tab (control)', () => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      wm.links[0].sides.A.dashboardLink = '/d/abc';
    });
    fireEvent.click(screen.getAllByTestId('link')[0].firstChild!);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith('/d/abc', '_blank', 'noopener,noreferrer');
  });

  const iconWithSrc = (src: string) => (wm: Weathermap) => {
    wm.nodes[0].nodeIcon = {
      src,
      name: 'custom_icon',
      size: { width: 40, height: 40 },
      padding: { vertical: 0, horizontal: 0 },
      drawInside: false,
    };
  };

  // No background image is configured, so any <image> must be a node icon.
  test.each(UNSAFE)('a node icon src %p renders no image', (src) => {
    renderPanel([goodFrame('A QUERY')], iconWithSrc(src));
    expectRendered();
    expect(document.querySelectorAll('image')).toHaveLength(0);
    expectNoUnsafeAttribute();
  });

  test('a bundled node icon src renders its image (control)', () => {
    const src = 'public/plugins/tamirsuliman-weathermap-panel/icons/x.svg';
    renderPanel([goodFrame('A QUERY')], iconWithSrc(src));
    const images = document.querySelectorAll('image');
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute('href')).toBe(src);
  });

  // Export SVG copies the drawn map and inlines its images. Every unsafe
  // address in the saved options at once (node and link pages, a zone page, a
  // node icon and a background, drawn on the map or behind it) leaves no
  // trace in the file, and none is fetched. A background may be a base64
  // image, as the panel draws it: an image never runs script.
  test.each(UNSAFE.flatMap((bad) => [[bad, true] as const, [bad, false] as const]))(
    'Export SVG of a map saved with %p (background on the map: %p) carries no unsafe address and fetches none',
    async (bad, attachToCanvas) => {
      const search = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'));
      const { props } = renderPanel([goodFrame('A QUERY')], (wm) => {
        wm.nodes[0].dashboardLink = bad;
        wm.links[0].sides.A.dashboardLink = bad;
        wm.links[0].sides.Z.dashboardLink = bad;
        iconWithSrc(bad)(wm);
        wm.settings.panel.backgroundImage = { url: bad, fit: 'cover', attachToCanvas };
        wm.zones = [{ id: 'z1', label: 'Site', nodes: [wm.nodes[0].id], dashboardLink: bad }];
      });
      const wm = (props.options as SimpleOptions).weathermap;
      const createObjectURL = jest.fn(() => 'blob:mock');
      (URL as unknown as { createObjectURL: unknown }).createObjectURL = createObjectURL;
      const fetchMock = jest.fn();
      (global as unknown as { fetch: unknown }).fetch = fetchMock;
      let exported = '';
      const RealBlob = global.Blob;
      const blobSpy = jest.spyOn(global, 'Blob').mockImplementation((parts?: BlobPart[], opts?: BlobPropertyBag) => {
        exported = ((parts ?? []) as string[]).join('');
        return new RealBlob(parts, opts);
      });
      const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      try {
        render(<ExportForm {...({ value: wm, onChange: jest.fn() } as unknown as StandardEditorProps<Weathermap>)} />);
        await act(async () => {
          fireEvent.click(screen.getByText('Export SVG'));
          await new Promise((r) => setTimeout(r, 0));
        });
        expect(createObjectURL).toHaveBeenCalled();
        expect(exported).toContain('<svg');
        const file = new DOMParser().parseFromString(exported.replace(/^<\?xml[^>]*\?>\s*/, ''), 'image/svg+xml');
        const refused = Array.from(file.querySelectorAll('*')).flatMap((el) =>
          ['href', 'src', 'xlink:href']
            .map((name) => el.getAttribute(name))
            .filter((v): v is string => v !== null && v !== '' && !v.startsWith('#'))
            .filter((v) => !isSafeUrl(v) && !(el.tagName === 'image' && sanitizeImageSource(v) === v))
        );
        expect(refused).toEqual([]);
        expect(exported).not.toMatch(/javascript:|data:text\/html|evil\.example|localhost:3000/i);
        expect(fetchMock).not.toHaveBeenCalled();
      } finally {
        search.mockRestore();
        blobSpy.mockRestore();
        click.mockRestore();
      }
    }
  );
});

// #722: a saved address the panel refuses opens nothing, so nothing may offer
// it. The node and link still showed a pointer cursor, the link tooltip still
// said "Click to see more." and the keyboard layer still read a link role,
// because they only checked that some text was saved. An empty address has
// always offered nothing; it is the control.
describe('a saved address the panel refuses offers no click (#722)', () => {
  const REFUSED = [
    '',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.example/x',
    'localhost:3000/d/abc',
    '   ',
  ];
  const nodeGroup = (label: string) => screen.getByText(label).closest('g[cursor]')!;
  const linkTooltip = () => screen.getByTestId('weathermap-link-tooltip');
  // Node A's keyboard stop, "Node A" or "Node A, <status>", not a link's.
  const NODE_A = /^Node A(,.*)?$/;

  test.each(REFUSED)('a node link %p: default cursor and no link role', (link) => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      wm.nodes[0].dashboardLink = link;
    });
    expect(nodeGroup('Node A').getAttribute('cursor')).toBe('');
    expect(screen.queryByRole('link', { name: NODE_A })).toBeNull();
    expect(screen.getByRole('img', { name: NODE_A })).toBeInTheDocument();
  });

  test.each(REFUSED)('a link half %p: no Click to see more., default cursor and no link role', (link) => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      wm.links[0].sides.A.dashboardLink = link;
      wm.links[0].sides.Z.dashboardLink = link;
    });
    const halves = Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline'));
    halves.forEach((half) => expect((half as SVGElement).style.cursor).toBe(''));
    fireEvent.mouseMove(halves[0], { clientX: 100, clientY: 150 });
    expect(linkTooltip().textContent).not.toContain('Click to see more');
    fireEvent.mouseMove(halves[1], { clientX: 100, clientY: 150 });
    expect(linkTooltip().textContent).not.toContain('Click to see more');
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  test('a safe node and link address still offer the click (control)', () => {
    renderPanel([goodFrame('A QUERY')], (wm) => {
      wm.nodes[0].dashboardLink = '/d/abc';
      wm.links[0].sides.A.dashboardLink = '/d/abc';
    });
    expect(nodeGroup('Node A').getAttribute('cursor')).toBe('pointer');
    expect(screen.getByRole('link', { name: NODE_A })).toBeInTheDocument();
    const [a] = Array.from(screen.getAllByTestId('link')[0].querySelectorAll('polyline'));
    expect((a as SVGElement).style.cursor).toBe('pointer');
    fireEvent.mouseMove(a, { clientX: 100, clientY: 150 });
    expect(linkTooltip()).toHaveTextContent('Click to see more.');
  });
});

// #392 on a current-version map: migration does not repair partial links there
// (needsMigration is false), so the panel itself must cope.
describe('partial saved links on a current-version map (#392)', () => {
  const renderCurrent = (mutate: (wm: Weathermap) => void, build = getData) => {
    const wm = handleVersionedStateUpdates(build(theme), theme);
    mutate(wm);
    const props = {
      id: 1,
      data: { state: LoadingState.Done, series: [goodFrame('A QUERY')], timeRange: getDefaultRelativeTimeRange() },
      timeRange: getDefaultRelativeTimeRange(),
      timeZone: getTimeZone(),
      options: { weathermap: wm },
      width: 600,
      height: 400,
      onOptionsChange: () => {},
    } as unknown as PanelProps<SimpleOptions>;
    return { wm, props, ...render(<WeathermapPanel {...props} />) };
  };
  const partialOf = (wm: Weathermap, id: string, breakLink: (l: Record<string, any>) => void) => {
    const l = { ...JSON.parse(JSON.stringify(wm.links[0])), id };
    breakLink(l);
    return l as Weathermap['links'][number];
  };

  test.each([
    ['no Z side', (l: Record<string, any>) => delete l.sides.Z],
    ['an empty Z side', (l: Record<string, any>) => (l.sides.Z = {})],
    ['an out-of-range anchor', (l: Record<string, any>) => (l.sides.A.anchor = 99)],
    ['no nodes array', (l: Record<string, any>) => delete l.nodes],
  ])('skips a link with %s and draws the valid one', (_shape, breakLink) => {
    renderCurrent((wm) => wm.links.unshift(partialOf(wm, 'partial', breakLink)));
    expect(screen.getAllByTestId('link')).toHaveLength(1);
  });

  test('hover highlighting ignores partial links instead of crashing', () => {
    renderCurrent((wm) => {
      wm.settings.link.hoverHighlight = true;
      wm.links.push(partialOf(wm, 'no-nodes', (l) => delete l.nodes));
    });
    fireEvent.mouseMove(screen.getAllByTestId('link')[0].firstChild!, { clientX: 100, clientY: 150 });
    expect(screen.getByText(/^Usage - /)).toBeInTheDocument();
  });

  test('an undrawable first link does not shift the valid links', () => {
    // Two valid A->B links share both anchors, so their positions depend on
    // the per-anchor fill counters. The panel builds the drawn links twice per
    // render (initial state and the data effect); if the counter reset is
    // skipped because the first saved link cannot be drawn, the second pass
    // starts from the first pass's counts and every valid link shifts.
    const sharedAnchors = (wm: Weathermap) => {
      wm.nodes[0].anchors[Anchor.Right].numLinks = 2;
      wm.nodes[1].anchors[Anchor.Left].numLinks = 2;
    };
    const points = () => screen.getAllByTestId('link').map((g) => g.querySelector('polyline')?.getAttribute('points'));

    const clean = renderCurrent(sharedAnchors, getData2);
    const expected = points();
    expect(expected).toHaveLength(2);
    clean.unmount();

    const { props, rerender } = renderCurrent((wm) => {
      sharedAnchors(wm);
      wm.links.unshift(partialOf(wm, 'no-nodes', (l) => delete l.nodes));
    }, getData2);
    expect(points()).toEqual(expected);
    rerender(<WeathermapPanel {...props} width={601} />);
    expect(points()).toEqual(expected);
  });

  test('a partial link does not change node sizing', () => {
    const sizeOfNodeA = () => {
      const rect = screen.getByText('Node A').closest('g')!.querySelector('rect')!;
      return [rect.getAttribute('width'), rect.getAttribute('height')];
    };
    const baseline = renderCurrent(() => {});
    const expected = sizeOfNodeA();
    baseline.unmount();
    // A thick partial link on Node A's Top and Right anchors (one endpoint).
    renderCurrent((wm) =>
      wm.links.push(
        partialOf(wm, 'thick-partial', (l) => {
          l.nodes = [l.nodes[0]];
          l.stroke = 80;
          l.sides.A.anchor = Anchor.Top;
        })
      )
    );
    expect(sizeOfNodeA()).toEqual(expected);
  });
});

// #581: a `null` entry in a saved map's `links` (hand-edited or merged JSON,
// a template emitting null for a skipped link) crashed the panel: "Cannot
// read properties of null (reading 'animation')". Grafana keeps null entries
// in arrays when it loads a dashboard. The map is the upgrade corpus's (#559);
// the other shapes put the null first, where it shifts every later entry, and
// in `nodes`.
describe('a null entry in the saved nodes or links (#581)', () => {
  const series = [
    goodFrame('core-1 out', [100_000_000]),
    goodFrame('edge-2 out', [400_000_000]),
    goodFrame('core-1 out 2', [7_000_000_000]),
    goodFrame('edge-3 out', [900_000_000]),
    goodFrame('edge-3 speed', [1_000_000_000]),
  ];
  // The corpus map without its null: the map the panel must draw.
  const clean = (): Weathermap => {
    const wm = corpusMap('null-link');
    return { ...wm, links: wm.links.filter((l) => l !== null) };
  };
  const withNull: Array<[string, () => Weathermap]> = [
    ['null at the end of links (the corpus map)', () => corpusMap('null-link')],
    ['null at the start of links', () => ({ ...clean(), links: [null, ...clean().links] as Weathermap['links'] })],
    ['null at the start of nodes', () => ({ ...clean(), nodes: [null, ...clean().nodes] as Weathermap['nodes'] })],
  ];

  describe.each([
    ['view mode', ''],
    ['edit mode', 'editPanel=1'],
  ])('in %s', (_mode, search) => {
    let searchSpy: jest.SpyInstance;
    beforeEach(() => {
      searchSpy = jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams(search));
    });
    afterEach(() => searchSpy.mockRestore());

    test.each(withNull)('%s: draws exactly as the map without it, and writes nothing back', (_shape, saved) => {
      const expected = drawSaved(clean(), series).markup;
      // Not vacuous: both links and all three nodes are drawn.
      expect(expected.match(/data-testid="link"/g)).toHaveLength(2);
      for (const label of ['core-1', 'edge-2', 'edge-3']) {
        expect(expected).toContain(`>${label}</text>`);
      }

      const drawn = drawSaved(saved(), series);
      expect(drawn.markup).toBe(expected);
      expect(drawn.onOptionsChange).not.toHaveBeenCalled();
    });
  });
});

describe('broken connection diagnostics', () => {
  test.each(['input', 'output'] as const)(
    'warns once per node id for missing %s across renders, hovers and remounts',
    (direction) => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const mutate = (wm: Weathermap) => {
        const node = wm.nodes[direction === 'input' ? 0 : 1];
        node.isConnection = true;
        node.id = `warning-once-${direction}`;
        node.label = `Broken ${direction}`;
      };
      try {
        const { rerender, unmount, props } = renderPanel([], mutate);
        for (let i = 0; i < 5; i++) {
          rerender(<WeathermapPanel {...props} renderCounter={i + 2} />);
          const line = screen.getAllByTestId('link')[0].querySelector('polyline')!;
          expect(line).not.toBeNull();
          fireEvent.mouseMove(line, { clientX: 100 + i, clientY: 150 });
          expect(screen.getByTestId('weathermap-link-tooltip')).toBeInTheDocument();
          fireEvent.mouseLeave(line);
        }
        unmount();
        renderPanel([], mutate);
        // The page-level cache survives a panel remount too.
        const warnings = warn.mock.calls.filter(([message]) => String(message).includes(`Broken ${direction}`));
        expect(warnings).toEqual([[`Connection node "Broken ${direction}" missing ${direction} connection.`]]);
      } finally {
        warn.mockRestore();
      }
    }
  );

  test('different node ids with the same label each get a diagnostic', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const id of ['warning-distinct-a', 'warning-distinct-b']) {
        const { unmount } = renderPanel([], (wm) => {
          wm.nodes[0].id = id;
          wm.nodes[0].label = 'Same broken label';
          wm.nodes[0].isConnection = true;
        });
        unmount();
      }
      expect(warn.mock.calls.filter(([message]) => String(message).includes('Same broken label'))).toHaveLength(2);
    } finally {
      warn.mockRestore();
    }
  });

  test('a node missing both its input and its output reports each once', () => {
    // Two links into the VIA and two out of it: neither direction resolves to a
    // single chain. Rendering reports the missing input; hovering a link into
    // the VIA reports the missing output, which a per-node key used to swallow.
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      renderPanel([], (wm) => {
        const via = {
          ...structuredClone(wm.nodes[0]),
          id: 'warning-both-via',
          label: 'Both broken VIA',
          isConnection: true,
          position: [300, 300] as [number, number],
        };
        const original = wm.links[0];
        const link = (
          id: string,
          from: Weathermap['nodes'][number],
          to: Weathermap['nodes'][number]
        ): Weathermap['links'][number] => ({
          ...structuredClone(original),
          id,
          nodes: [from, to],
        });
        wm.nodes.push(via);
        wm.links = [
          link('warning-both-in-a', wm.nodes[0], via),
          link('warning-both-in-b', wm.nodes[1], via),
          link('warning-both-out-a', via, wm.nodes[0]),
          link('warning-both-out-b', via, wm.nodes[1]),
        ];
      });
      for (const group of screen.getAllByTestId('link')) {
        const line = group.querySelector('polyline')!;
        fireEvent.mouseMove(line, { clientX: 100, clientY: 150 });
        fireEvent.mouseLeave(line);
      }
      const warnings = warn.mock.calls.filter(([message]) => String(message).includes('Both broken VIA'));
      expect(warnings).toEqual([
        ['Connection node "Both broken VIA" missing input connection.'],
        ['Connection node "Both broken VIA" missing output connection.'],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  test('a valid connection chain does not warn', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      renderPanel([], (wm) => {
        const via = {
          ...structuredClone(wm.nodes[0]),
          id: 'warning-valid-via',
          label: 'Valid VIA',
          isConnection: true,
          position: [300, 300] as [number, number],
        };
        const original = wm.links[0];
        const first: Weathermap['links'][number] = {
          ...structuredClone(original),
          id: 'warning-valid-first',
          nodes: [wm.nodes[0], via],
        };
        const second: Weathermap['links'][number] = {
          ...structuredClone(original),
          id: 'warning-valid-second',
          nodes: [via, wm.nodes[1]],
        };
        wm.nodes.push(via);
        wm.links = [first, second];
      });
      expect(screen.getAllByTestId('link')).toHaveLength(2);
      for (const group of screen.getAllByTestId('link')) {
        const line = group.querySelector('polyline')!;
        fireEvent.mouseMove(line, { clientX: 100, clientY: 150 });
        fireEvent.mouseLeave(line);
      }
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
