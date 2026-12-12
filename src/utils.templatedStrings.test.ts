// templatedStrings (#566): the saved strings whose resolved value the panel
// watches, so a variable change rebuilds what it drew from them.
import { templatedStrings } from './utils';

describe('templatedStrings (#566)', () => {
  test('finds $var, ${var} and [[var]] strings anywhere in nodes and links, in order', () => {
    const nodes = [
      { label: 'CORE-A ($env)', dashboardLink: '/d/x?var-env=${env}', colors: { font: '#fff' } },
      { label: 'plain', tooltipMetrics: [{ label: 'Lat', query: 'LAT [[edge]]' }] },
    ];
    const links = [{ sides: { A: { query: 'traffic-$site', portLabel: 'ge-0/0/1' } }, units: 'bps' }];
    expect(templatedStrings([nodes, links])).toEqual([
      'CORE-A ($env)',
      '/d/x?var-env=${env}',
      'LAT [[edge]]',
      'traffic-$site',
    ]);
  });

  test('a map without variables has nothing to watch', () => {
    expect(templatedStrings([[{ label: 'A', position: [1, 2] }], [{ units: 'bps' }]])).toEqual([]);
  });

  test('hostile values: null, numbers, deep or cyclic objects never throw', () => {
    const cyclic: Record<string, unknown> = { label: 'x$y' };
    cyclic.self = cyclic;
    expect(() => templatedStrings([null, 7, undefined, cyclic])).not.toThrow();
    expect(templatedStrings([cyclic])[0]).toBe('x$y');
  });
});
