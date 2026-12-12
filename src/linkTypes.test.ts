// Link types (#268): the defaults each type lends, and the rule that a link's
// own settings always win over them. getLinkPresentation is the one place
// that rule lives, so the panel, the editor and the legend cannot disagree.
import { LINK_TYPES, Link } from 'types';
import {
  getLinkPresentation,
  isLinkLineStyle,
  isLinkType,
  LINK_TYPE_DEFAULTS,
  lineStyleDash,
  linkTypeLegendRows,
  linkTypeName,
} from 'linkTypes';

type TypeFields = Pick<Link, 'type' | 'typeLabel' | 'lineStyle' | 'valueLabels' | 'singleDirection'>;
// Hand-edited JSON can hold anything in these keys.
const p = (fields: Record<string, unknown>) => getLinkPresentation(fields as unknown as TypeFields);

describe('a link without a type (#268)', () => {
  test('resolves to how every link drew before types: solid, labels shown, direction untouched', () => {
    expect(p({})).toEqual({
      type: undefined,
      name: undefined,
      marker: undefined,
      lineStyle: 'solid',
      valueLabels: true,
      singleDirection: undefined,
    });
  });

  test.each([['bogus'], [''], [null], [42], [{ type: 'fiber' }], ['Fiber'], ['__proto__'], ['toString']])(
    'a saved type of %p names no type',
    (type) => {
      expect(isLinkType(type)).toBe(false);
      expect(p({ type })).toEqual(p({}));
    }
  );

  test('a link without a type keeps its own Single Direction, whatever it holds', () => {
    // undefined leaves the drawn link's own value alone, so a saved
    // `singleDirection: "yes"` stays as truthy as it always was.
    for (const singleDirection of [true, false, null, 'yes', undefined]) {
      expect(p({ singleDirection }).singleDirection).toBeUndefined();
    }
  });

  test('its own Line Style and Value Labels still apply', () => {
    expect(p({ lineStyle: 'dotted' }).lineStyle).toBe('dotted');
    expect(p({ valueLabels: false }).valueLabels).toBe(false);
  });

  test('an unknown line style or a non-boolean Value Labels is ignored', () => {
    for (const lineStyle of ['wavy', '', null, 3, 'Dashed']) {
      expect(isLinkLineStyle(lineStyle)).toBe(false);
      expect(p({ type: 'fiber', lineStyle }).lineStyle).toBe('dashed');
    }
    for (const valueLabels of ['false', 0, null, 'yes']) {
      expect(p({ type: 'management', valueLabels }).valueLabels).toBe(false);
      expect(p({ valueLabels }).valueLabels).toBe(true);
    }
  });
});

describe("each type's defaults (#268)", () => {
  test.each([
    ['network', 'Network', 'solid', false, true, 'N'],
    ['fiber', 'Fiber', 'dashed', false, true, 'F'],
    ['copper', 'Copper', 'solid', false, true, 'Cu'],
    ['power', 'Power', 'solid', true, true, 'P'],
    ['management', 'Management', 'solid', false, false, 'M'],
    ['storage', 'Storage', 'dash-dot', false, true, 'S'],
    ['logical', 'Logical', 'dotted', false, true, 'L'],
    ['custom', 'Custom', 'solid', false, true, 'C'],
  ])('%s: %s, %s line, one way %p, labels %p, marker %s', (type, name, lineStyle, oneWay, labels, marker) => {
    expect(p({ type })).toEqual({ type, name, marker, lineStyle, valueLabels: labels, singleDirection: oneWay });
  });

  test('the table covers every type, in the order the editor lists them', () => {
    expect(Object.keys(LINK_TYPE_DEFAULTS)).toEqual([...LINK_TYPES]);
  });

  test('a custom type is called by its own name, and marked with its first letter', () => {
    expect(p({ type: 'custom', typeLabel: '  dark   fiber ' })).toMatchObject({ name: 'dark fiber', marker: 'D' });
    // Blank, or not text: "Custom".
    expect(p({ type: 'custom', typeLabel: '   ' })).toMatchObject({ name: 'Custom', marker: 'C' });
    expect(p({ type: 'custom', typeLabel: 7 })).toMatchObject({ name: 'Custom', marker: 'C' });
    // A name that starts with an emoji keeps the whole character.
    expect(p({ type: 'custom', typeLabel: '⚡ feed' }).marker).toBe('⚡');
    // The built-in types ignore it.
    expect(linkTypeName({ type: 'fiber', typeLabel: 'Dark fiber' })).toBe('Fiber');
    expect(linkTypeName({ typeLabel: 'Dark fiber' })).toBeUndefined();
  });
});

