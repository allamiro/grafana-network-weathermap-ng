// Keeps the overlays along the bottom of a panel off each other (#544).
//
// The color-scale legends, the status legend, the animation legend, the
// corner timestamp, the timeline bar and the data notice are each positioned
// on their own, in
// fixed pixels, so on a small panel (the edit-mode preview, a half-width
// dashboard) the animation legend ran under the timestamp and a legend placed
// low covered it.
//
// The legends sit where the user placed them, the timeline bar is pinned to
// the bottom and the data notice to the top, so those stay put. The two overlays the panel places itself,
// the animation legend (bottom-left) and the timestamp (bottom-right), move
// only when they would cover something, and then by a CSS transform, which
// leaves the layout as it is. A map where nothing collides gets no transform
// at all and renders exactly as before.
import { RefObject, useLayoutEffect, useState } from 'react';

/** A box in panel pixels, from the panel's top-left corner. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How far an overlay is moved from where it is anchored, in px. */
export interface Shift {
  x: number;
  y: number;
}

export interface BottomOverlayShifts {
  animationLegend?: Shift;
  timestamp?: Shift;
}

const right = (b: Box) => b.left + b.width;
const bottom = (b: Box) => b.top + b.height;

export const boxesOverlap = (a: Box, b: Box) =>
  Math.min(right(a), right(b)) > Math.max(a.left, b.left) && Math.min(bottom(a), bottom(b)) > Math.max(a.top, b.top);

const moved = (b: Box, s: Shift): Box => ({ ...b, left: b.left + s.x, top: b.top + s.y });

/**
 * Where an overlay anchored in a bottom corner can go without covering any of
 * `obstacles`, as a shift from where it is: nowhere (undefined) when it
 * covers nothing. Otherwise the free spot nearest its corner: along the
 * bottom edge, away from the corner, past what it covers, if that fits;
 * else just above one of the obstacles, slid along as little as needed.
 * Nowhere (undefined) when no spot inside the panel is free. Shifts are
 * whole pixels, so text stays crisp.
 */
export const clearOf = (
  box: Box,
  corner: 'left' | 'right',
  obstacles: Box[],
  panel: { width: number; height: number },
  gap: number
): Shift | undefined => {
  const covers = (b: Box) => obstacles.some((o) => boxesOverlap(b, o));
  if (!covers(box)) {
    return undefined;
  }
  // Candidate offsets: stay, or clear one obstacle's far side (sideways) or
  // top edge (upwards).
  const xs = [
    0,
    ...obstacles.map((o) =>
      corner === 'left' ? Math.ceil(right(o) + gap - box.left) : Math.floor(o.left - gap - right(box))
    ),
  ].filter((x) => (corner === 'left' ? x >= 0 : x <= 0));
  const ys = [0, ...obstacles.map((o) => Math.floor(o.top - gap - bottom(box)))].filter((y) => y <= 0);
  let best: Shift | undefined;
  for (const y of ys) {
    for (const x of xs) {
      const b = moved(box, { x, y });
      const inside = b.left >= 0 && b.top >= 0 && right(b) <= panel.width && bottom(b) <= panel.height;
      // Lower first, then nearer the corner.
      const nearer = !best || -y < -best.y || (y === best.y && Math.abs(x) < Math.abs(best.x));
      if (inside && nearer && !covers(b)) {
        best = { x, y };
      }
    }
  }
  return best;
};

/**
 * Shifts for the animation legend and the timestamp, given the boxes of what
 * stays put. The animation legend is placed first; the timestamp then keeps
 * clear of it too.
 */
export const placeBottomOverlays = ({
  panel,
  fixed,
  animationLegend,
  timestamp,
  gap,
}: {
  panel: { width: number; height: number };
  fixed: Box[];
  animationLegend?: Box;
  timestamp?: Box;
  gap: number;
}): BottomOverlayShifts => {
  const shifts: BottomOverlayShifts = {};
  const placed = [...fixed];
  if (animationLegend) {
    shifts.animationLegend = clearOf(animationLegend, 'left', fixed, panel, gap);
    placed.push(shifts.animationLegend ? moved(animationLegend, shifts.animationLegend) : animationLegend);
  }
  if (timestamp) {
    shifts.timestamp = clearOf(timestamp, 'right', placed, panel, gap);
  }
  return shifts;
};

/** The CSS transform for a shift, or undefined for none (no style at all). */
export const shiftStyle = (shift?: Shift) =>
  shift ? { transform: `translate(${shift.x}px, ${shift.y}px)` } : undefined;

