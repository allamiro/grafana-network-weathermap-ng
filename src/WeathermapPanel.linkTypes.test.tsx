// Link types (#268) on the map: each type's line style, direction, value
// labels and marker; a link's own settings winning over its type's; status
// (down, Unknown) winning over both; the tooltip, the accessible name and the
// status legend's link type rows. A link without a type must draw exactly as
// it did before types: the corpus (npm run test:corpus) pins every saved map,
// and the first tests here pin the rule itself.
import React from 'react';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { Link, SimpleOptions, Weathermap } from 'types';
import { getConnectedLinkData, getData, theme } from 'testData';
import { handleVersionedStateUpdates } from 'utils';
import { hover } from 'test/hover';
import { deepFreeze } from 'test/deepFreeze';
import { DOWN_DASH, UNKNOWN_DASH } from 'missingData';

const frame = (name: string, values = [10, 20]) =>
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', values: [1, 2] },
      { name: 'Value', values, config: { displayNameFromDS: name } },
    ],
  });

const props = (wm: Weathermap, series = [frame('A QUERY'), frame('Z QUERY')]) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series, timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    transparent: false,
    width: 800,
    height: 600,
    fieldConfig: {},
    renderCounter: 1,
    title: 'T',
    eventBus: {},
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const baseMap = (mutate?: (wm: Weathermap) => void, base = getData) => {
  const wm = handleVersionedStateUpdates(base(theme), theme);
  wm.links[0].sides.A.query = 'A QUERY';
  wm.links[0].sides.Z.query = 'Z QUERY';
  mutate?.(wm);
  return wm;
};
const renderMap = (mutate?: (wm: Weathermap) => void, series?: Array<ReturnType<typeof frame>>) =>
  render(<WeathermapPanel {...props(baseMap(mutate), series)} />);
// Hand-edited JSON can hold anything in the type keys.
const setLink =
  (fields: Record<string, unknown>, i = 0) =>
  (wm: Weathermap) =>
    Object.assign(wm.links[i] as unknown as Record<string, unknown>, fields);

// The two line halves (A, then Z when drawn) of the first link.
const halves = (c: HTMLElement) =>
  Array.from(c.querySelectorAll('[data-testid="link"]')[0].querySelectorAll('polyline'));
const markers = (c: HTMLElement) => Array.from(c.querySelectorAll('[data-testid="link-type-marker"]'));
const valueLabels = (c: HTMLElement) => c.querySelectorAll('g[data-testid="link-value-label"]').length;
const linkTarget = (c: HTMLElement) => c.querySelector('[data-a11y-target^="link:"]')!;
// The map drawing without the render-time ids that differ between mounts.
const drawing = (c: HTMLElement) => c.innerHTML.replace(/nw-[a-z0-9-]+/gi, 'ID').replace(/css-[a-z0-9]+/g, 'CSS');

describe('a link without a type draws as before (#268)', () => {
  test('no dash, no cap, no marker, no tooltip row, no type in its name', async () => {
    const { container } = renderMap();
    for (const half of halves(container)) {
      expect(half.getAttribute('stroke-dasharray')).toBeNull();
      expect(half.getAttribute('stroke-linecap')).toBeNull();
    }
    expect(halves(container)).toHaveLength(2);
    expect(markers(container)).toHaveLength(0);
    expect(valueLabels(container)).toBe(2);
    expect(linkTarget(container).getAttribute('aria-label')).not.toMatch(/type/);
    await hover(halves(container)[0], { clientX: 100, clientY: 150 });
    expect(screen.queryByTestId('weathermap-tooltip-link-type')).toBeNull();
  });

  test('a saved type, line style or value labels value that names nothing draws exactly like no type', () => {
    const plain = drawing(renderMap().container);
    const hostile = drawing(
      renderMap(setLink({ type: 'bogus', lineStyle: 'wavy', valueLabels: 'no', typeLabel: 'x' })).container
    );
    expect(hostile).toBe(plain);
  });

  test('rendering a typed link never writes into the saved map', () => {
    // Frozen: a write throws in strict mode.
    const wm = deepFreeze(baseMap(setLink({ type: 'power' })));
    const p = props(wm);
    expect(() => render(<WeathermapPanel {...p} />)).not.toThrow();
    expect(wm.links[0]).not.toHaveProperty('singleDirection');
    expect(p.onOptionsChange).not.toHaveBeenCalled();
  });
});

