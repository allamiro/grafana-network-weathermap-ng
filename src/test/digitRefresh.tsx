// A data refresh that changes only the digits of the values moves nothing
// on the map (#722): what the digits-only checks share. A map is drawn with
// every value written in 1s, refreshed to the same values in 8s, and drawn
// anew with the 8s; in a font whose 1 is narrower than its other digits, as
// most proportional fonts' is, every value label is then drawn in a wider
// pill, and no value label or port label may be anywhere else, or another
// size. Nor may what keeps clear of the value labels: a link type marker, a
// ✕ or ! badge, a zone's label, a legend.
//
// The legends are placed in a browser, which lays them out; under jsdom the
// checks place them as legendOverlap.test.tsx does (legendBoxes), from what
// the panel gave its legend placement to keep clear of. A test file that
// wants them read mocks 'legendPlacement' so that useLegendSpots is a
// jest.fn around the real one.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { DataFrame, PanelProps } from '@grafana/data';
import { useLegendSpots } from 'legendPlacement';
import { MapContent } from 'legendContent';
import { WeathermapPanel } from '../WeathermapPanel';
import { drawnLabels } from './labelGeometry';
import { mapSvg } from './labelBoxes';
import { legendBoxes, mapFit, panelContent } from './legendBoxes';

type Json = any;

/** Text in a font whose 1 is narrower than its other characters: 0.3 em, the rest 0.55 em. */
export const narrowOnesWidth = (text: string, fs: number) =>
  Array.from(`${text}`).reduce((w, ch) => w + (ch === '1' ? 0.3 : 0.55) * fs, 0);

/** A value with its digits all `digit`: as large, and written as long, with the same unit and sign. */
export const inDigits = (value: number, digit: 1 | 8): number => {
  if (!Number.isFinite(value) || value === 0) {
    return value;
  }
  const exponent = Math.floor(Math.log10(Math.abs(value)));
  return Math.sign(value) * digit * 111 * 10 ** (exponent - 2);
};

/** The frames with every number of the fields `which` picks written in `digit`. */
export const framesInDigits = (
  frames: DataFrame[],
  digit: 1 | 8,
  which: (frame: DataFrame, field: number) => boolean = (_frame, field) => field > 0
): DataFrame[] =>
  frames.map((frame) => ({
    ...frame,
    fields: frame.fields.map((field, k) =>
      which(frame, k)
        ? { ...field, values: field.values.map((v: unknown) => (typeof v === 'number' ? inDigits(v, digit) : v)) }
        : field
    ),
  }));

/** A value label or a port label where it is drawn. */
export interface LinkLabel {
  // value:<n> or port:<n>, in drawing order
  key: string;
  text: string;
  // its middle, its font size, and the way its text runs
  x: number;
  y: number;
  fs: number;
  ux: number;
  uy: number;
  // how wide it is drawn
  width: number;
}

/** Every value label and port label of the map drawn in `root`. */
export const linkLabels = (root: Element): LinkLabel[] => {
  const svg = mapSvg(root);
  return svg
    ? drawnLabels(svg)
        .filter((l) => !l.key.startsWith('node:'))
        .map((l) => {
          const s = l.shapes[0];
          return { key: l.key, text: l.text, x: s.cx, y: s.cy, fs: l.fs, ux: s.ux, uy: s.uy, width: 2 * s.hw };
        })
    : [];
};

// A label's middle is read back from its markup with a sum or two: the same
// place to a millionth of a unit.
const SAME = 1e-6;

/** The labels of `before` that are not in the same place, at the same size and turned the same way, in `after`. */
export const movedLabels = (before: LinkLabel[], after: LinkLabel[]): string[] => {
  const moved = before.flatMap((l, k) => {
    const now = after[k];
    const same =
      now !== undefined &&
      now.key === l.key &&
      (['x', 'y', 'fs', 'ux', 'uy'] as const).every((at) => Math.abs(now[at] - l[at]) <= SAME);
    return same
      ? []
      : [
          `${l.key} "${l.text}" at ${l.x.toFixed(2)},${l.y.toFixed(2)} size ${l.fs}` +
            (now ? `, then at ${now.x.toFixed(2)},${now.y.toFixed(2)} size ${now.fs}` : ', then not drawn'),
        ];
  });
  return after.length > before.length ? [...moved, `${after.length - before.length} more labels drawn`] : moved;
};

/** A link type marker, a ✕ or ! badge, a zone's label or a legend, where it is drawn. */
export interface MapMark {
  // marker:<n>, badge:<n> and zone:<n> in drawing order, legend:<its name>
  key: string;
  // every number that places it: its middle and radius, or its box
  at: number[];
}

/**
 * Every link type marker, ✕ and ! badge, zone label and legend of the map
 * drawn in `root`, in a panel `panel.width` by `panel.height` px.
 */
