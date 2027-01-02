import { RefObject, useLayoutEffect, useRef, useState } from 'react';
import { WeathermapSettings } from 'types';
import { safeCssNumber } from 'utils';
import { clearAlongRow, clearOfContent, coversContent, MapContent, NO_SIDES, Sides } from './legendContent';
import { dockLegend } from './compactLegend';

// The legends a user places (#620): the color scale and the status legend.
// Each is placed at a saved position, a percentage of the panel, at its own
// pixel size, so on a smaller panel one could run off the edge, over the
// timeline bar, or over the other legend. Each is kept where it was put if it
// fits there. If it doesn't, it moves the least distance that puts it inside
// the panel and above the timeline bar, and the status legend then moves
// clear of the color scale.
//
// No legend covers the corner timestamp either (#711), the animation legend
// included: one over its text moves the least distance clear of it. The
// timestamp sits in the panel's bottom-right corner, or just above the
// timeline bar, so a legend saved near that corner, or moved into it to fit
// the panel, or the animation legend on a narrow panel, could cover it.
//
// The animation legend keeps off the other overlays too (#544): a color scale
// or status legend placed low on the left, the stack of scale profile blocks,
// or the query error notice. Over one of them it moves the least distance
// clear of all of them, or, with no room for that, clear of the timestamp
// (never onto the notice).
// The timestamp itself moves only as a last resort: when a legend that had
// no room to move off it still covers its text, or the notice does, it moves
// the least distance clear of all of them, if there is room. And when its
// box, its text and the padding round it, is nearer than the gap to what the
// map draws (#722): its corner is where it is whatever the map, and on a
// small panel a node or a link can run into it. Then it slides along the
// bottom edge to the nearest spot the gap from the map and from the overlays
// that show, the legend button too, as far as the other bottom corner; its
// padding keeps the gap from those overlays as well, so it never reads as one
// line with a legend beside it. With no such spot along the bottom it tries
// the top edge the same way, nearest the top-right corner. With none there
// either, and its text over the map, it goes where its text alone is the gap
// from the map, if there is such a spot; else it stays.
// One clear of the map stays exactly where it was.
//
// A moved legend is given a pixel left/top in place of its percentage, so it
// is laid out where it shows: anything that measures where the legends are
// laid out sees where they are. A legend that fits gets no style at all, so
// it renders exactly as before. The animation legend and the timestamp are
// moved by a translate instead: CSS pins them to the panel's bottom corners.
//
// Each of these legends keeps clear of what the map draws too (#557): its
// nodes, links, value pills and labels. Placed as above, a legend that covers
// none of them stays where it is. One that covers some moves the least
// distance to a spot that is clear of them, still inside the panel and above
// the timeline bar, and never onto an overlay it was clear of: the
// timestamp, another legend or the stack, and for the animation legend the
// notice (legendContent.ts has how). With no such spot it stays where it is.
// A color scale with no background paints nothing in its padding: only
// content under what it paints, or less than the gap from it, moves it, and
// once it moves its whole box keeps clear. (Content in the padding but nearer
// what it paints than the gap left it wedged against a node, #722.) The stack and the compact legend place themselves and aren't
// moved here.
//
// The stack of scale profile blocks (#469) fits itself into the panel and
// ends above the animation legend when it is under it; the other legends
// keep clear of where the stack ends up. So the two depend on each other, and
// the stack is fitted here, while the legends are placed: from where the
// animation legend sits before it is moved, then again from where it was
// placed, until it stays put. Fitted and placed in separate passes after each
// render, each reading where the other last put things, they could chase
// each other without end: the animation legend moved up off the stack, the
// stack moved up off it, the animation legend dropped back, and so on.
//
// On a small panel, where the compact legend shows (#545), the map fills the
// panel and there is seldom a spot clear of all it draws, so a legend stayed
// over its nodes (#722). There, in view mode, a legend with no such spot
// keeps clear of the nodes, their labels and where the links turn, over a
// link's line where it runs straight at most, or else of the nodes and the
// turns alone. Over a turn the line can't be followed: the rack demo's
// status legend covered no node, but hid its cable runs where they turn
// down the rack. One that still covers a node or a turn, wherever it goes,
// is collapsed: hidden behind a small Legend button, docked where it covers
// no node, that shows it. The compact legend's bar, which every link's color
// is read by, docks clear of the turns where it can and is collapsed only
// where it covers a node. A legend that covers neither is never collapsed,
// and on a larger panel, or in edit mode, nothing here applies.
//
// Everything is worked out in the panel's CSS pixels, the pixels a left, top
// or translate is given in. The boxes the browser reports are on screen, and
// under a scaled ancestor (a transform: scale(), or zoom) a CSS pixel isn't a
// screen pixel: each box is divided by the panel's own scale on screen.