describe("each type's look (#268)", () => {
  // stroke 8 in getData's link: the dash scales with it.
  test.each([
    ['network', null, null, 2, 2, 'N'],
    ['fiber', '24 16', null, 2, 2, 'F'],
    ['copper', null, null, 2, 2, 'Cu'],
    ['power', null, null, 1, 1, 'P'],
    ['management', null, null, 2, 0, 'M'],
    ['storage', '24 12 0 12', 'round', 2, 2, 'S'],
    ['logical', '0 16', 'round', 2, 2, 'L'],
    ['custom', null, null, 2, 2, 'C'],
  ])('%s: dash %p, cap %p, %d line halves, %d value labels, marker %s', (type, dash, cap, lines, labels, marker) => {
    const { container } = renderMap((wm) => {
      wm.links[0].stroke = 8;
      setLink({ type })(wm);
    });
    expect(halves(container)).toHaveLength(lines);
    for (const half of halves(container)) {
      expect(half.getAttribute('stroke-dasharray')).toBe(dash);
      expect(half.getAttribute('stroke-linecap')).toBe(cap);
    }
    expect(valueLabels(container)).toBe(labels);
    const [m] = markers(container);
    expect(markers(container)).toHaveLength(1);
    expect(m.getAttribute('data-link-type')).toBe(type);
    expect(m.querySelector('text')!.textContent).toBe(marker);
  });

  test("a custom type's marker is its name's first letter", () => {
    const { container } = renderMap(setLink({ type: 'custom', typeLabel: 'serial console' }));
    expect(markers(container)[0].querySelector('text')!.textContent).toBe('S');
  });

  test('the marker sits on the line, clear of the value labels and the arrowheads', () => {
    const { container } = renderMap(setLink({ type: 'fiber' }));
    const circle = markers(container)[0].querySelector('circle')!;
    const [cx, cy, r] = ['cx', 'cy', 'r'].map((a) => Number(circle.getAttribute(a)));
    const pts = halves(container)[0]
      .getAttribute('points')!
      .trim()
      .split(/\s+/)
      .map((pt) => pt.split(',').map(Number));
    const [[x1, y1], [x2, y2]] = [pts[0], pts[pts.length - 1]];
    // On the A half's line (straight here), between its node and its arrow.
    const cross = (x2 - x1) * (cy - y1) - (y2 - y1) * (cx - x1);
    expect(Math.abs(cross) / Math.hypot(x2 - x1, y2 - y1)).toBeLessThan(0.5);
    expect(Math.min(x1, x2) <= cx && cx <= Math.max(x1, x2)).toBe(true);
    // Clear of the A value label's pill.
    const pill = container.querySelector('g[data-testid="link-value-label"]')!;
    const [lx, ly] = pill
      .getAttribute('transform')!
      .match(/translate\(([-\d.]+),([-\d.]+)\)/)!
      .slice(1)
      .map(Number);
    const rect = pill.querySelector('rect')!;
    const hw = Number(rect.getAttribute('width')) / 2;
    const hh = Number(rect.getAttribute('height')) / 2;
    const clearX = cx + r < lx - hw || cx - r > lx + hw;
    const clearY = cy + r < ly - hh || cy - r > ly + hh;
    expect(clearX || clearY).toBe(true);
    // Clear of the arrowheads where they meet: the A half ends at its arrow.
    expect(Math.hypot(x2 - cx, y2 - cy)).toBeGreaterThan(r);
    const arrow = container.querySelector('[data-testid="link"] polygon')!;
    const tip = arrow.getAttribute('points')!.trim().split(/\s+/).slice(0, 2).map(Number);
    expect(Math.hypot(tip[0] - cx, tip[1] - cy)).toBeGreaterThan(r);
  });

  // The marker's home is 40 % of the way along. Put the A value label, then
  // the arrows' meeting point, right there: it must move off each.
  const markerBox = (c: HTMLElement) => {
    const circle = markers(c)[0].querySelector('circle')!;
    const [cx, cy, r] = ['cx', 'cy', 'r'].map((a) => Number(circle.getAttribute(a)));
    return { x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r };
  };
  const overlaps = (a: { x1: number; y1: number; x2: number; y2: number }, b: typeof a) =>
    a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

  test('a value label where the marker would go moves the marker off it', () => {
    const { container } = renderMap((wm) => {
      setLink({ type: 'fiber' })(wm);
      // The A label sits at half its offset: 40 %.
      wm.links[0].sides.A.labelOffset = 80;
    });
    const pill = container.querySelector('g[data-testid="link-value-label"]')!;
    const [lx, ly] = pill
      .getAttribute('transform')!
      .match(/translate\(([-\d.]+),([-\d.]+)\)/)!
      .slice(1)
      .map(Number);
    const rect = pill.querySelector('rect')!;
    const [w, h] = [Number(rect.getAttribute('width')), Number(rect.getAttribute('height'))];
    expect(markers(container)).toHaveLength(1);
    expect(overlaps(markerBox(container), { x1: lx - w / 2, y1: ly - h / 2, x2: lx + w / 2, y2: ly + h / 2 })).toBe(
      false
    );
  });

  test('arrowheads where the marker would go move the marker off them', () => {
    const { container } = renderMap((wm) => {
      setLink({ type: 'fiber' })(wm);
      wm.links[0].arrowMeetPercent = 40;
    });
    expect(markers(container)).toHaveLength(1);
    const box = markerBox(container);
    for (const arrow of Array.from(container.querySelectorAll('[data-testid="link"] polygon'))) {
      const nums = arrow.getAttribute('points')!.trim().split(/\s+/).map(Number);
      const xs = [nums[0], nums[2], nums[4]];
      const ys = [nums[1], nums[3], nums[5]];
      const arrowBox = { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
      expect(overlaps(box, arrowBox)).toBe(false);
    }
  });

  test('Show Link Type Markers off hides the markers, not the line style', () => {
    const { container } = renderMap((wm) => {
      wm.links[0].stroke = 8;
      setLink({ type: 'fiber' })(wm);
      wm.settings.layers = { typeMarkers: false };
    });
    expect(markers(container)).toHaveLength(0);
    expect(halves(container)[0].getAttribute('stroke-dasharray')).toBe('24 16');
  });

  test('a VIA chain gets one marker, on its first segment, and every segment its dash', () => {
    const { container } = render(
      <WeathermapPanel
        {...props(
          baseMap((wm) => {
            wm.links.forEach((l, i) => {
              l.stroke = 4;
              setLink({ type: 'logical' }, i)(wm);
            });
          }, getConnectedLinkData)
        )}
      />
    );
    const segments = Array.from(container.querySelectorAll('[data-testid="link"]'));
    expect(segments.length).toBeGreaterThan(1);
    for (const seg of segments) {
      expect(seg.querySelector('polyline')!.getAttribute('stroke-dasharray')).toBe('0 8');
    }
    expect(markers(container)).toHaveLength(1);
  });
});

describe("a link's own settings win over its type's (#268)", () => {
  test('Line Style', () => {
    const solidFiber = renderMap(setLink({ type: 'fiber', lineStyle: 'solid' })).container;
    expect(halves(solidFiber)[0].getAttribute('stroke-dasharray')).toBeNull();
    const dashedNetwork = renderMap((wm) => {
      wm.links[0].stroke = 2;
      setLink({ type: 'network', lineStyle: 'dashed' })(wm);
    }).container;
    expect(halves(dashedNetwork)[0].getAttribute('stroke-dasharray')).toBe('6 4');
    // Without a type too.
    const dotted = renderMap((wm) => {
      wm.links[0].stroke = 2;
      setLink({ lineStyle: 'dotted' })(wm);
    }).container;
    expect(halves(dotted)[0].getAttribute('stroke-dasharray')).toBe('0 4');
    expect(markers(dotted)).toHaveLength(0);
  });

  test('Value Labels', () => {
    expect(valueLabels(renderMap(setLink({ type: 'management', valueLabels: true })).container)).toBe(2);
    expect(valueLabels(renderMap(setLink({ type: 'fiber', valueLabels: false })).container)).toBe(0);
    expect(valueLabels(renderMap(setLink({ valueLabels: false })).container)).toBe(0);
  });

  test('Single Direction', () => {
    expect(halves(renderMap(setLink({ type: 'power', singleDirection: false })).container)).toHaveLength(2);
    expect(halves(renderMap(setLink({ type: 'fiber', singleDirection: true })).container)).toHaveLength(1);
  });

  test("width and color stay the link's own", () => {
    const plain = halves(renderMap().container)[0];
    const typed = halves(renderMap(setLink({ type: 'power' })).container)[0];
    expect(typed.getAttribute('stroke-width')).toBe(plain.getAttribute('stroke-width'));
    expect(typed.getAttribute('stroke')).toBe(plain.getAttribute('stroke'));
  });
});

describe('status wins over the line style (#268)', () => {
  test('a down fiber link keeps the down dash and shows ✕ badges, not its marker', () => {
    const { container } = renderMap(
      (wm) => {
        setLink({ type: 'fiber' })(wm);
        wm.links[0].statusQuery = 'STATUS';
      },
      [frame('A QUERY'), frame('Z QUERY'), frame('STATUS', [0, 0])]
    );
    for (const half of halves(container)) {
      expect(half.getAttribute('stroke-dasharray')).toBe(DOWN_DASH);
      expect(half.getAttribute('stroke-linecap')).toBeNull();
    }
    expect(markers(container)).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="link-down-marker"]').length).toBeGreaterThan(0);
  });

  test('an Unknown logical link keeps the Unknown dash', () => {
    const { container } = renderMap((wm) => {
      setLink({ type: 'logical', missingData: 'unknown' })(wm);
      wm.links[0].statusQuery = 'STATUS';
    });
    for (const half of halves(container)) {
      expect(half.getAttribute('stroke-dasharray')).toBe(UNKNOWN_DASH);
      expect(half.getAttribute('stroke-linecap')).toBeNull();
    }
  });
});

