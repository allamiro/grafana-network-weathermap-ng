// Primary/backup link roles (#557). A backup link is muted while idle and
// highlighted with a blue halo while it carries traffic: either side's value
// greater than its Active Above (0 when unset). A primary is drawn as any
// link; both say their role in the tooltip and the accessible name.
//
// What must not change: a link without a role, drawn exactly as before, and
// a backup that is down or unknown, drawn as DOWN or Unknown.
import React from 'react';
import { dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { Link, MissingDataMode, SimpleOptions, Weathermap } from './types';
import { getData, theme } from './testData';
import { addViaToLink, handleVersionedStateUpdates } from './utils';
import { colorDistance, MIN_LINE_DISTANCE } from './linkStatus';

// A hovered link's tooltip draws its graph; its hover plugin updates after
// the render, outside act(). Nothing here reads it.
jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  TooltipPlugin: () => null,
}));

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

// Live values are the last sample, of a bandwidth of 100.
const series = () => [
  toDataFrame({
    fields: [
      { name: 'Time', type: FieldType.time, values: [1000, 2000] },
      { name: 'busy', type: FieldType.number, values: [40, 50] },
      { name: 'quiet', type: FieldType.number, values: [3, 0] },
      { name: 'up', type: FieldType.number, values: [1, 1] },
      { name: 'down', type: FieldType.number, values: [1, 0] },
      { name: 'none', type: FieldType.number, values: [null, null] },
    ],
  }),
];

type Setup = {
  a?: string;
  z?: string;
  link?: Partial<Link>;
  animation?: boolean;
  missingData?: MissingDataMode;
};

const mapWith = ({ a = 'quiet', z = 'quiet', link: own, animation, missingData }: Setup): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  const link = wm.links[0];
  link.id = 'role-link';
  link.sides.A = { ...link.sides.A, query: a, bandwidth: 100 };
  link.sides.Z = { ...link.sides.Z, query: z, bandwidth: 100 };
  Object.assign(link, own);
  wm.settings.animation = { enabled: animation ?? false };
  if (missingData) {
    wm.settings.missingData = missingData;
  }
  return wm;
};

const props = (wm: Weathermap) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: series(), timeRange },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const renderMap = (setup: Setup) => render(<WeathermapPanel {...props(mapWith(setup))} />);

const linkGroup = () => screen.getAllByTestId('link')[0];
const halves = () =>
  Array.from(linkGroup().querySelectorAll('polyline')).filter((p) => p.getAttribute('data-testid') === null);
const halo = () => screen.queryByTestId('link-backup-halo');
const labelOpacities = () => screen.getAllByTestId('link-value-label').map((l) => l.getAttribute('opacity'));
const linkName = () => document.querySelector('[data-a11y-target="link:role-link"]')?.getAttribute('aria-label') ?? '';
const roleRow = () => {
  fireEvent.mouseMove(halves()[0], { clientX: 100, clientY: 150 });
  return screen.queryByTestId('weathermap-tooltip-link-role')?.textContent ?? null;
};

// Drawn as a link with no role: full opacity, no halo.
const expectPlain = () => {
  expect(linkGroup()).toHaveAttribute('opacity', '1');
  expect(labelOpacities()).toEqual(['1', '1']);
  expect(halo()).toBeNull();
};

describe('a link without a role', () => {
  test('is drawn as before, with no role in the tooltip or its name', () => {
    renderMap({ a: 'busy', z: 'busy' });
    expectPlain();
    expect(linkName()).not.toMatch(/primary|backup/i);
    expect(roleRow()).toBeNull();
  });

  test('a role a hand edit broke is no role', () => {
    renderMap({ link: { role: 'standby' as Link['role'] } });
    expectPlain();
    expect(roleRow()).toBeNull();
  });
});

describe('a primary link', () => {
  test('is drawn as any link, and says Primary', () => {
    renderMap({ link: { role: 'primary' } });
    expectPlain();
    expect(linkName()).toMatch(/^Node A to Node B, primary, /);
    expect(roleRow()).toBe('Role: Primary');
  });
});