/** A box in the panel's CSS pixels, measured from its top-left corner. */
export type Box = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };
/** Where a moved legend goes, in the panel's CSS pixels: only the sides that moved. */
export type Spot = { left?: number; top?: number };
/** How far the animation legend or the timestamp is moved from where its CSS puts it. */
export type Shift = { x: number; y: number };
/** The CSS transform that applies a shift. */
export const shiftTransform = (shift: Shift) => `translate(${shift.x}px, ${shift.y}px)`;
export type LegendSpots = {
  colorScale?: Spot;
  statusLegend?: Spot;
  animationLegend?: Shift;
  timestamp?: Shift;
  /**
   * While the compact legend shows (#545), the overlays it docks among,
   * where they are before anything is moved: see overlaysAround.
   */
  compactAround?: CompactAround;
  /**
   * On a small panel (#722), the legends that cover a node wherever they go:
   * hidden until the legend button is pressed. `colorScale` is the compact
   * legend. None where every legend shows.
   */
  collapsed?: Collapsed;
  /** Where the legend button goes, while a legend is collapsed. */
  legendButton?: { left: number; top: number };
};

/** The legends hidden behind the legend button on a small panel (#722). */
export type Collapsed = { colorScale?: true; statusLegend?: true; animationLegend?: true };

/**
 * The overlays the compact legend docks among (#545), where nothing has
 * moved them: the status legend at its saved spot, the animation legend and
 * the timestamp's text where their CSS puts them, and the notice where it
 * is centered. With the room and gap they are placed in.
 */
export type CompactAround = {
  room: Size;
  gap: number;
  legends: { statusLegend?: Box; animationLegend?: Box; timestamp?: Box; notice?: Box };
};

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

// The spot nearest `box` that is inside the room and clear of every one of
// `others`: moved beside one, above or below one, by `gap`, or both. `box`
// itself if it is clear already; undefined if no such spot exists.
const clearOfAll = (box: Box, others: Box[], room: Size, gap: number): Box | undefined => {
  const clear = (spot: Box) => others.every((other) => !overlaps(spot, other));
  if (clear(box)) {
    return box;
  }
  const lefts = [box.left, ...others.flatMap((o) => [o.left + o.width + gap, o.left - box.width - gap])];
  const tops = [box.top, ...others.flatMap((o) => [o.top + o.height + gap, o.top - box.height - gap])];
  let best: Box | undefined;
  let bestDistance = Infinity;
  lefts.forEach((left) =>
    tops.forEach((top) => {
      const spot = { ...box, left, top };
      const distance = Math.abs(left - box.left) + Math.abs(top - box.top);
      if (distance < bestDistance && inside(spot, room) && clear(spot)) {
        best = spot;
        bestDistance = distance;
      }
    })
  );
  return best;
};

// The same, clear of one other box; `box` itself if no such spot exists.
const clearOf = (box: Box, other: Box, room: Size, gap: number): Box => clearOfAll(box, [other], room, gap) ?? box;

