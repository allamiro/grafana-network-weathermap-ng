// Saved colours (#574): a map whose saved colours are named CSS colours
// (white, transparent), image backgrounds with them, 8-digit or 4-digit hex,
// or junk must render, never crash the panel. Grafana's own contrast helper
// rejects named colours, so the panel must never hand it a raw saved colour.
// Maps with ordinary hex colours are covered by the render-control
// snapshots, which must not change. Translucent colours over a see-through
// panel are drawn as saved, not blended against black (#615).
import React from 'react';
import { createTheme, dateTime, FieldType, getTimeZone, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions, Weathermap } from './types';
import { getData2, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';
import { emotionStyle } from './test/renderSnapshot';

const timeRange = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

const panelProps = (wm: Weathermap) =>
  ({
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [1000, 2000] },
            { name: 'traffic', type: FieldType.number, values: [10, 60] },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: getTimeZone(),
    options: { weathermap: wm },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  }) as unknown as PanelProps<SimpleOptions>;

const map = () => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  wm.links.forEach((l) => {
    l.sides.A.query = 'traffic';
    l.sides.Z.query = 'traffic';
    l.sides.A.bandwidth = 100;
    l.sides.Z.bandwidth = 100;
  });
  wm.settings.panel.showTimestamp = true;
  return wm;
};

const renders = (wm: Weathermap) => {
  const { container, unmount } = render(<WeathermapPanel {...panelProps(wm)} />);
  expect(screen.getAllByTestId('link')).toHaveLength(2);
  expect(screen.getAllByTestId('color-scale')).toHaveLength(1);
  return { container, unmount };
};

describe('saved colours never crash the panel (#574)', () => {
  test.each([
    'transparent',
    'white',
    'Black',
    'image|transparent|bg.png',
    'image|white|bg.png',
    '#00000000',
    '#ffffff80',
    '#0008',
    'hsl(0, 0%, 100%)',
    'not-a-color',
  ])('panel background %s', (backgroundColor) => {
    const wm = map();
    wm.settings.panel.backgroundColor = backgroundColor;
    renders(wm).unmount();
  });

  test('named and 8-digit hex colours on links, labels, nodes and the legend', () => {
    const wm = map();
    wm.settings.panel.backgroundColor = 'white';
    wm.settings.link.stroke.color = 'gray';
    wm.settings.link.label.background = '#00000080';
    wm.settings.link.label.border = 'transparent';
    wm.settings.link.label.font = 'white';
    wm.settings.scale.backgroundColor = 'transparent';
    wm.nodes.forEach((n) => {
      n.colors = { font: 'black', background: '#ffffff80', border: 'transparent', statusDown: 'red' };
    });
    renders(wm).unmount();
  });

  test('the corner timestamp and the legend read their text colour off a named background', () => {
    const wm = map();
    wm.settings.panel.backgroundColor = 'white';
    const { container } = renders(wm);
    // The panel draws with Grafana's theme; its contrast text on white.
    const dark = createTheme().colors.getContrastText('#ffffff');
    const timestamp = Array.from(container.querySelectorAll('div, span')).find(
      (el) => /\d{4}/.test(el.textContent ?? '') && el.children.length === 0
    )!;
    expect(emotionStyle(timestamp).color).toBe(dark);
    expect(emotionStyle(screen.getByTestId('color-scale').firstElementChild!).color).toBe(dark);
  });
});

describe('translucent colours are drawn as the browser blends them (#615)', () => {
  const nodeBox = (label: string) => screen.getByText(label, { selector: 'text' }).closest('g')!.querySelector('rect')!;
  const pill = () => screen.getAllByTestId('link-value-label')[0].querySelector('rect')!;

  const translucentMap = (backgroundColor: string, fill: string, label: string) => {
    const wm = map();
    wm.settings.panel.backgroundColor = backgroundColor;
    wm.settings.link.label.background = label;
    wm.nodes.forEach((n) => {
      n.colors = { ...n.colors, background: fill };
    });
    return wm;
  };

  // Blending over the panel's rgb while ignoring its alpha counted these
  // see-through panels as black: rgba(255, 0, 0, 0.5) was drawn rgb(127.5,0,0).
  test.each(['transparent', 'rgba(0, 0, 0, 0)', '#00000000', 'image|transparent|bg.png'])(
    'over a %s panel, an rgba() node and label pill keep their colour',
    (backgroundColor) => {
      const wm = translucentMap(backgroundColor, 'rgba(255, 0, 0, 0.5)', 'rgba(255, 255, 255, 0.5)');
      renders(wm);
      expect(nodeBox(wm.nodes[0].label!)).toHaveAttribute('fill', 'rgba(255, 0, 0, 0.5)');
      expect(pill()).toHaveAttribute('fill', 'rgba(255, 255, 255, 0.5)');
    }
  );

  // The colour picker saves translucent colours as 8-digit hex. They were
  // always drawn as saved, so a half-black pill over a white panel still lets
  // the link line show through; it must not turn into solid grey.
  test.each(['#ffffff', 'transparent'])(
    'over a %s panel, 8-digit hex colours are drawn as saved',
    (backgroundColor) => {
      const wm = translucentMap(backgroundColor, '#ff000080', '#00000080');
      renders(wm);
      expect(nodeBox(wm.nodes[0].label!)).toHaveAttribute('fill', '#ff000080');
      expect(pill()).toHaveAttribute('fill', '#00000080');
    }
  );

  test('over an opaque panel, an rgba() colour is blended exactly as before', () => {
    const wm = translucentMap('#ffffff', 'rgba(255, 0, 0, 0.5)', 'rgba(0, 0, 0, 0.5)');
    renders(wm);
    expect(nodeBox(wm.nodes[0].label!)).toHaveAttribute('fill', 'rgb(255,127.5,127.5)');
    expect(pill()).toHaveAttribute('fill', 'rgb(127.5,127.5,127.5)');
  });
});
