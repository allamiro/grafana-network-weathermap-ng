// Where a hover tooltip opens (#572). It is drawn next to the cursor: to the
// right and just below it, flipped to the cursor's left in the right third of
// the panel and above the cursor below its first 120 px. Those rules guess
// without knowing the tooltip's size, so a tall tooltip opened upwards could
// run off the top of the panel and lose its header. Once the tooltip is
// measured, tooltipNudge moves it only as far as it takes to stay inside the
// panel: first by opening on the other side of the cursor, if it fits there,
// else by clamping it to the panel's edge (its top-left corner first, so the
// header stays visible). A tooltip that already fits is not moved.
//
// It never opens under the pointer (#722): flipped to the cursor's left, its
// right edge is 14 px left of the cursor, as its left edge is 14 px right of
// it when it opens to the right. Before, the flip put its right edge 14 px
// past the cursor, so near the top-right of the map, where it also opens
// downwards, the pointer was inside it, and a link tooltip (which takes the
// pointer, for its graph) then kept the next link from being hovered. A
// tooltip with no room on either side of the cursor goes above or below it
// instead, and one with no room anywhere goes where most of it shows, still
// off the pointer.

// The cursor offset the tooltip opens at, in px.
export const TOOLTIP_OFFSET_X = 14;
export const TOOLTIP_OFFSET_Y = -10;
// How far below the cursor a tooltip over its column opens: clear of the
// arrow, which hangs about 20 px below its tip.
export const TOOLTIP_BELOW = 20;

export const tooltipFlips = (x: number, y: number, boundsWidth: number) => ({
  left: x > boundsWidth * 0.65,
  up: y >= 120,
});

/** The CSS left the tooltip is drawn at: right of the cursor, or left of it when it flips (#722). */
export const tooltipLeft = (x: number, boundsWidth: number) =>
  tooltipFlips(x, 0, boundsWidth).left ? x - TOOLTIP_OFFSET_X : x + TOOLTIP_OFFSET_X;

export interface TooltipBox {
  // The cursor, relative to the panel.
  x: number;
  y: number;
  // The tooltip's rendered size.
  width: number;
  height: number;
  // The panel's size.
  boundsWidth: number;
  boundsHeight: number;
}

// One axis: `start` is where the tooltip opens, `alternative` where it would
// open on the other side of the cursor. Returns the start that keeps it inside
// [0, bounds].
const placeAxis = (start: number, alternative: number, size: number, bounds: number): number => {
  const fits = (s: number) => s >= 0 && s + size <= bounds;
  if (fits(start)) {
    return start;
  }
  if (fits(alternative)) {
    return alternative;
  }
  return Math.max(0, Math.min(start, bounds - size));
};

// How far to move the tooltip from where it opens, in px. It is tried
// beside the cursor, on the side it opens on and then the other, at any
// height; then over the cursor's column, above or below it. The first place
// that is inside the panel wins; with none, the one that shows the most of
// it. None of them is under the pointer.
export function tooltipNudge({ x, y, width, height, boundsWidth, boundsHeight }: TooltipBox): {
  dx: number;
  dy: number;
} {
  if (!(width > 0 && height > 0 && boundsWidth > 0 && boundsHeight > 0)) {
    // Not measured (yet): leave the placement alone.
    return { dx: 0, dy: 0 };
  }
  const flips = tooltipFlips(x, y, boundsWidth);
  const right = x + TOOLTIP_OFFSET_X;
  const left = x - TOOLTIP_OFFSET_X - width;
  const top = y + TOOLTIP_OFFSET_Y;
  const leftStart = flips.left ? left : right;
  const leftOther = flips.left ? right : left;
  const topStart = flips.up ? top - height : top;
  const topOther = flips.up ? top : top - height;
  // Over the cursor's column: wholly above it, or wholly below it.
  const above = top - height;
  const below = y + TOOLTIP_BELOW;
  const column = Math.max(0, Math.min(leftStart, boundsWidth - width));
  const besideTop = placeAxis(topStart, topOther, height, boundsHeight);
  const places = [
    { left: leftStart, top: besideTop },
    { left: leftOther, top: besideTop },
    { left: column, top: flips.up ? above : below },
    { left: column, top: flips.up ? below : above },
  ];
  const shown = (p: { left: number; top: number }) =>
    Math.max(0, Math.min(p.left + width, boundsWidth) - Math.max(p.left, 0)) *
    Math.max(0, Math.min(p.top + height, boundsHeight) - Math.max(p.top, 0));
  const whole = width * height;
  const place =
    places.find((p) => shown(p) >= whole) ?? places.reduce((best, p) => (shown(p) > shown(best) ? p : best));
  return { dx: place.left - leftStart, dy: place.top - topStart };
}

// The tooltip's CSS transform: the flip, then the nudge (only when there is one,
// so a tooltip that fits keeps exactly the transform it always had).
export const tooltipTransform = (x: number, y: number, boundsWidth: number, nudge: { dx: number; dy: number }) => {
  const flips = tooltipFlips(x, y, boundsWidth);
  const flip = `translate(${flips.left ? '-100%' : '0%'}, ${flips.up ? '-100%' : '0%'})`;
  return nudge.dx === 0 && nudge.dy === 0 ? flip : `${flip} translate(${nudge.dx}px, ${nudge.dy}px)`;
};