describe('the type in the tooltip and the accessible name (#268)', () => {
  test('the tooltip says the type', async () => {
    const { container } = renderMap(setLink({ type: 'fiber' }));
    await hover(halves(container)[0], { clientX: 100, clientY: 150 });
    expect(screen.getByTestId('weathermap-tooltip-link-type')).toHaveTextContent('Type: Fiber');
  });

  test("a custom type's own name", async () => {
    const { container } = renderMap(setLink({ type: 'custom', typeLabel: 'Dark fiber' }));
    await hover(halves(container)[0], { clientX: 100, clientY: 150 });
    expect(screen.getByTestId('weathermap-tooltip-link-type')).toHaveTextContent('Type: Dark fiber');
  });

  test("the link's accessible name says the type after its ends", () => {
    const { container } = renderMap(setLink({ type: 'power' }));
    expect(linkTarget(container).getAttribute('aria-label')).toMatch(/^Node A to Node B, type Power, /);
  });

  // A link's own name (#557) and its type are separate settings, merged in
  // the same name builder: both are said, the name first.
  test('a named link says its name, its ends, then its type', () => {
    const { container } = renderMap((wm) => {
      setLink({ type: 'fiber' })(wm);
      wm.links[0].name = 'Uplink 1';
    });
    expect(linkTarget(container).getAttribute('aria-label')).toMatch(/^Uplink 1, Node A to Node B, type Fiber, /);
  });

  test('each half that is a stop of its own says the type too', () => {
    const { container } = renderMap((wm) => {
      setLink({ type: 'fiber' })(wm);
      wm.links[0].sides.A.dashboardLink = 'https://example.com/a';
      wm.links[0].sides.Z.dashboardLink = 'https://example.com/z';
    });
    const names = Array.from(container.querySelectorAll('[data-a11y-target^="link:"]')).map((t) =>
      t.getAttribute('aria-label')
    );
    expect(names).toHaveLength(2);
    expect(names[0]).toMatch(/^Node A to Node B, type Fiber/);
    expect(names[1]).toMatch(/^Node B to Node A, type Fiber/);
  });
});