// Less of the map's content, for a legend on a small panel with no spot
// clear of all of it (#722): the nodes, value pills, port labels, ✕ badges
// and where the links turn, without the links' lines, then the nodes and
// the turns alone. The same objects for the same content, so what is worked
// out for each is kept with it.
const fewer = new WeakMap<MapContent, MapContent[]>();
const lessOf = (content: MapContent): MapContent[] => {
  let less = fewer.get(content);
  if (!less) {
    const turns = content.turns ?? [];
    less = [
      { boxes: [...content.boxes, ...turns], lines: [] },
      { boxes: [...(content.nodes ?? []), ...turns], lines: [] },
    ];
    fewer.set(content, less);
  }
  return less;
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
 * The overlays as measured, each in the panel's CSS pixels. `colorScalePadding`
 * is the unpainted padding around a color scale with no background: content
 * under that alone, which the legend hides none of, doesn't move it (#557),
 * unless it is nearer what the legend paints than the gap (#722).
 * `noticeHome` is the notice where it is centered, before it moves beside the
 * color scale's title (#668): a legend moved off the map's content never
 * moves under it. It is that and not `notice`, where the notice shows, for
 * the color scale, because where the notice shows follows the scale. Given
 * as a function, it is asked only when a legend does have content to move
 * off: reading it takes the notice's inline style off for a moment, which is
 * not worth doing on each render of a map whose legends are clear.
 */
export interface Legends {
  colorScale?: Box;
  colorScalePadding?: number;
  statusLegend?: Box;
  animationLegend?: Box;
  timestamp?: Box;
  /** The padding round the timestamp's text: the map's content keeps clear of it too (#722). */
  timestampPadding?: Sides;
  notice?: Box;
  noticeHome?: Box | (() => Box | undefined);
  /**
   * On a small panel in view mode (#722), the size of the legend button:
   * given, a legend that covers a node wherever it goes is collapsed behind
   * it (placeLegends).
   */
  legendButton?: Size;
}

/**
 * Where the legends go. `room` is the panel above the timeline bar (the whole
 * panel without it); each legend is its box at its saved position, the
 * animation legend's where its CSS puts it, and `timestamp` is the box of the
 * corner timestamp's text, if it shows, where its CSS puts it; `notice` is
 * the query error or no data notice, if it shows. The color scale is placed
 * first and keeps clear of the timestamp; the status legend then keeps clear
 * of both, or of the color scale alone if there is no room for both. The
 * animation legend moves only if it covers the timestamp or another overlay,
 * clear of all of them if there is room, else clear of the timestamp (and
 * the notice), else not at all. Last,
 * the timestamp moves only if something still covers its text, clear of all
 * of them if there is room (#544).
 * `scaleStack` is the stack of color scale blocks drawn while scale profiles
 * are in use (#469), where it is laid out: it keeps itself inside the panel
 * and clear of the timestamp and isn't moved here, but the other legends keep
 * clear of it as they do of the color scale.
 * `content` is what the map draws (#557), in the same pixels: given, each
 * legend placed as above that still covers some of it moves the least
 * distance clear of it, and of the overlays it was clear of (clearOfContent).
 * The timestamp, with its box (`legends.timestampPadding` round its text)
 * nearer than `gap` to it, slides along its row to the nearest spot where
 * that box is `gap` from it and from the overlays that show, the legend
 * button included, no further than the other bottom corner (clearAlongRow);
 * with none, to the nearest such spot along the top edge to the top-right
 * corner; or else stays.
 * Without it, or where a legend covers none of it, nothing changes.
 * With `legends.legendButton` given as well (a small panel in view mode,
 * #722), a legend with no spot clear of all the content keeps clear of its
 * nodes, labels and turns, or else of its nodes and turns; one that covers a
 * node or a turn even so is collapsed, and the compact legend (`scaleStack`)
 * too where it covers a node (over a turn it shows),
 * and the legend button is docked where it covers the least of the nodes and
 * of the legends that show, and none of the links and labels where a dock
 * does. The timestamp then keeps clear only of those.
 */
export const placeLegends = (
  room: Size,
  legends: Legends,
  gap: number,
  scaleStack?: Box,
  content?: MapContent
): LegendSpots => {
  const spots: LegendSpots = {};
  const { timestamp, notice } = legends;
  const clearOfTimestamp = (box: Box) => (timestamp ? clearOf(box, timestamp, room, gap) : box);
  // The notice is drawn above the legends: one moved under it would be hidden.
  let home: Box | undefined | null = null;
  const noticeHome = () => {
    if (home === null) {
      home = (typeof legends.noticeHome === 'function' ? legends.noticeHome() : legends.noticeHome) ?? notice;
    }
    return home;
  };
  // On a small panel in view mode (#722): whether a legend covers a node,
  // or a link where it turns.
  const small = content !== undefined && legends.legendButton !== undefined;
  const nodes = content?.nodes?.filter((n) => n.width > 0 && n.height > 0) ?? [];
  const onNode = (box: Box) => nodes.some((n) => overlaps(box, n));
  const hides = (box: Box) => onNode(box) || coversTurn(box, content);
  // Off the map's content, and never onto an overlay it was clear of. The
  // overlays are asked for only when there is content to move off.
  const offContent = (box: Box, overlays: () => Array<Box | undefined>, padding = 0) => {
    if (!content || !inside(box, room)) {
      return box;
    }
    // What it paints and the gap around that, as every legend keeps (#722).
    const inset = padding - gap;
    const ink =
      inset > 0 && box.width > 2 * inset && box.height > 2 * inset
        ? {
            left: box.left + inset,
            top: box.top + inset,
            width: box.width - 2 * inset,
            height: box.height - 2 * inset,
          }
        : box;
    const others = () => overlays().filter((other): other is Box => other !== undefined && !overlaps(box, other));
    const placed = clearOfContent(box, others, room, gap, content, ink);
    if (!small || !hides(placed)) {
      return placed;
    }
    // With no spot clear of everything, one clear of the nodes, their labels
    // and the turns, or else of the nodes and the turns (#722).
    for (const less of lessOf(content)) {
      const spot = clearOfContent(box, others, room, gap, less, ink);
      if (!hides(spot)) {
        return spot;
      }
    }
    return placed;
  };
  const colorScale = legends.colorScale
    ? offContent(
        clearOfTimestamp(clampInto(legends.colorScale, room)),
        () => [timestamp, noticeHome()],
        legends.colorScalePadding
      )
    : scaleStack;
  if (legends.colorScale && colorScale) {
    spots.colorScale = moved(legends.colorScale, colorScale);
  }
  let statusLegend: Box | undefined;
  if (legends.statusLegend) {
    statusLegend = clampInto(legends.statusLegend, room);
    if (colorScale && timestamp) {
      statusLegend =
        clearOfAll(statusLegend, [colorScale, timestamp], room, gap) ?? clearOf(statusLegend, colorScale, room, gap);
    } else if (colorScale) {
      statusLegend = clearOf(statusLegend, colorScale, room, gap);
    } else {
      statusLegend = clearOfTimestamp(statusLegend);
    }
    statusLegend = offContent(statusLegend, () => [colorScale, timestamp, noticeHome(), notice]);
    spots.statusLegend = moved(legends.statusLegend, statusLegend);
  }
  const shiftOf = (from: Box, to: Box): Shift | undefined =>
    moved(from, to) ? { x: to.left - from.left, y: to.top - from.top } : undefined;
  const { animationLegend } = legends;
  let animationPlaced = animationLegend;
  if (animationLegend) {
    const others = [timestamp, colorScale, statusLegend, notice].filter((box): box is Box => box !== undefined);
    const covers = others.some((other) => overlaps(animationLegend, other));
    let placed = animationLegend;
    if (covers) {
      // With no room clear of all of them, clear of the timestamp alone, but
      // never onto the notice.
      const mustClear = [timestamp, notice].filter((box): box is Box => box !== undefined);
      placed =
        clearOfAll(animationLegend, others, room, gap) ??
        clearOfAll(animationLegend, mustClear, room, gap) ??
        animationLegend;
    }
    animationPlaced = offContent(placed, () => others);
    if (covers || animationPlaced !== placed) {
      spots.animationLegend = shiftOf(animationLegend, animationPlaced);
    }
  }
  // On a small panel, the legends that cover a node or a turn wherever they
  // went are collapsed (#722): the status legend and the animation legend.
  // The compact legend (the stack here) only where it covers a node: it is
  // what every link's color is read by, and a thin strip over a bend costs
  // less than a click to see it. It docks clear of the turns where it can.
  const collapsed: Collapsed = {};
  if (small) {
    if (!legends.colorScale && colorScale && onNode(colorScale)) {
      collapsed.colorScale = true;
    }
    if (statusLegend && hides(statusLegend)) {
      collapsed.statusLegend = true;
    }
    if (animationPlaced && hides(animationPlaced)) {
      collapsed.animationLegend = true;
    }
  }
  const shown = [
    collapsed.colorScale ? undefined : colorScale,
    collapsed.statusLegend ? undefined : statusLegend,
    collapsed.animationLegend ? undefined : animationPlaced,
  ];
  let timestampPlaced = timestamp;
  if (timestamp) {
    const others = [...shown, notice].filter((box): box is Box => box !== undefined);
    if (others.some((other) => overlaps(timestamp, other))) {
      const placed = clearOfAll(timestamp, others, room, gap);
      spots.timestamp = placed && shiftOf(timestamp, placed);
      timestampPlaced = placed ?? timestamp;
    }
  }
  const hidden = [
    collapsed.statusLegend && statusLegend,
    collapsed.colorScale && colorScale,
    collapsed.animationLegend && animationPlaced,
  ].find((box): box is Box => box !== undefined);
  let docked: Box | undefined;
  if (hidden && legends.legendButton) {
    // Docked where it covers the least of the nodes, then of what shows,
    // then where it covers none of the links and labels if a spot does,
    // nearest the first legend it shows.
    const button = dockLegend({
      panel: room,
      size: legends.legendButton,
      prefer: { x: hidden.left, y: hidden.top },
      nodes,
      avoid: [...shown, timestampPlaced, notice].filter((box): box is Box => box !== undefined),
      clear: content && ((box) => !coversContent(box, content)),
      margin: gap,
      bottomReserve: 0,
    });
    spots.collapsed = collapsed;
    spots.legendButton = { left: button.left, top: button.top };
    docked = button;
  }
  // And the gap from what the map draws, its padding included (#722):
  // nearer than that, along its row to the nearest spot that is, as far as
  // the other bottom corner, the same distance in from the panel's left
  // edge as its own is from the right; its padding the gap from the overlays
  // too. Never onto the legend button: that docks where it did, on the one
  // spot it may have clear of the map. With no such spot along the bottom,
  // the nearest along the top edge to the top-right corner, as far in from
  // the top as it is from the bottom. With none there either, where its text
  // is over the map, the same again with its text alone the gap from the
  // map: near it, but over none of it (the IX peering demo in a third of the
  // width). Else it stays.
  if (timestamp && content) {
    const others = [...shown, notice, docked].filter((box): box is Box => box !== undefined);
    const pad = legends.timestampPadding;
    const inset = room.width - timestamp.left - timestamp.width;
    const from = Math.max(0, Math.min(inset, timestamp.left));
    const placed = timestampPlaced ?? timestamp;
    const top = room.height - timestamp.top - timestamp.height;
    const clearSpot = (contentPad?: Sides) =>
      clearAlongRow(placed, others, gap, content, from, timestamp.left, pad, true, contentPad) ??
      (top >= 0 && top < timestamp.top
        ? clearAlongRow({ ...timestamp, top }, others, gap, content, from, timestamp.left, pad, false, contentPad)
        : undefined);
    const along = clearSpot() ?? (coversContent(placed, content) ? clearSpot(NO_SIDES) : undefined);
    if (along && along !== placed) {
      spots.timestamp = shiftOf(timestamp, along);
    }
  }
  return spots;
};

/**
 * Whether a legend at `box` covers a link where it turns (#722): more than
 * half a pixel of the box round a turn, as it covers a node.
 */
export const coversTurn = (box: Box, content?: MapContent) =>
  content?.turns?.some((t) => t.width > 0 && t.height > 0 && overlaps(box, t)) ?? false;

const shiftedBy = (home: Box | undefined, shift: Shift | undefined) =>
  home && shift ? { ...home, left: home.left + shift.x, top: home.top + shift.y } : home;

const overlapArea = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

/**
 * Where the other overlays end up with the compact legend at `legend`
 * (#545), as placeLegends puts them round it in the render after it docks:
 * the status legend, the animation legend and the timestamp's text, and the
 * notice. And `clash`, how much of them then lies over each other, in
 * square pixels: an animation legend with no room clear of everything goes
 * off the timestamp, onto whatever else is there. And `homes`, where they
 * were before anything moved them. With no `legend`, where they go with
 * none in the way: what the legend's spots are measured against for the
 * nodes they push the others onto.
 *
 * The legend docks by this, so it docks where it leaves the others room,
 * and is never under where the animation legend goes. All of it is worked
 * out from where the overlays were before anything moved them, so where the
 * legend docks never depends on where they went: the two never chase each
 * other.
 */
export const overlaysAround = (
  { room, gap, legends }: CompactAround,
  legend?: Box
): { boxes: Box[]; clash: number; homes: Box[] } => {
  const spots = placeLegends(room, legends, gap, legend);
  const { statusLegend, animationLegend, timestamp, notice } = legends;
  const shows = (box: Box | undefined): box is Box => box !== undefined && box.width > 0 && box.height > 0;
  const boxes = [
    statusLegend && { ...statusLegend, ...spots.statusLegend },
    shiftedBy(animationLegend, spots.animationLegend),
    shiftedBy(timestamp, spots.timestamp),
    notice,
  ].filter(shows);
  const clash = boxes.reduce((sum, a, i) => boxes.slice(i + 1).reduce((s2, b) => s2 + overlapArea(a, b), sum), 0);
  return { boxes, clash, homes: [statusLegend, animationLegend, timestamp, notice].filter(shows) };
};

// How many screen pixels a CSS pixel of the panel takes, across and down:
// the size of its box on screen over its layout size. 1 when the two match
// within the rounding of the layout size, which is in whole pixels, or when
// either is missing (no layout yet).
type Scale = { x: number; y: number };
const ratio = (onScreen: number, laidOut: number) => {
  const r = onScreen / laidOut;
  return Number.isFinite(r) && r > 0 && Math.abs(onScreen - laidOut) > 1 ? r : 1;
};
const scaleOf = (panelEl: HTMLElement, panelBox: DOMRect): Scale => ({
  x: ratio(panelBox.width, panelEl.offsetWidth),
  y: ratio(panelBox.height, panelEl.offsetHeight),
});
/** The panel's scale on screen: screen pixels per CSS pixel, across and down. */
export const screenScaleOf = (panelEl: HTMLElement): Scale => scaleOf(panelEl, panelEl.getBoundingClientRect());

// A box on screen in panel CSS pixels, from the panel's top-left corner.
const inPanel = (box: DOMRect, panelBox: DOMRect, scale: Scale): Box => ({
  left: (box.left - panelBox.left) / scale.x,
  top: (box.top - panelBox.top) / scale.y,
  width: box.width / scale.x,
  height: box.height / scale.y,
});

// Sizes are read from the boxes the browser lays out, which keep their
// fractions of a pixel, not from offsetWidth and the like, which round them:
// a legend moved to an edge by rounded sizes could still cross it by a pixel.
const sizeOf = (el: Element, scale: Scale): Size => {
  const { width, height } = el.getBoundingClientRect();
  return { width: width / scale.x, height: height / scale.y };
};

// The animation legend's box where its CSS puts it: read with the shift last
// applied to it taken off for a moment, then put back, before the browser
// paints. Not worked out by taking the shift off the box it moved to: under a
// scaled ancestor (transform: scale(), zoom) a translate of N px doesn't move
// it N px, so that never settles (#711).
const homeBoxOf = (el: HTMLElement): DOMRect => {
  const shift = el.style.transform;
  if (!shift) {
    return el.getBoundingClientRect();
  }
  el.style.transform = '';
  const box = el.getBoundingClientRect();
  el.style.transform = shift;
  return box;
};

// The notice where its class centers it: read with the inline style that
// moves it beside the color scale's title (#668) taken off for a moment, then
// put back exactly as it was, before the browser paints.
const NOTICE_PLACED = ['left', 'right', 'transform', 'maxWidth', 'overflowWrap'] as const;
const noticeHomeOf = (el: HTMLElement): DOMRect => {
  if (NOTICE_PLACED.every((name) => !el.style[name])) {
    return el.getBoundingClientRect();
  }
  const style = el.getAttribute('style');
  NOTICE_PLACED.forEach((name) => (el.style[name] = ''));
  const box = el.getBoundingClientRect();
  if (style === null) {
    el.removeAttribute('style');
  } else {
    el.setAttribute('style', style);
  }
  return box;
};

// The status legend is absolutely positioned with no width of its own, so
// near the panel's right edge the browser narrows it to the room left there
// and wraps its rows. Its own size is what it takes with the whole panel
// width: measured with its left side at 0 for a moment, then put back, all
// before the browser paints. Only done when it reaches the right edge, the
// one place it can have been narrowed.
const ownSize = (el: HTMLElement, laidOutLeft: number, panelWidth: number, scale: Scale): Size => {
  const laidOut = sizeOf(el, scale);
  if (laidOutLeft + laidOut.width < panelWidth - SLACK) {
    return laidOut;
  }
  // Put back exactly as it was: a legend that fits has no style attribute.
  const hadStyle = el.hasAttribute('style');
  const left = el.style.left;
  el.style.left = '0px';
  const size = sizeOf(el, scale);
  el.style.left = left;
  if (!hadStyle) {
    el.removeAttribute('style');
  }
  return size;
};

// The box of the corner timestamp's text, in panel pixels: its laid-out box
// less its padding, the space round the text. The legends keep clear of the
// text; the map's content of the padding too (#722). None when it shows no
// text: turned off, the timestamp leaves only its padding.
const textBoxOf = (el: HTMLElement, panelBox: DOMRect, scale: Scale): { box: Box; pad: Sides } | undefined => {
  const laidOut = inPanel(homeBoxOf(el), panelBox, scale);
  const style = getComputedStyle(el);
  const px = (value: string) => parseFloat(value) || 0;
  const pad = {
    left: px(style.paddingLeft),
    top: px(style.paddingTop),
    right: px(style.paddingRight),
    bottom: px(style.paddingBottom),
  };
  const box = {
    left: laidOut.left + pad.left,
    top: laidOut.top + pad.top,
    width: laidOut.width - pad.left - pad.right,
    height: laidOut.height - pad.top - pad.bottom,
  };
  return box.width > 0 && box.height > 0 ? { box, pad } : undefined;
};

/**
 * Fits the stack of scale profile blocks into the panel (fitLegendStack),
 * given where the animation legend and the corner timestamp show, in the
 * panel's CSS pixels: none for one that isn't there.
 */
export type FitStack = (animationLegend: Box | undefined, timestamp: Box | undefined) => void;

// At most this many times the stack is fitted and the legends placed in one
// measurement. Most layouts settle in one or two.
const MAX_PASSES = 6;

/**
 * Measures the legends and works out where they go. A legend's saved
 * position is a percentage of the panel, from the panel's top-left corner:
 * the status legend is absolutely positioned in the panel, and the color
 * scale is relatively positioned from the panel's first line, where it is the
 * first child that takes space. The animation legend and the timestamp are
 * where their CSS puts them, read with their shifts taken off. `applied` is
 * where they were last put; `timestampEl` is the corner timestamp, wherever
 * it is drawn. Boxes are read on screen and worked in the panel's CSS
 * pixels, as the spots are applied.
 *
 * With scale profiles in use, `fitStack` fits their stack: first with the
 * animation legend and the timestamp where their CSS puts them, then where
 * they were placed, until they are placed where they were the pass before.
 * Nothing that is read here depends on where the last measurement put things
 * (bar the status legend's width, #620), so every render works out the same
 * spots. If the passes never settle, the spots are those of the pass that
 * moved the stack least: each pass's legends keep clear of the stack as that
 * pass fitted it.
 *
 * While the compact legend shows (`compact`, #545), it docks itself: the
 * other legends keep clear of where it is, as of the stack, and it is given
 * the overlays it docks among (compactAround), measured where nothing placed
 * here has moved them, so where it docks never depends on where they go.
 *
 * `content` gives what the map draws (#557), in the panel's CSS pixels: the
 * legends placed here and the timestamp keep clear of it (placeLegends). It
 * is asked for only when there is such a legend, or the timestamp shows
 * (#722), and is expected to hand back the same content
 * until the map changes, so nothing is worked out again for a render that
 * changes nothing.
 *
 * `legendButton`, given on a small panel in view mode (#722), is the size the
 * legend button is drawn at: a legend that covers a node wherever it goes is
 * collapsed behind it (placeLegends). Once drawn, its own size is read.
 */
export const measureLegends = (
  panelEl: HTMLElement,
  settings: WeathermapSettings,
  applied: LegendSpots,
  gap: number,
  timestampEl?: HTMLElement | null,
  fitStack?: FitStack,
  compact = false,
  content?: () => MapContent | undefined,
  legendButton?: Size
): LegendSpots => {
  const panelBox = panelEl.getBoundingClientRect();
  if (!panelBox.width || !panelBox.height) {
    return {};
  }
  const scale = scaleOf(panelEl, panelBox);
  const panel = { width: panelBox.width / scale.x, height: panelBox.height / scale.y };
  const bar = panelEl.querySelector(':scope > [data-testid="weathermap-timeline"]');
  const room = {
    width: panel.width,
    height: bar ? Math.min(panel.height, inPanel(bar.getBoundingClientRect(), panelBox, scale).top) : panel.height,
  };
  const savedAt = (x: number, y: number) => ({ left: (x / 100) * panel.width, top: (y / 100) * panel.height });

  const legends: Legends = {};
  const colorScaleEl = panelEl.querySelector(':scope > [data-testid="color-scale"]');
  if (colorScaleEl instanceof HTMLElement && settings.scale?.position && !compact) {
    const at = savedAt(safeCssNumber(settings.scale.position.x, 0), safeCssNumber(settings.scale.position.y, 0));
    // Its width is its content's, wherever it is placed.
    legends.colorScale = { ...at, ...sizeOf(colorScaleEl, scale) };
    // With no background its padding is not painted, and hides nothing.
    const padding = settings.scale.backgroundColor ? 0 : parseFloat(getComputedStyle(colorScaleEl).paddingTop);
    legends.colorScalePadding = Number.isFinite(padding) && padding > 0 ? padding : 0;
  }
  const statusEl = panelEl.querySelector(':scope > [data-testid="status-legend"]');
  // Scale profiles in use (#469): the blocks are in a stack that fits itself
  // into the panel. The other legends keep clear of where it is laid out.
  // The compact legend (#545), one block or a stack of them, docks itself:
  // with no fitStack, it is kept clear of where it is, as a stack is.
  const stackEl = compact
    ? (panelEl.querySelector(':scope > [data-testid="color-scale-stack"]') ?? colorScaleEl)
    : panelEl.querySelector(':scope > [data-testid="color-scale-stack"]');
  const stack = stackEl instanceof HTMLElement && fitStack ? stackEl : undefined;
  // Where the stack is scrolled to. Each pass reads its box after fitting
  // it, so the browser lays it out at that pass's size, and one that let it
  // be taller scrolls it back as far as it could scroll then: it is scrolled
  // back to here once the passes are done.
  const stackScroll = stack?.scrollTop ?? 0;
  if (statusEl instanceof HTMLElement && settings.statusLegend?.position) {
    const at = savedAt(
      safeCssNumber(settings.statusLegend.position.x, 1),
      safeCssNumber(settings.statusLegend.position.y, 1)
    );
    legends.statusLegend = {
      ...at,
      ...ownSize(statusEl, applied.statusLegend?.left ?? at.left, panel.width, scale),
    };
  }
  const timestampText = timestampEl ? textBoxOf(timestampEl, panelBox, scale) : undefined;
  legends.timestamp = timestampText?.box;
  legends.timestampPadding = timestampText?.pad;
  const shows = (box?: Box) => box !== undefined && box.width > 0 && box.height > 0;
  const animationEl = panelEl.querySelector(':scope > [data-testid="animation-legend"]');
  // The query error or no data notice, where it shows (it centers itself
  // with a translate, and keeps clear of the color scale's title, #668).
  // Only the two overlays placed here keep off it, so it is read only when
  // one of them is there.
  const noticeEl = panelEl.querySelector(':scope > [data-testid="weathermap-data-notice"]');
  if (noticeEl && (shows(legends.timestamp) || animationEl instanceof HTMLElement)) {
    const notice = inPanel(noticeEl.getBoundingClientRect(), panelBox, scale);
    legends.notice = shows(notice) ? notice : undefined;
  }
  // The animation legend where its CSS puts it: moved off any other overlay
  // it covers (#711, #544), and kept clear of by the stack. Read only when
  // there is one: with nothing to cover it stays where it is, unread. And
  // off the map's content (#557), when that is given.
  const covers =
    content !== undefined ||
    stackEl instanceof HTMLElement ||
    [legends.timestamp, legends.colorScale, legends.statusLegend, legends.notice].some(shows);
  if (animationEl instanceof HTMLElement && covers) {
    legends.animationLegend = inPanel(homeBoxOf(animationEl), panelBox, scale);
  }
  // On a small panel in view mode, the legend button's size (#722): as it
  // is drawn, once it is.
  if (legendButton) {
    const buttonEl = panelEl.querySelector(':scope > [data-testid="legend-button-spot"]');
    const drawn = buttonEl ? sizeOf(buttonEl, scale) : undefined;
    legends.legendButton = drawn && shows({ left: 0, top: 0, ...drawn }) ? drawn : legendButton;
  }
  // What the map draws: asked for only with a legend or the timestamp to
  // keep clear of it (#722), or, on a small panel, a compact legend that may
  // cover its nodes.
  const mapContent =
    legends.colorScale ||
    legends.statusLegend ||
    legends.animationLegend ||
    shows(legends.timestamp) ||
    (legends.legendButton && stackEl instanceof HTMLElement)
      ? content?.()
      : undefined;
  // And the notice where it is centered, which a legend moved off that
  // content must not move under: read only when one has content to move
  // off, not on each render (each hover renders the panel).
  if (mapContent && noticeEl instanceof HTMLElement && (legends.colorScale || legends.statusLegend)) {
    legends.noticeHome = () => {
      const home = inPanel(noticeHomeOf(noticeEl), panelBox, scale);
      return shows(home) ? home : undefined;
    };
  }
  // The timestamp's whole box where its CSS puts it: the stack ends above it.
  const timestampHome = stack && timestampEl ? inPanel(homeBoxOf(timestampEl), panelBox, scale) : undefined;
  // What the compact legend docks among, where nothing placed here moved
  // it: the notice where it is centered, before it moves beside the
  // legend's title (#668).
  let compactAround: CompactAround | undefined;
  if (compact) {
    const notice = noticeEl instanceof HTMLElement ? inPanel(noticeHomeOf(noticeEl), panelBox, scale) : undefined;
    const { statusLegend, animationLegend, timestamp } = legends;
    compactAround = {
      room,
      gap,
      legends: { statusLegend, animationLegend, timestamp, notice: shows(notice) ? notice : undefined },
    };
  }

  // One pass: the stack fitted with the animation legend and the timestamp
  // shifted as `shifts` says, then the legends placed around the stack where
  // that put it.
  type Shifts = Pick<LegendSpots, 'animationLegend' | 'timestamp'>;
  const placeWith = (shifts: Shifts) => {
    let scaleStack: Box | undefined;
    if (stack) {
      fitStack?.(
        shiftedBy(legends.animationLegend, shifts.animationLegend),
        shiftedBy(timestampHome, shifts.timestamp)
      );
      scaleStack = inPanel(stack.getBoundingClientRect(), panelBox, scale);
    } else if (stackEl instanceof HTMLElement) {
      scaleStack = inPanel(stackEl.getBoundingClientRect(), panelBox, scale);
    }
    return { shifts, scaleStack, spots: placeLegends(room, legends, gap, scaleStack, mapContent) };
  };
  const settled = ({ shifts, spots }: ReturnType<typeof placeWith>) =>
    sameShift(spots.animationLegend, shifts.animationLegend) && sameShift(spots.timestamp, shifts.timestamp);
  let pass = placeWith({});
  const passes = [pass];
  while (stack && !settled(pass) && passes.length < MAX_PASSES) {
    pass = placeWith({ animationLegend: pass.spots.animationLegend, timestamp: pass.spots.timestamp });
    passes.push(pass);
  }
  if (stack && !settled(pass)) {
    // The stack moves only up, off what is under it: the pass that left it
    // lowest moved it least. Fitted again as that pass fitted it.
    const least = passes.reduce((a, b) => ((b.scaleStack?.top ?? 0) > (a.scaleStack?.top ?? 0) + SLACK ? b : a));
    if (least !== pass) {
      pass = placeWith(least.shifts);
    }
  }
  if (stack && stack.scrollTop !== stackScroll) {
    stack.scrollTop = stackScroll;
  }
  return compactAround ? { ...pass.spots, compactAround } : pass.spots;
};

// Spots and shifts within half a pixel of each other are the same: a box
// laid out at fractions of a pixel can read a little differently from one
// render to the next (under a scaled ancestor, a hair either side of a
// 1/64 px step), and the panel mustn't render again for that.
const near = (a?: number, b?: number) => (a === undefined || b === undefined ? a === b : Math.abs(a - b) <= SLACK);
const sameSpot = (a?: Spot, b?: Spot) => near(a?.left, b?.left) && near(a?.top, b?.top);
const sameShift = (a?: Shift, b?: Shift) =>
  a === undefined || b === undefined ? a === b : near(a.x, b.x) && near(a.y, b.y);
const sameBoxes = (a?: Box[], b?: Box[]) =>
  a === undefined || b === undefined
    ? a === b
    : a.length === b.length &&
      a.every(
        (box, i) =>
          near(box.left, b[i].left) &&
          near(box.top, b[i].top) &&
          near(box.width, b[i].width) &&
          near(box.height, b[i].height)
      );
const sameAround = (a?: CompactAround, b?: CompactAround) =>
  a === undefined || b === undefined
    ? a === b
    : a.gap === b.gap &&
      near(a.room.width, b.room.width) &&
      near(a.room.height, b.room.height) &&
      (['statusLegend', 'animationLegend', 'timestamp', 'notice'] as const).every((key) =>
        sameBoxes(
          [a.legends[key]].filter((box): box is Box => box !== undefined),
          [b.legends[key]].filter((box): box is Box => box !== undefined)
        )
      );

const sameCollapsed = (a?: Collapsed, b?: Collapsed) =>
  (['colorScale', 'statusLegend', 'animationLegend'] as const).every((key) => a?.[key] === b?.[key]);

// A safety net: at most this many renders in a row set new spots. Past it
// the spots are held until the next turn of the event loop, so a layout that
// still doesn't settle can't render the panel without end.
const MAX_RENDERS_SETTING = 10;

/**
 * Where the legends go, measured after every render, before paint. State is
 * set only when a spot changes, so a panel whose legends fit never renders
 * again for this, and one with a moved legend renders once more. With scale
 * profiles in use, `fitStack` fits their stack as the legends are placed.
 * While the compact legend shows (`compact`, #545), the spots carry what it
 * docks clear of. `content` gives what the map draws, for the legends to keep
 * clear of (#557): see measureLegends. `legendButton`, on a small panel in
 * view mode, collapses a legend that covers a node wherever it goes (#722).
 */
export const useLegendSpots = (
  panelRef: RefObject<HTMLElement | null>,
  settings: WeathermapSettings | undefined,
  gap: number,
  timestampRef?: RefObject<HTMLElement | null>,
  fitStack?: FitStack,
  compact = false,
  content?: () => MapContent | undefined,
  legendButton?: Size
): LegendSpots => {
  const [spots, setSpots] = useState<LegendSpots>({});
  const renders = useRef(0);
  // Measures after every render: the legends' sizes depend on their content,
  // fonts and the theme, not only on props. eslint-disable: no dependency list
  // on purpose, state is set only when a spot changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const panelEl = panelRef.current;
    const next =
      panelEl && settings
        ? measureLegends(panelEl, settings, spots, gap, timestampRef?.current, fitStack, compact, content, legendButton)
        : {};
    if (
      sameSpot(spots.colorScale, next.colorScale) &&
      sameSpot(spots.statusLegend, next.statusLegend) &&
      sameShift(spots.animationLegend, next.animationLegend) &&
      sameShift(spots.timestamp, next.timestamp) &&
      sameAround(spots.compactAround, next.compactAround) &&
      sameCollapsed(spots.collapsed, next.collapsed) &&
      sameSpot(spots.legendButton, next.legendButton)
    ) {
      renders.current = 0;
      return;
    }
    if (renders.current >= MAX_RENDERS_SETTING) {
      return;
    }
    renders.current++;
    if (renders.current === MAX_RENDERS_SETTING) {
      setTimeout(() => (renders.current = 0));
    }
    setSpots(next);
  });
  return spots;
};