// An element's box in `root`'s coordinates, from its layout offsets: a CSS
// transform on it does not count, so moving an overlay never changes where it
// is measured from.
const offsetBox = (el: HTMLElement, root: HTMLElement): Box | undefined => {
  let left = 0;
  let top = 0;
  let node: HTMLElement | null = el;
  while (node && node !== root) {
    left += node.offsetLeft;
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  if (node !== root || el.offsetWidth <= 0 || el.offsetHeight <= 0) {
    return undefined;
  }
  return { left, top, width: el.offsetWidth, height: el.offsetHeight };
};

const px = (v: string) => parseFloat(v) || 0;
const transparent = (color: string) => color === '' || color === 'transparent' || /^rgba\(.*,\s*0\)$/.test(color);

// The part of a box that shows. The timestamp and a legend without a
// background have transparent padding, which may cover what is next to them.
const visible = (el: HTMLElement, box: Box): Box | undefined => {
  const cs = getComputedStyle(el);
  if (!transparent(cs.backgroundColor) || px(cs.borderTopWidth) > 0) {
    return box;
  }
  const b = {
    left: box.left + px(cs.paddingLeft),
    top: box.top + px(cs.paddingTop),
    width: box.width - px(cs.paddingLeft) - px(cs.paddingRight),
    height: box.height - px(cs.paddingTop) - px(cs.paddingBottom),
  };
  return b.width > 0 && b.height > 0 ? b : undefined;
};

const clip = (b: Box, to: Box): Box | undefined => {
  const left = Math.max(b.left, to.left);
  const top = Math.max(b.top, to.top);
  const width = Math.min(right(b), right(to)) - left;
  const height = Math.min(bottom(b), bottom(to)) - top;
  return width > 0 && height > 0 ? { left, top, width, height } : undefined;
};

// An element's own CSS translation, for obstacles that position themselves
// with one (the data notice is centered with translateX(-50%)). Only a
// resolved matrix() counts; anything else reads as none.
const ownTranslation = (el: HTMLElement) => {
  const m = /^matrix\(([^)]+)\)$/.exec(getComputedStyle(el).transform);
  const v = m ? m[1].split(',').map(Number) : [];
  return v.length === 6 && Number.isFinite(v[4]) && Number.isFinite(v[5]) ? { x: v[4], y: v[5] } : { x: 0, y: 0 };
};

const legendStackOf = (panelEl: HTMLElement) => {
  const stack = panelEl.querySelector(':scope > [data-testid="color-scale-stack"]');
  return stack instanceof HTMLElement ? stack : null;
};

// The part of an element that shows, where it is laid out in the panel.
const shownBox = (el: Element | null, panelEl: HTMLElement): Box | undefined => {
  const box = el instanceof HTMLElement ? offsetBox(el, panelEl) : undefined;
  return box && visible(el as HTMLElement, box);
};

/** Measures the panel's overlays and works out the shifts. */
export const measureBottomOverlays = (
  panelEl: HTMLElement,
  timestampEl: HTMLElement | null,
  gap: number
): BottomOverlayShifts => {
  const panel = { width: panelEl.offsetWidth, height: panelEl.offsetHeight };
  const boxOf = (el: Element | null) => shownBox(el, panelEl);
  const fixed: Box[] = [];
  const add = (b?: Box) => b && fixed.push(b);
  // Color-scale legends. With scale profiles they share one scrolling stack,
  // which shows only the part of each block inside it, scrolled as the user
  // left it, and which may be shifted into the panel by a transform of its
  // own (fitLegendStack).
  const stack = legendStackOf(panelEl);
  if (stack) {
    const shift = ownTranslation(stack);
    const box = offsetBox(stack, panelEl);
    const stackBox = box && moved(box, shift);
    const scrolled = { x: shift.x - stack.scrollLeft, y: shift.y - stack.scrollTop };
    stack.querySelectorAll('[data-testid="color-scale"]').forEach((el) => {
      const b = boxOf(el);
      add(b && stackBox && clip(moved(b, scrolled), stackBox));
    });
  } else {
    add(boxOf(panelEl.querySelector(':scope > [data-testid="color-scale"]')));
  }
  add(boxOf(panelEl.querySelector(':scope > [data-testid="status-legend"]')));
  add(boxOf(panelEl.querySelector(':scope > [data-testid="weathermap-timeline"]')));
  // A query error or no-data notice, centered at the top.
  const notice = panelEl.querySelector(':scope > [data-testid="weathermap-data-notice"]');
  const noticeBox = boxOf(notice);
  add(noticeBox && moved(noticeBox, ownTranslation(notice as HTMLElement)));
  return placeBottomOverlays({
    panel,
    fixed,
    animationLegend: boxOf(panelEl.querySelector(':scope > [data-testid="animation-legend"]')),
    timestamp: boxOf(timestampEl),
    gap,
  });
};

