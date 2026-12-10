// Text was measured in 'Roboto' while the map draws every label in the SVG's
// font-family (sans-serif). Label pills and the collision boxes built from the
// measurement were sized for a font that is not on screen, a few pixels off.
// Text must be measured in the family the map is drawn in.
//
// jest-canvas-mock measures every font alike (width = number of characters),
// so this file installs a canvas whose widths depend on the font family: 6 px
// per character in the family the map draws, 9 px in any other.
import React from 'react';
import { dateTime, FieldType, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

const fontsMeasured: string[] = [];
const DRAWN_PX = 6;
const OTHER_PX = 9;
// The first measureText call in this file creates the measuring canvas, so
// installing the context here (before any render) is enough.
HTMLCanvasElement.prototype.getContext = function () {
  return {
    font: '10px serif',
    measureText(this: { font: string }, text: string) {
      fontsMeasured.push(this.font);
      const perChar = / sans-serif$/.test(this.font) ? DRAWN_PX : OTHER_PX;
      return { width: text.length * perChar, actualBoundingBoxAscent: 7 } as TextMetrics;
    },
  } as unknown as CanvasRenderingContext2D;
} as unknown as typeof HTMLCanvasElement.prototype.getContext;

const renderMap = () => {
  const weathermap = handleVersionedStateUpdates(getData(theme), theme);
  weathermap.links[0].sides.A.query = 'out';
  weathermap.links[0].sides.Z.query = 'in';
  const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };
  const props = {
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [1000, 2000] },
            { name: 'out', type: FieldType.number, values: [10, 20] },
            { name: 'in', type: FieldType.number, values: [30, 40] },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: 'utc',
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
  return { weathermap, ...render(<WeathermapPanel {...props} />) };
};

test('text is measured in the font family the map draws it in', () => {
  const { container } = renderMap();
  const drawnFamily = container.querySelector('svg')!.getAttribute('font-family');
  expect(drawnFamily).toBe('sans-serif');
  expect(fontsMeasured.length).toBeGreaterThan(0);
  for (const font of fontsMeasured) {
    expect(font).toMatch(new RegExp(`^\\d+(\\.\\d+)?px ${drawnFamily}$`));
  }
});

test('a link value pill is sized for the text as drawn', () => {
  const { container, weathermap } = renderMap();
  const fs = weathermap.settings.fontSizing.link;
  const labels = Array.from(container.querySelectorAll('[data-testid="link-value-label"]'));
  expect(labels.length).toBeGreaterThan(0);
  for (const label of labels) {
    const text = label.querySelector('text')!.textContent!;
    const pill = label.querySelector('rect')!;
    // Text width in the drawn font, plus the pill's padding of 1.5 × font size.
    expect(Number(pill.getAttribute('width'))).toBeCloseTo(text.length * DRAWN_PX + fs * 1.5);
  }
});