describe('the status legend lists the link types used (#268)', () => {
  const legend =
    (linkTypes: boolean | undefined, items = [{ color: 'red', label: 'down' }]) =>
    (wm: Weathermap) => {
      wm.settings.statusLegend = { enabled: true, position: { x: 1, y: 1 }, items, linkTypes };
    };
  const rows = () => screen.queryAllByTestId('status-legend-link-type').map((r) => r.textContent);

  test('off by default: no rows', () => {
    renderMap((wm) => {
      setLink({ type: 'fiber' })(wm);
      legend(undefined)(wm);
    });
    expect(screen.getByTestId('status-legend')).toBeInTheDocument();
    expect(screen.queryByTestId('status-legend-link-types')).toBeNull();
  });

  test('on: one row per type used, after the status rows', () => {
    renderMap((wm) => {
      wm.links.push({ ...structuredClone(wm.links[0]), id: 'second' } as Link);
      setLink({ type: 'power' }, 0)(wm);
      setLink({ type: 'fiber' }, 1)(wm);
      legend(true)(wm);
    });
    expect(rows()).toEqual(['FFiber', 'PPower']);
    const box = screen.getByTestId('status-legend');
    expect(box.textContent).toMatch(/^down.*Link types/);
  });

  test('on, with no status items: the legend shows for the types alone', () => {
    renderMap((wm) => {
      setLink({ type: 'storage' })(wm);
      legend(true, [])(wm);
    });
    expect(rows()).toEqual(['SStorage']);
  });

  test('on, on a map without types: nothing is added', () => {
    renderMap(legend(true, []));
    expect(screen.queryByTestId('status-legend')).toBeNull();
  });

  test("the legend's line sample has the type's dash, and its marker art is hidden from screen readers", () => {
    renderMap((wm) => {
      setLink({ type: 'logical' })(wm);
      legend(true)(wm);
    });
    const [row] = screen.getAllByTestId('status-legend-link-type');
    expect(row.querySelector('line')!.getAttribute('stroke-dasharray')).toBe('0 4');
    expect(row.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });
});
