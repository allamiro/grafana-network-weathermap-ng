import { RefObject, useLayoutEffect, useState } from 'react';
import { WeathermapSettings } from 'types';
import { safeCssNumber } from 'utils';

// The legends a user places (#620): the color scale and the status legend.
// Each is placed at a saved position, a percentage of the panel, at its own
// pixel size, so on a smaller panel one could run off the edge, over the
// timeline bar, or over the other legend. Each is kept where it was put if it
// fits there. If it doesn't, it moves the least distance that puts it inside
// the panel and above the timeline bar, and the status legend then moves
// clear of the color scale.
//
// A moved legend is given a pixel left/top in place of its percentage, so it
// is laid out where it shows: anything that measures where the legends are
// laid out sees where they are. A legend that fits gets no style at all, so
// it renders exactly as before.

/** A box in panel pixels, measured from the panel's top-left corner. */
export type Box = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };
/** Where a moved legend goes, in panel pixels: only the sides that moved. */
export type Spot = { left?: number; top?: number };
export type LegendSpots = { colorScale?: Spot; statusLegend?: Spot };

// A legend within half a pixel of an edge fits.
const SLACK = 0.5;

const overlaps = (a: Box, b: Box) =>
  a.left < b.left + b.width - SLACK &&
  b.left < a.left + a.width - SLACK &&
  a.top < b.top + b.height - SLACK &&
  b.top < a.top + a.height - SLACK;

const inside = (box: Box, room: Size) =>
  box.left >= -SLACK &&
  box.top >= -SLACK &&
  box.left + box.width <= room.width + SLACK &&
  box.top + box.height <= room.height + SLACK;

// Moved the least distance that puts it inside the room. A box bigger than
// the room keeps its top-left corner in it.
const clampInto = (box: Box, room: Size): Box =>
  inside(box, room)
    ? box
    : {
        ...box,
        left: Math.max(0, Math.min(box.left, room.width - box.width)),
        top: Math.max(0, Math.min(box.top, room.height - box.height)),
      };

// The spot nearest `box` that is inside the room and clear of `other` by
// `gap`: beside it, above or below it, or both. `box` itself if it is clear
// already, or if no such spot exists.
const clearOf = (box: Box, other: Box, room: Size, gap: number): Box => {
  if (!overlaps(box, other)) {
    return box;
  }
  const lefts = [box.left, other.left + other.width + gap, other.left - box.width - gap];
  const tops = [box.top, other.top + other.height + gap, other.top - box.height - gap];
  let best = box;
  let bestDistance = Infinity;
  lefts.forEach((left) =>
    tops.forEach((top) => {
      const spot = { ...box, left, top };
      const distance = Math.abs(left - box.left) + Math.abs(top - box.top);
      if (distance < bestDistance && inside(spot, room) && !overlaps(spot, other)) {
        best = spot;
        bestDistance = distance;
      }
    })
  );
  return best;
};

// The sides of `placed` that differ from `saved`, or undefined if neither does.
const moved = (saved: Box, placed: Box): Spot | undefined => {
  const spot: Spot = {};
  if (Math.abs(placed.left - saved.left) > SLACK) {
    spot.left = placed.left;
  }
  if (Math.abs(placed.top - saved.top) > SLACK) {
    spot.top = placed.top;
  }
  return spot.left === undefined && spot.top === undefined ? undefined : spot;
};

/**
 * Where the legends go. `room` is the panel above the timeline bar (the whole
 * panel without it); each legend is its box at its saved position. The color
 * scale is placed first; the status legend then keeps clear of it.
 */
export const placeLegends = (
  room: Size,
  legends: { colorScale?: Box; statusLegend?: Box },
  gap: number
): LegendSpots => {
  const spots: LegendSpots = {};
  const colorScale = legends.colorScale && clampInto(legends.colorScale, room);
  if (legends.colorScale && colorScale) {
    spots.colorScale = moved(legends.colorScale, colorScale);
  }
  if (legends.statusLegend) {
    let statusLegend = clampInto(legends.statusLegend, room);
    if (colorScale) {
      statusLegend = clearOf(statusLegend, colorScale, room, gap);
    }
    spots.statusLegend = moved(legends.statusLegend, statusLegend);
  }
  return spots;
};

