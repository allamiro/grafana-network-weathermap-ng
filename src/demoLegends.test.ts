// A demo's legends explain the colors on its map (#722).
//
// The color scale is drawn on every map, links or not, and Scale Size sets
// its swatches: at width 0 it is a column of ranges with no colors beside
// them. The rack port board had one, titled Load, on a map with no links at
// all: its port colors are status colors (the ports' Threshold Mappings),
// which only the status legend can name. So no demo draws a scale without
// swatches, and a board that is status-colored nodes and nothing else names
// every one of those colors in its status legend.
import fs from 'fs';
import path from 'path';

const dir = path.join(__dirname, '..', 'testing', 'grafana', 'dashboards');

// Saved by hand in the legacy pre-v14 options format, which keeps its scale
// settings elsewhere: the migration fixture, not a demo.
const LEGACY = ['all_dashboards.json'];

// Every weathermap of the demo dashboards: [name, weathermap options].
const maps: Array<[string, any]> = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.json') && !LEGACY.includes(f))
  .sort()
  .flatMap((file) =>
    (JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).panels ?? [])
      .filter((p: any) => Array.isArray(p.options?.weathermap?.nodes))
      .map((p: any, i: number) => [`${file} #${i}`, p.options.weathermap] as [string, any])
  );

const lower = (color: unknown) => String(color).toLowerCase();

test('the demo dashboards are read', () => {
  expect(maps.length).toBeGreaterThan(90);
  expect(maps.map(([name]) => name)).toContain('wm-rack-ports.json #0');
});

test.each(maps)('%s: a color scale has swatches', (_name, wm) => {
  const thresholds = wm.scale ?? [];
  if (thresholds.length === 0) {
    // No scale at all: nothing is drawn but its title, so it has none.
    expect(wm.settings.scale.title).toBe('');
    return;
  }
  expect(wm.settings.scale.size.width).toBeGreaterThan(0);
});

const statusBoards = maps.filter(
  ([, wm]) => wm.links.length === 0 && wm.nodes.some((n: any) => (n.statusValueMappings ?? []).length > 0)
);

test('the rack port board is a board of status-colored nodes', () => {
  expect(statusBoards.map(([name]) => name)).toContain('wm-rack-ports.json #0');
});

test.each(statusBoards)('%s: the status legend names every status color', (_name, wm) => {
  const mapped = new Set<string>(
    wm.nodes.flatMap((n: any) => (n.statusValueMappings ?? []).map((m: any) => lower(m.color)))
  );
  const legend = wm.settings.statusLegend;
  expect(legend?.enabled).toBe(true);
  const rows: Array<{ color: string; label: string }> = legend.items;
  expect(new Set(rows.map((row) => lower(row.color)))).toEqual(mapped);
  rows.forEach((row) => expect(row.label.trim()).not.toBe(''));
});