describe("a link's own settings win over its type's (#268)", () => {
  test('Line Style', () => {
    expect(p({ type: 'fiber', lineStyle: 'solid' }).lineStyle).toBe('solid');
    expect(p({ type: 'network', lineStyle: 'dashed' }).lineStyle).toBe('dashed');
  });

  test('Value Labels', () => {
    expect(p({ type: 'management', valueLabels: true }).valueLabels).toBe(true);
    expect(p({ type: 'network', valueLabels: false }).valueLabels).toBe(false);
  });

  test("Single Direction: only a boolean is the link's own; anything else takes the type's", () => {
    // undefined = the drawn link keeps its own value.
    expect(p({ type: 'power', singleDirection: false }).singleDirection).toBeUndefined();
    expect(p({ type: 'fiber', singleDirection: true }).singleDirection).toBeUndefined();
    expect(p({ type: 'power' }).singleDirection).toBe(true);
    expect(p({ type: 'power', singleDirection: null }).singleDirection).toBe(true);
    expect(p({ type: 'network', singleDirection: 'yes' }).singleDirection).toBe(false);
  });

  test("the type's name and marker stay whatever the link overrides", () => {
    const own = p({ type: 'power', lineStyle: 'dotted', valueLabels: false, singleDirection: false });
    expect(own).toMatchObject({ type: 'power', name: 'Power', marker: 'P' });
  });
});

describe('line style dashes (#268)', () => {
  test('solid has no dash, so the line draws as before', () => {
    expect(lineStyleDash('solid', 8)).toEqual({});
  });

  test('the dash scales with the line width', () => {
    expect(lineStyleDash('dashed', 4)).toEqual({ strokeDasharray: '12 8' });
    expect(lineStyleDash('dotted', 4)).toEqual({ strokeDasharray: '0 8', strokeLinecap: 'round' });
    expect(lineStyleDash('dash-dot', 4)).toEqual({ strokeDasharray: '12 6 0 6', strokeLinecap: 'round' });
    expect(lineStyleDash('dashed', 1.5)).toEqual({ strokeDasharray: '4.5 3' });
  });

  test('a width that is not a positive number dashes as width 1, never NaN', () => {
    for (const width of [NaN, 0, -3, Infinity]) {
      expect(lineStyleDash('dashed', width)).toEqual({ strokeDasharray: '3 2' });
    }
  });
});

describe('legend rows (#268)', () => {
  test('one row per type used, in type order, a custom type per name, links without a type add none', () => {
    const rows = linkTypeLegendRows([
      p({ type: 'power' }),
      p({}),
      undefined,
      p({ type: 'custom', typeLabel: 'Serial' }),
      p({ type: 'fiber', lineStyle: 'solid' }),
      p({ type: 'power', singleDirection: false }),
      p({ type: 'custom', typeLabel: 'Dark fiber' }),
      p({ type: 'custom', typeLabel: 'Serial' }),
      p({ type: 'bogus' }),
    ]);
    expect(rows).toEqual([
      { key: 'fiber', name: 'Fiber', marker: 'F', lineStyle: 'dashed', singleDirection: false },
      { key: 'power', name: 'Power', marker: 'P', lineStyle: 'solid', singleDirection: true },
      { key: 'custom:Dark fiber', name: 'Dark fiber', marker: 'D', lineStyle: 'solid', singleDirection: false },
      { key: 'custom:Serial', name: 'Serial', marker: 'S', lineStyle: 'solid', singleDirection: false },
    ]);
  });

  test('a map without types has no rows', () => {
    expect(linkTypeLegendRows([p({}), p({ lineStyle: 'dashed' }), undefined])).toEqual([]);
  });
});