// Sizes are read from the boxes the browser lays out, which keep their
// fractions of a pixel, not from offsetWidth and the like, which round them:
// a legend moved to an edge by rounded sizes could still cross it by a pixel.
const sizeOf = (el: Element): Size => {
  const { width, height } = el.getBoundingClientRect();
  return { width, height };
};

// The status legend is absolutely positioned with no width of its own, so
// near the panel's right edge the browser narrows it to the room left there
// and wraps its rows. Its own size is what it takes with the whole panel
// width: measured with its left side at 0 for a moment, then put back, all
// before the browser paints. Only done when it reaches the right edge, the
// one place it can have been narrowed.
const ownSize = (el: HTMLElement, laidOutLeft: number, panelWidth: number): Size => {
  const laidOut = sizeOf(el);
  if (laidOutLeft + laidOut.width < panelWidth - SLACK) {
    return laidOut;
  }
  // Put back exactly as it was: a legend that fits has no style attribute.
  const hadStyle = el.hasAttribute('style');
  const left = el.style.left;
  el.style.left = '0px';
  const size = sizeOf(el);
  el.style.left = left;
  if (!hadStyle) {
    el.removeAttribute('style');
  }
  return size;
};

/**
 * Measures the legends and works out where they go. A legend's saved
 * position is a percentage of the panel, from the panel's top-left corner:
 * the status legend is absolutely positioned in the panel, and the color
 * scale is relatively positioned from the panel's first line, where it is the
 * first child that takes space. `applied` is where they were last put.
 */
export const measureLegends = (
  panelEl: HTMLElement,
  settings: WeathermapSettings,
  applied: LegendSpots,
  gap: number
): LegendSpots => {
  const panelBox = panelEl.getBoundingClientRect();
  const panel = { width: panelBox.width, height: panelBox.height };
  if (!panel.width || !panel.height) {
    return {};
  }
  const bar = panelEl.querySelector(':scope > [data-testid="weathermap-timeline"]');
  const room = {
    width: panel.width,
    height: bar ? Math.min(panel.height, bar.getBoundingClientRect().top - panelBox.top) : panel.height,
  };
  const savedAt = (x: number, y: number) => ({ left: (x / 100) * panel.width, top: (y / 100) * panel.height });

  const legends: { colorScale?: Box; statusLegend?: Box } = {};
  const colorScaleEl = panelEl.querySelector(':scope > [data-testid="color-scale"]');
  if (colorScaleEl instanceof HTMLElement && settings.scale?.position) {
    const at = savedAt(safeCssNumber(settings.scale.position.x, 0), safeCssNumber(settings.scale.position.y, 0));
    // Its width is its content's, wherever it is placed.
    legends.colorScale = { ...at, ...sizeOf(colorScaleEl) };
  }
  const statusEl = panelEl.querySelector(':scope > [data-testid="status-legend"]');
  if (statusEl instanceof HTMLElement && settings.statusLegend?.position) {
    const at = savedAt(
      safeCssNumber(settings.statusLegend.position.x, 1),
      safeCssNumber(settings.statusLegend.position.y, 1)
    );
    legends.statusLegend = { ...at, ...ownSize(statusEl, applied.statusLegend?.left ?? at.left, panel.width) };
  }
  return placeLegends(room, legends, gap);
};

const sameSpot = (a?: Spot, b?: Spot) => a?.left === b?.left && a?.top === b?.top;

/**
 * Where the legends go, measured after every render, before paint. State is
 * set only when a spot changes, so a panel whose legends fit never renders
 * again for this, and one with a moved legend renders once more.
 */
export const useLegendSpots = (
  panelRef: RefObject<HTMLElement | null>,
  settings: WeathermapSettings | undefined,
  gap: number
): LegendSpots => {
  const [spots, setSpots] = useState<LegendSpots>({});
  // Measures after every render: the legends' sizes depend on their content,
  // fonts and the theme, not only on props. eslint-disable: no dependency list
  // on purpose, state is set only when a spot changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const panelEl = panelRef.current;
    const next = panelEl && settings ? measureLegends(panelEl, settings, spots, gap) : {};
    if (!sameSpot(spots.colorScale, next.colorScale) || !sameSpot(spots.statusLegend, next.statusLegend)) {
      setSpots(next);
    }
  });
  return spots;
};