describe('an idle backup', () => {
  // Its line says it is idle; its value pills stay at full contrast so the
  // readings on it can be read (at 0.4 the pill text was low contrast).
  test('is muted, with no halo, but its value pills are at full contrast', () => {
    renderMap({ link: { role: 'backup' } });
    expect(linkGroup()).toHaveAttribute('opacity', '0.4');
    expect(labelOpacities()).toEqual(['1', '1']);
    expect(halo()).toBeNull();
    expect(linkName()).toMatch(/^Node A to Node B, backup, idle, /);
    expect(roleRow()).toBe('Role: Backup, idle');
  });

  test('stays idle at its Active Above: carrying traffic means greater than it', () => {
    renderMap({ a: 'busy', z: 'busy', link: { role: 'backup', backupActiveAbove: 50 } });
    expect(linkGroup()).toHaveAttribute('opacity', '0.4');
    expect(halo()).toBeNull();
  });

  test('a side with no reading carries nothing', () => {
    renderMap({ a: 'gone', z: 'gone', link: { role: 'backup', backupActiveAbove: -1 } });
    expect(linkGroup()).toHaveAttribute('opacity', '0.4');
  });

  test('a single-direction backup reads only its A side', () => {
    renderMap({ a: 'quiet', z: 'busy', link: { role: 'backup', singleDirection: true } });
    expect(linkGroup()).toHaveAttribute('opacity', '0.4');
  });

  test('its traffic dots are muted too', () => {
    renderMap({ a: 'busy', z: 'busy', link: { role: 'backup', backupActiveAbove: 60 }, animation: true });
    const dots = screen.getAllByTestId('link-anim-dot');
    expect(dots.length).toBeGreaterThan(0);
    dots.forEach((dot) => expect(Number(dot.getAttribute('opacity'))).toBeCloseTo(0.36));
  });

  test('its link type marker is muted too (#268)', () => {
    renderMap({ link: { role: 'backup', type: 'fiber' } });
    expect(screen.getByTestId('link-type-marker')).toHaveAttribute('opacity', '0.4');
  });

  // Hover highlight (#179) still fades its pills with every other link's
  // while another link is hovered; only the idle muting leaves them.
  test('hovering another link with Hover Highlight fades its pills as any link', () => {
    const wm = mapWith({ link: { role: 'backup' } });
    wm.settings.link.hoverHighlight = true;
    wm.links.push({ ...structuredClone(wm.links[0]), id: 'other-link', role: undefined });
    render(<WeathermapPanel {...props(wm)} />);
    expect(labelOpacities()).toEqual(['1', '1', '1', '1']);
    const other = screen.getAllByTestId('link')[1].querySelector('polyline')!;
    fireEvent.mouseMove(other, { clientX: 100, clientY: 150 });
    expect(labelOpacities()).toEqual(['0.12', '1', '0.12', '1']);
    expect(Number(linkGroup().getAttribute('opacity'))).toBeCloseTo(0.12 * 0.4);
  });
});

