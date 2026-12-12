// Status Mappings on a link (#557): the rule that turns a status reading into
// up, degraded or down.
import { colorManipulator, createTheme } from '@grafana/data';
import {
  ACTIVE_BACKUP_COLOR,
  activeBackupHaloColor,
  backupCarriesTraffic,
  colorDistance,
  DEGRADED_COLOR,
  degradedOutlineColor,
  linkRoleText,
  linkStatusMappings,
  linkStatusState,
  MIN_GRAPHIC_CONTRAST,
  MIN_LINE_DISTANCE,
} from './linkStatus';
import { DEFAULT_SCALE } from './forms/newItemDefaults';
import { linkName } from './a11y';

const THREE = linkStatusMappings([
  { value: 0, state: 'down' },
  { value: 0.5, state: 'degraded' },
  { value: 1, state: 'up' },
]);

describe('linkStatusState', () => {
  test('without mappings: under 1 is down, anything else up (the rule every saved map has)', () => {
    expect([-1, 0, 0.5, 0.999, 1, 2].map((v) => linkStatusState(v, []))).toEqual([
      'down',
      'down',
      'down',
      'down',
      'up',
      'up',
    ]);
  });

  test('with mappings: the highest threshold at or below the reading wins', () => {
    expect([0, 0.49, 0.5, 0.75, 1, 4].map((v) => linkStatusState(v, THREE))).toEqual([
      'down',
      'down',
      'degraded',
      'degraded',
      'up',
      'up',
    ]);
  });

  test('a reading below every threshold is down', () => {
    expect(linkStatusState(-0.1, THREE)).toBe('down');
    expect(linkStatusState(0.2, linkStatusMappings([{ value: 0.5, state: 'degraded' }]))).toBe('down');
  });
});

describe('linkStatusMappings', () => {
  test('sorts by threshold and drops entries a hand edit broke', () => {
    expect(
      linkStatusMappings([
        { value: 1, state: 'up' },
        null,
        { value: Number.NaN, state: 'down' },
        { value: '0', state: 'down' },
        { value: 0.5, state: 'amber' },
        { value: 0.5, state: 'degraded' },
      ])
    ).toEqual([
      { value: 0.5, state: 'degraded' },
      { value: 1, state: 'up' },
    ]);
  });

  test('anything but a list is no mappings', () => {
    expect(linkStatusMappings(undefined)).toEqual([]);
    expect(linkStatusMappings({ value: 0, state: 'down' })).toEqual([]);
  });
});

describe('the accessible name of a degraded link', () => {
  const base = { from: 'BORDER-2', to: 'FW-2', aText: '120 Gb/s', zText: '80 Gb/s', twoWay: true, down: false };

  test('says degraded after the ends', () => {
    expect(linkName({ ...base, degraded: true })).toBe(
      'BORDER-2 to FW-2, degraded, 120 Gb/s; FW-2 to BORDER-2, 80 Gb/s'
    );
  });

  test('DOWN and status unknown win over degraded (a VIA chain with segments in each state)', () => {
    expect(linkName({ ...base, down: true, degraded: true })).toMatch(/^BORDER-2 to FW-2, DOWN, /);
    expect(linkName({ ...base, unknown: true, degraded: true })).toMatch(/^BORDER-2 to FW-2, status unknown, /);
  });
});

// Primary/backup roles (#557): when a backup carries traffic.
describe('backupCarriesTraffic', () => {
  const side = (currentValue: number, hasValue = true) => ({ currentValue, hasValue });

  test('any side greater than Active Above, 0 when unset', () => {
    expect(backupCarriesTraffic([side(0), side(0)], undefined)).toBe(false);
    expect(backupCarriesTraffic([side(0), side(1)], undefined)).toBe(true);
    expect(backupCarriesTraffic([side(40e3), side(40e3)], 1e6)).toBe(false);
    expect(backupCarriesTraffic([side(1e6), side(0)], 1e6)).toBe(false);
    expect(backupCarriesTraffic([side(1e6 + 1), side(0)], 1e6)).toBe(true);
  });

  test('a side with no reading, or a broken Active Above, never makes it active', () => {
    expect(backupCarriesTraffic([side(5, false)], -1)).toBe(false);
    expect(backupCarriesTraffic([side(5)], 'x')).toBe(true);
    expect(backupCarriesTraffic([side(5)], Number.NaN)).toBe(true);
    expect(backupCarriesTraffic([side(Number.NaN)], -1)).toBe(false);
  });
});

test('linkRoleText', () => {
  expect(linkRoleText('primary', undefined)).toBe('Primary');
  expect(linkRoleText('backup', true)).toBe('Backup, carrying traffic');
  expect(linkRoleText('backup', false)).toBe('Backup, idle');
  expect(linkRoleText('backup', undefined)).toBe('Backup');
});

// The degraded outline and the active-backup halo must read as their own
// color around a line of any color, on the map's background, in both themes
// (#557): a new map's background is the theme's.
describe.each(['dark', 'light'] as const)('outline and halo colors on a %s map', (mode) => {
  const background = createTheme({ colors: { mode } }).colors.background.primary;

  test.each(DEFAULT_SCALE.map((t) => t.color))(
    'the default Degraded Color around a %s line: far from the line, 3:1 on the map',
    (line) => {
      const outline = degradedOutlineColor(DEGRADED_COLOR, [line], background);
      expect(colorDistance(outline, line)).toBeGreaterThanOrEqual(MIN_LINE_DISTANCE);
      expect(colorManipulator.getContrastRatio(outline, background)).toBeGreaterThanOrEqual(MIN_GRAPHIC_CONTRAST);
    }
  );

  test('the outline keeps the Degraded Color (made to read on the map) where it differs from the line', () => {
    expect(colorDistance(degradedOutlineColor(DEGRADED_COLOR, ['#73BF69'], background), DEGRADED_COLOR)).toBeLessThan(
      MIN_LINE_DISTANCE
    );
  });

  test('the outline checks both halves of a link', () => {
    const outline = degradedOutlineColor(DEGRADED_COLOR, ['#73BF69', '#FF9830'], background);
    expect(colorDistance(outline, '#FF9830')).toBeGreaterThanOrEqual(MIN_LINE_DISTANCE);
  });

  test.each(['#5794F2', '#3274D9', '#1F60C4', '#8AB8FF', '#C0D8FF'])(
    'the active-backup halo around a blue %s line is not blue',
    (line) => {
      expect(colorDistance(activeBackupHaloColor([line], background), line)).toBeGreaterThanOrEqual(MIN_LINE_DISTANCE);
    }
  );

  test.each(DEFAULT_SCALE.map((t) => t.color))('the halo stays blue around a %s line', (line) => {
    expect(activeBackupHaloColor([line], background)).toBe(ACTIVE_BACKUP_COLOR);
  });
});
