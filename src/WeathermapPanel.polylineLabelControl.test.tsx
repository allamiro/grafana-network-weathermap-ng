// Render control for #625: a value label on a bent link (#332) is now moved
// off its own node, as a straight link's is (#476). Labels that were already
// clear of their node must stay exactly where they were, so this file pins
// every value label on a bent link in the demo dashboards that have them, as
// main drew them before the fix (none of them was under its node).
//
// Text is measured at real-font widths, so each pill is about as wide as the
// demos draw it. That needs its own file: measureText caches widths by text
// and font size, and the other label tests measure at 1 px per character.
// The datasource copies of the optical levels demo share its layout
// (demoDatasourceCopies.test.ts), so the demo stands for them.
//
// Like the render control (#469), a change here changes an existing map: fix
// the change, don't re-record.
//
// One spot was recorded again on purpose (#722): on wm-polyline-links, CORE-B's
// label of the link to INET was laid out on that link's own arrowhead, and is
// now laid out 11.9 units back along its piece, clear of it
// (WeathermapPanel.ownArrowheads.test.tsx). Every other spot is as it was.
import React from 'react';
import fs from 'fs';
import path from 'path';
import { getDefaultRelativeTimeRange, getTimeZone, LoadingState, PanelProps } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import { WeathermapPanel } from 'WeathermapPanel';
import { SimpleOptions, Weathermap } from 'types';
import { handleVersionedStateUpdates } from 'utils';
import { theme } from 'testData';
import { getLinkPresentation } from 'linkTypes';

// About 0.55 em per character, and "n/a" as wide as "2.4 Gb/s" (as in
// WeathermapPanel.labelPlacement.test.tsx). utils creates its canvas context
// once, on first use, so wrap getContext before any test renders.
const originalGetContext = HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    const ctx = (originalGetContext as (...a: unknown[]) => unknown).apply(
      this,
      args
    ) as CanvasRenderingContext2D | null;
    if (ctx && args[0] === '2d') {
      ctx.measureText = (text: string) => {
        const fontSize = parseFloat(ctx.font);
        return {
          width: text === 'n/a' ? 40 : text.length * 0.55 * fontSize,
          actualBoundingBoxAscent: 0.7 * fontSize,
        } as TextMetrics;
      };
    }
    return ctx;
  } as typeof HTMLCanvasElement.prototype.getContext;
});
afterAll(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

const panelProps = (weathermap: Weathermap) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: [], timeRange: getDefaultRelativeTimeRange() },
    timeRange: getDefaultRelativeTimeRange(),
    timeZone: getTimeZone(),
    options: { weathermap },
    transparent: false,
    width: 800,
    height: 600,
    fieldConfig: {},
    renderCounter: 1,
    title: 'labels',
    eventBus: {},
    onOptionsChange: () => {},
  }) as unknown as PanelProps<SimpleOptions>;

// Drawn with no data, as main drew them: every link down. A map saved
// before Missing Data shows as is drawn Unknown when its queries return
// nothing at all (#722), which moves the labels off the ✕ badges no longer
// drawn; set to Down, it is drawn as it was, and its labels are what this
// file pins.
const demoMap = (file: string): Weathermap => {
  const dash = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'testing', 'grafana', 'dashboards', file), 'utf8')
  );
  const wm = dash.panels.map((p: { options?: { weathermap?: Weathermap } }) => p.options?.weathermap).find(Boolean);
  const migrated = handleVersionedStateUpdates(wm, theme);
  // With the labels at their own sizes: the demos save Minimum Label Size on.
  delete migrated.settings.fontSizing.minOnScreen;
  migrated.settings.missingData ??= 'down';
  return migrated;
};

describe('value labels on bent links in the demo dashboards stay where they were (#625)', () => {
  test.each([
    'wm-global-backbone.json',
    'wm-layer-visibility.json',
    'wm-optical-levels.json',
    'wm-polyline-links.json',
    'wm-polyline-offset.json',
    'wm-rack-cabling.json',
    'wm-rack-interactive.json',
  ])('%s', (file) => {
    const wm = demoMap(file);
    render(<WeathermapPanel {...panelProps(wm)} />);
    // Value labels are drawn A sides first, then Z sides; a link into a VIA
    // and a one-way link have no Z label. One way is the link's own setting,
    // else its type's default (#268: the rack demo's power links).
    const via = new Set(wm.nodes.filter((n) => n.isConnection).map((n) => n.id));
    const drawn = wm.links.filter((l) => l.nodes[0].id !== l.nodes[1].id);
    const sides = [
      ...drawn.map((l) => [l, 'A'] as const),
      ...drawn
        .filter((l) => !via.has(l.nodes[1].id) && !(l.singleDirection ?? getLinkPresentation(l).singleDirection))
        .map((l) => [l, 'Z'] as const),
    ];
    const labels = screen.getAllByTestId('link-value-label');
    expect(labels).toHaveLength(sides.length);
    const spots = Object.fromEntries(
      sides.flatMap(([l, side], k) =>
        l.waypoints?.length ? [[`${l.id} ${side}`, labels[k].getAttribute('transform')]] : []
      )
    );
    expect(Object.keys(spots).length).toBeGreaterThan(0);
    expect(spots).toMatchSnapshot();
  });
});