describe('a backup carrying traffic', () => {
  test('is at full opacity with a blue halo under the line', () => {
    renderMap({ a: 'busy', z: 'busy', link: { role: 'backup' } });
    expect(linkGroup()).toHaveAttribute('opacity', '1');
    expect(labelOpacities()).toEqual(['1', '1']);
    const lineWidth = Number(halves()[0].getAttribute('stroke-width'));
    expect(halo()).toHaveAttribute('stroke', '#5794F2');
    expect(Number(halo()!.getAttribute('stroke-width'))).toBe(lineWidth + 10);
    expect(halo()!.compareDocumentPosition(halves()[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(linkName()).toMatch(/^Node A to Node B, backup, carrying traffic, /);
    expect(roleRow()).toBe('Role: Backup, carrying traffic');
  });

  test('on a blue line (a scale can be blue) the halo is not blue', () => {
    const wm = mapWith({ a: 'busy', z: 'busy', link: { role: 'backup' } });
    wm.scale = [{ percent: 0, color: '#5794F2' }];
    render(<WeathermapPanel {...props(wm)} />);
    expect(halves()[0]).toHaveAttribute('stroke', '#5794F2');
    expect(colorDistance(halo()!.getAttribute('stroke')!, '#5794F2')).toBeGreaterThanOrEqual(MIN_LINE_DISTANCE);
  });

  test('either side counts', () => {
    renderMap({ a: 'quiet', z: 'busy', link: { role: 'backup' } });
    expect(halo()).not.toBeNull();
  });

  // A one-way link reads A only. A Power link is one-way by its type (#268)
  // without singleDirection saved on the link, so the resolved direction
  // decides, as it does for the line.
  test('a one-way link by its type counts A only', () => {
    renderMap({ a: 'quiet', z: 'busy', link: { role: 'backup', type: 'power' } });
    expect(halo()).toBeNull();
    expect(linkGroup()).toHaveAttribute('opacity', '0.4');
  });

  test('above its Active Above', () => {
    renderMap({ a: 'busy', z: 'quiet', link: { role: 'backup', backupActiveAbove: 49 } });
    expect(halo()).not.toBeNull();
    expect(linkGroup()).toHaveAttribute('opacity', '1');
  });
});

describe('a backup whose status says otherwise', () => {
  test('down: drawn DOWN at full opacity, no halo, and just Backup', () => {
    renderMap({ a: 'busy', z: 'busy', link: { role: 'backup', statusQuery: 'down' } });
    expectPlain();
    expect(halves()[0]).toHaveAttribute('stroke-dasharray', '8 4');
    expect(roleRow()).toBe('Role: Backup');
    expect(linkName()).toMatch(/, DOWN, backup$/);
  });

  test('unknown: drawn Unknown at full opacity, no halo', () => {
    renderMap({ link: { role: 'backup', statusQuery: 'none' }, missingData: 'unknown' });
    expectPlain();
    expect(halves()[0]).toHaveAttribute('stroke-dasharray', '4 4');
    expect(roleRow()).toBe('Role: Backup');
  });

  test('up: idle or active by its traffic, as without a status', () => {
    renderMap({ a: 'busy', z: 'busy', link: { role: 'backup', statusQuery: 'up' } });
    expect(halo()).not.toBeNull();
  });
});

// A backup split by a VIA node (#722). Insert VIA leaves the outgoing
// segment's own A query empty: it shows the A reading of the link it
// continues. Its role must read that reading, and the whole link through the
// VIA is one link: every segment, its tooltip and its name agree.
describe('a backup through a VIA node', () => {
  const renderVia = (setup: Setup) => {
    const wm = addViaToLink(mapWith(setup), 'role-link', theme);
    expect(wm.links).toHaveLength(2);
    return render(<WeathermapPanel {...props(wm)} />);
  };
  const segments = () => screen.getAllByTestId('link');
  const segmentHalves = (segment: HTMLElement) =>
    Array.from(segment.querySelectorAll('polyline')).filter((p) => p.getAttribute('data-testid') === null);
  const halos = () => screen.queryAllByTestId('link-backup-halo');
  // The tooltip of the segment past the VIA, which reads the A side it shows.
  const outgoingRoleRow = () => {
    fireEvent.mouseMove(segmentHalves(segments()[1])[0], { clientX: 300, clientY: 150 });
    return screen.queryByTestId('weathermap-tooltip-link-role')?.textContent ?? null;
  };

  const expectActive = () => {
    expect(segments()).toHaveLength(2);
    segments().forEach((s) => expect(s).toHaveAttribute('opacity', '1'));
    labelOpacities().forEach((o) => expect(o).toBe('1'));
    expect(halos()).toHaveLength(2);
    expect(linkName()).toMatch(/^Node A to Node B, backup, carrying traffic, /);
    expect(outgoingRoleRow()).toBe('Role: Backup, carrying traffic');
  };

  test('carrying traffic on its A side: every segment at full opacity with the halo', () => {
    renderVia({ a: 'busy', z: 'quiet', link: { role: 'backup', backupActiveAbove: 10 } });
    expectActive();
  });

  test('carrying traffic on its Z side only: the segment before the VIA is active too', () => {
    renderVia({ a: 'quiet', z: 'busy', link: { role: 'backup', backupActiveAbove: 10 } });
    expectActive();
  });

  test('single direction, carrying traffic on A: every segment active', () => {
    renderVia({ a: 'busy', z: 'quiet', link: { role: 'backup', singleDirection: true, backupActiveAbove: 10 } });
    expectActive();
  });

  test('idle: every segment muted, no halo, and it says idle', () => {
    renderVia({ a: 'quiet', z: 'quiet', link: { role: 'backup', backupActiveAbove: 10 } });
    segments().forEach((s) => expect(s).toHaveAttribute('opacity', '0.4'));
    labelOpacities().forEach((o) => expect(o).toBe('1'));
    expect(halos()).toHaveLength(0);
    expect(linkName()).toMatch(/^Node A to Node B, backup, idle, /);
    expect(outgoingRoleRow()).toBe('Role: Backup, idle');
  });

  test('single direction reads A only: busy Z keeps it idle', () => {
    renderVia({ a: 'quiet', z: 'busy', link: { role: 'backup', singleDirection: true, backupActiveAbove: 10 } });
    segments().forEach((s) => expect(s).toHaveAttribute('opacity', '0.4'));
    expect(halos()).toHaveLength(0);
    expect(linkName()).toMatch(/^Node A to Node B, backup, idle, /);
    expect(outgoingRoleRow()).toBe('Role: Backup, idle');
  });

  test('down: neither active nor idle on any segment', () => {
    renderVia({ a: 'busy', z: 'busy', link: { role: 'backup', statusQuery: 'down' } });
    segments().forEach((s) => expect(s).toHaveAttribute('opacity', '1'));
    expect(halos()).toHaveLength(0);
    expect(outgoingRoleRow()).toBe('Role: Backup');
  });
});