const sameShift = (a?: Shift, b?: Shift) =>
  a === b || (a !== undefined && b !== undefined && a.x === b.x && a.y === b.y);

/**
 * The shifts for the panel's bottom overlays, measured after every render
 * (before paint, so a moved overlay never flashes where it was). State is set
 * only when a shift changes: a render that moves nothing costs no second
 * render.
 */
export const useBottomOverlayShifts = (
  panelRef: RefObject<HTMLElement | null>,
  timestampRef: RefObject<HTMLElement | null>,
  gap: number
): BottomOverlayShifts => {
  const [shifts, setShifts] = useState<BottomOverlayShifts>({});
  // No dependency list: what the overlays cover follows the panel size, the
  // map, the data and the time range alike. Measuring ignores the shifts, so
  // this settles after at most one more render.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- measures after every render, see above
  useLayoutEffect(() => {
    const panelEl = panelRef.current;
    const measure = () => (panelEl ? measureBottomOverlays(panelEl, timestampRef.current, gap) : {});
    const next = measure();
    if (!sameShift(shifts.animationLegend, next.animationLegend) || !sameShift(shifts.timestamp, next.timestamp)) {
      setShifts(next);
    }
    // Scrolling the scale-profile stack changes which blocks show without a
    // render, so it measures again then.
    const stack = panelEl && legendStackOf(panelEl);
    if (!stack) {
      return undefined;
    }
    const onScroll = () => {
      const after = measure();
      setShifts((prev) =>
        sameShift(prev.animationLegend, after.animationLegend) && sameShift(prev.timestamp, after.timestamp)
          ? prev
          : after
      );
    };
    stack.addEventListener('scroll', onScroll, { passive: true });
    return () => stack.removeEventListener('scroll', onScroll);
  });
  return shifts;
};

/**
 * What the compact legend (#545) docks clear of besides the nodes: the
 * animation legend, the status legend and the corner timestamp, each where it
 * is laid out (a CSS transform does not count, so moving one never moves the
 * legend), the part of it that shows; and the data notice at the top while
 * it shows, with the translation that centers it.
 */
export const measureLegendObstacles = (panelEl: HTMLElement, timestampEl: HTMLElement | null): Box[] => {
  const notice = panelEl.querySelector(':scope > [data-testid="weathermap-data-notice"]');
  const noticeBox = shownBox(notice, panelEl);
  return [
    shownBox(panelEl.querySelector(':scope > [data-testid="animation-legend"]'), panelEl),
    shownBox(panelEl.querySelector(':scope > [data-testid="status-legend"]'), panelEl),
    shownBox(timestampEl, panelEl),
    noticeBox && moved(noticeBox, ownTranslation(notice as HTMLElement)),
  ].filter((b): b is Box => b !== undefined);
};

const sameBoxes = (a: Box[], b: Box[]) =>
  a.length === b.length &&
  a.every((x, i) => x.left === b[i].left && x.top === b[i].top && x.width === b[i].width && x.height === b[i].height);

/**
 * The boxes measureLegendObstacles finds, measured after every render while
 * `enabled` (the compact legend shows), before paint. None otherwise. State
 * is set only when a box changes, as useBottomOverlayShifts does: a panel
 * with the full legend never renders again for this, and one with the
 * compact legend only when an overlay moved.
 */
export const useLegendObstacles = (
  panelRef: RefObject<HTMLElement | null>,
  timestampRef: RefObject<HTMLElement | null>,
  enabled: boolean
): Box[] => {
  const [boxes, setBoxes] = useState<Box[]>([]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- measures after every render, as useBottomOverlayShifts does
  useLayoutEffect(() => {
    const panelEl = panelRef.current;
    const next = enabled && panelEl ? measureLegendObstacles(panelEl, timestampRef.current) : [];
    if (!sameBoxes(boxes, next)) {
      setBoxes(next);
    }
  });
  return boxes;
};
