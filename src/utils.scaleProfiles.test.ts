// resolveScales / scaleForLink (#469): the one place a link's color scale is
// decided. The default scale must read today's panel-wide fields exactly as
// the panel always has; profiles are read defensively from hand-editable JSON.
import { Weathermap } from './types';
import { getData, theme } from './testData';
import {
  handleVersionedStateUpdates,
  needsMigration,
  resolveScales,
  savedScaleProfiles,
  scaleForLink,
  linkUnits,
  opaqueOver,
  unitSymbol,
} from './utils';

const map = () => handleVersionedStateUpdates(getData(theme), theme);
const unsorted = [
  { percent: 50, color: '#333333' },
  { percent: 0, color: '#111111' },
];

describe('resolveScales (#469)', () => {
  test("the default scale is today's panel scale: saved order, percent mode, unsigned", () => {
    const wm = map();
    wm.scale = unsorted;
    const { fallback, byId } = resolveScales(wm);
    expect(fallback).toEqual({
      key: undefined,
      thresholds: unsorted,
      mode: 'percent',
      unit: undefined,
      signed: false,
      title: 'Traffic Load',
      showLegend: true,
    });
    // The saved array itself, not a sorted copy.
    expect(fallback.thresholds).toBe(wm.scale);
    expect(byId.size).toBe(0);
  });

  test('a signed default sorts its thresholds and reads mode and unit', () => {
    const wm = map();
    wm.scale = unsorted;
    wm.settings.link.signedValues = true;
    wm.settings.colorScaleMode = 'value';
    wm.settings.scale.scaleUnit = 'dBm';
    expect(resolveScales(wm).fallback).toEqual(
      expect.objectContaining({ thresholds: [unsorted[1], unsorted[0]], mode: 'value', unit: 'dBm', signed: true })
    );
  });

  test('profiles: sorted thresholds, defaults for absent fields, legend title falls back to the name', () => {
    const wm = map();
    wm.scaleProfiles = [
      { id: 'a', name: 'A', thresholds: unsorted },
      {
        id: 'b',
        name: 'B',
        mode: 'value',
        unit: 'dBm',
        signedValues: true,
        thresholds: [],
        legend: { title: 'Rx', show: false },
      },
    ];
    const { byId } = resolveScales(wm);
    expect(byId.get('a')).toEqual({
      key: 'a',
      thresholds: [unsorted[1], unsorted[0]],
      mode: 'percent',
      unit: undefined,
      signed: false,
      title: 'A',
      showLegend: true,
    });
    expect(byId.get('b')).toEqual({
      key: 'b',
      thresholds: [],
      mode: 'value',
      unit: 'dBm',
      signed: true,
      title: 'Rx',
      showLegend: false,
    });
  });

  test('hostile profiles are skipped; on duplicate ids the first wins', () => {
    const wm = map() as unknown as Record<string, unknown>;
    wm.scaleProfiles = [
      null,
      3,
      'x',
      { name: 'no id' },
      { id: '' },
      { id: 'a', name: 'first' },
      { id: 'a', name: 'second' },
    ];
    const scales = resolveScales(wm as unknown as Weathermap);
    expect(Array.from(scales.byId.keys())).toEqual(['a']);
    expect(scales.byId.get('a')!.title).toBe('first');
    expect(scales.byId.get('a')!.thresholds).toEqual([]);
    expect(savedScaleProfiles(wm as unknown as Weathermap).map((p) => p.name)).toEqual(['first']);
    for (const bad of [undefined, null, 'x', {}, 7]) {
      wm.scaleProfiles = bad;
      expect(resolveScales(wm as unknown as Weathermap).byId.size).toBe(0);
    }
    expect(resolveScales(undefined).fallback.thresholds).toEqual([]);
  });

  test('scaleForLink: the profile, or the default for no, unknown or malformed ids', () => {
    const wm = map();
    wm.scaleProfiles = [{ id: 'a', name: 'A', thresholds: [] }];
    const scales = resolveScales(wm);
    expect(scaleForLink(scales, { scaleProfile: 'a' }).key).toBe('a');
    for (const id of [undefined, '', 'gone', 7, null, { id: 'a' }]) {
      expect(scaleForLink(scales, { scaleProfile: id as unknown as string })).toBe(scales.fallback);
    }
    expect(scaleForLink(scales, undefined)).toBe(scales.fallback);
  });

  test('linkUnits: Link Units, then a value-mode profile unit, then the panel default, then bps', () => {
    const wm = map();
    wm.scaleProfiles = [
      { id: 'rx', name: 'Rx', mode: 'value', unit: 'dBm', thresholds: [] },
      { id: 'pct', name: 'Pct', mode: 'percent', unit: 'dBm', thresholds: [] },
      { id: 'nounit', name: 'No unit', mode: 'value', thresholds: [] },
    ];
    const scales = resolveScales(wm);
    expect(linkUnits({ units: 'celsius', scaleProfile: 'rx' }, scales, 'Bps')).toBe('celsius');
    expect(linkUnits({ units: undefined, scaleProfile: 'rx' }, scales, 'Bps')).toBe('dBm');
    expect(linkUnits({ units: undefined, scaleProfile: 'pct' }, scales, 'Bps')).toBe('Bps');
    expect(linkUnits({ units: undefined, scaleProfile: 'nounit' }, scales, 'Bps')).toBe('Bps');
    expect(linkUnits({ units: undefined, scaleProfile: 'gone' }, scales, 'Bps')).toBe('Bps');
    // A link on the default scale: exactly the chain from before profiles.
    expect(linkUnits({ units: undefined }, scales, 'Bps')).toBe('Bps');
    expect(linkUnits({ units: undefined }, scales, undefined)).toBe('bps');
    expect(linkUnits({ units: '' }, scales, '')).toBe('bps');
  });

  test('opaqueOver: alpha below 1 is blended over the base; opaque and unreadable colors', () => {
    const base = '#181b1f';
    expect(opaqueOver('#00000000', base)).toBe('rgb(24, 27, 31)');
    expect(opaqueOver('#ffffff00', base)).toBe('rgb(24, 27, 31)');
    expect(opaqueOver('transparent', base)).toBe('rgb(24, 27, 31)');
    expect(opaqueOver('rgba(255, 255, 255, 0.5)', base)).toBe('rgb(140, 141, 143)');
    // 0x80 alpha reads as 0.5.
    expect(opaqueOver('#ff000080', base)).toBe('rgb(140, 14, 16)');
    expect(opaqueOver('#123456', base)).toBe('#123456');
    expect(opaqueOver('rgb(1, 2, 3)', base)).toBe('rgb(1, 2, 3)');
    // The panel validates colors (safeCssColor) before; anything opaque or
    // unreadable is passed through.
    expect(opaqueOver('not a color', base)).toBe('not a color');
  });

  test('a default scale in Absolute Value mode never lends its Scale Unit to links', () => {
    // The hard rule behind profileLinkUnit's default-scale guard.
    const wm = map();
    wm.settings.colorScaleMode = 'value';
    wm.settings.scale.scaleUnit = 'dBm';
    const scales = resolveScales(wm);
    expect(scales.fallback.unit).toBe('dBm');
    expect(linkUnits({ units: undefined }, scales, 'bps')).toBe('bps');
  });

  test('unitSymbol: the symbol a value is written with, or the id when there is none', () => {
    expect(unitSymbol('celsius')).toBe('°C');
    expect(unitSymbol('dBm')).toBe('dBm');
    expect(unitSymbol('bps')).toBe('b/s');
    expect(unitSymbol('percent')).toBe('%');
    expect(unitSymbol('widgets')).toBe('widgets');
  });

  test('profiles never mark a current map for migration', () => {
    const wm = map();
    wm.scaleProfiles = [{ id: 'a', name: 'A', thresholds: [] }];
    wm.links[0].scaleProfile = 'a';
    expect(needsMigration(wm)).toBe(false);
  });
});