export const mapMarks = (root: Element, panel: { width: number; height: number }): MapMark[] => {
  const svg = mapSvg(root);
  const wrapper = svg?.parentElement;
  if (!svg || !wrapper) {
    return [];
  }
  const numbers = (el: Element | null, names: string[]) =>
    el ? names.map((name) => parseFloat(el.getAttribute(name) ?? 'NaN')) : [];
  const circles = (kind: string, selector: string): MapMark[] =>
    Array.from(svg.querySelectorAll(selector)).map((g, k) => ({
      key: `${kind}:${k}`,
      at: numbers(g.querySelector(':scope > circle'), ['cx', 'cy', 'r']),
    }));
  // A zone's label: its chip, its text and, on a zone that is down, its badge.
  const zones = Array.from(svg.querySelectorAll('[data-zone-label-id]')).map((g, k) => ({
    key: `zone:${k}`,
    at: [
      ...numbers(g.querySelector('[data-testid="zone-label-chip"]'), ['x', 'y', 'width', 'height']),
      ...numbers(g.querySelector(':scope > text'), ['x', 'y', 'font-size']),
      ...numbers(g.querySelector('[data-testid="zone-down-badge"] > circle'), ['cx', 'cy', 'r']),
    ],
  }));
  // The legends where a browser shows them, clear of what the panel says the map draws.
  const timeline = wrapper.querySelector('[data-testid="weathermap-timeline"]') !== null;
  const calls = jest.isMockFunction(useLegendSpots) ? useLegendSpots.mock.calls : [];
  const given: (() => MapContent | undefined) | undefined = calls.at(-1)?.[6];
  const drawn = given?.();
  const content = drawn && panelContent(drawn, mapFit(svg, panel, false), mapFit(svg, panel, timeline));
  const legends = legendBoxes(wrapper, panel, content).map((l) => ({
    key: `legend:${l.name}`,
    at: [l.box.left, l.box.top, l.box.width, l.box.height],
  }));
  return [
    ...circles('marker', '[data-testid="link-type-marker"]'),
    ...circles('badge', '[data-testid="link-down-marker"], [data-testid="link-degraded-marker"]'),
    ...zones,
    ...legends,
  ];
};

/** The marks of `before` that are not in the same place, at the same size, in `after`, and the ones only `after` has. */
export const movedMarks = (before: MapMark[], after: MapMark[]): string[] => {
  const places = (at: number[]) => at.map((v) => v.toFixed(2)).join(',');
  const then = new Map(after.map((m) => [m.key, m.at]));
  const moved = before.flatMap((m) => {
    const now = then.get(m.key);
    const same =
      now !== undefined &&
      now.length === m.at.length &&
      m.at.every((v, n) => Math.abs(now[n] - v) <= SAME || (Number.isNaN(v) && Number.isNaN(now[n])));
    return same ? [] : [`${m.key} at ${places(m.at)}, then ${now ? `at ${places(now)}` : 'not drawn'}`];
  });
  const was = new Set(before.map((m) => m.key));
  return [...moved, ...after.filter((m) => !was.has(m.key)).map((m) => `${m.key} not drawn, then at ${places(m.at)}`)];
};

/** A text with its digits masked: two that differ only in digits are the same. */
export const digitsMasked = (text: string) => text.replace(/\d/g, '#');

export interface DigitRefresh {
  // drawn with the 1s; refreshed from them to the 8s; a new panel opened on the 8s
  ones: LinkLabel[];
  refreshed: LinkLabel[];
  eights: LinkLabel[];
  // the markers, badges, zone labels and legends of each
  marks: { ones: MapMark[]; refreshed: MapMark[]; eights: MapMark[] };
}

/** The map of `propsOf` drawn with its values in 1s, refreshed to 8s, and drawn anew with the 8s. */
export const digitRefresh = async (
  propsOf: (digit: 1 | 8) => PanelProps<Json>,
  wrap: (panel: React.ReactElement) => React.ReactElement = (panel) => panel
): Promise<DigitRefresh> => {
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  const panel = propsOf(1);
  try {
    const { container, rerender } = render(wrap(<WeathermapPanel {...panel} />));
    await settle();
    const ones = linkLabels(container);
    const marks = { ones: mapMarks(container, panel), refreshed: [] as MapMark[], eights: [] as MapMark[] };
    rerender(wrap(<WeathermapPanel {...propsOf(8)} />));
    await settle();
    const refreshed = linkLabels(container);
    marks.refreshed = mapMarks(container, panel);
    cleanup();
    const anew = render(wrap(<WeathermapPanel {...propsOf(8)} />));
    await settle();
    marks.eights = mapMarks(anew.container, panel);
    return { ones, refreshed, eights: linkLabels(anew.container), marks };
  } finally {
    cleanup();
    // The calls hold each render's content, and with it the render.
    if (jest.isMockFunction(useLegendSpots)) {
      useLegendSpots.mockClear();
    }
  }
};

/**
 * What a digits-only refresh did to the map: the labels that moved, and the
 * markers, badges, zone labels and legends that did, on the refresh and
 * between the two panels opened anew, and whether it was one: the same
 * labels, their texts apart in digits alone, a value label drawn wider or
 * narrower.
 */
export const digitRefreshFacts = ({ ones, refreshed, eights, marks }: DigitRefresh) => {
  const values = (labels: LinkLabel[]) => labels.filter((l) => l.key.startsWith('value:'));
  const [was, now] = [values(ones), values(eights)];
  const drawn = (kind: string) => marks.ones.filter((m) => m.key.startsWith(`${kind}:`)).length;
  return {
    values: was.length,
    ports: ones.length - was.length,
    markers: drawn('marker'),
    badges: drawn('badge'),
    zones: drawn('zone'),
    legends: drawn('legend'),
    moved: [
      ...movedLabels(ones, refreshed).map((m) => `refreshed: ${m}`),
      ...movedLabels(ones, eights).map((m) => `drawn anew: ${m}`),
      ...movedMarks(marks.ones, marks.refreshed).map((m) => `refreshed: ${m}`),
      ...movedMarks(marks.ones, marks.eights).map((m) => `drawn anew: ${m}`),
    ],
    // the same labels, their texts the same but for the digits
    onlyDigits:
      ones.length === eights.length &&
      ones.length === refreshed.length &&
      ones.every(
        (l, k) => digitsMasked(l.text) === digitsMasked(eights[k].text) && refreshed[k].text === eights[k].text
      ),
    // the value labels drawn wider or narrower by more than a unit
    resized: was.filter((l, k) => Math.abs(l.width - now[k].width) > 1).length,
  };
};
