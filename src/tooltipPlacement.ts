// Where a hover tooltip opens (#572). It is drawn next to the cursor: to the
// right and just below it, flipped to the cursor's left in the right third of
// the panel and above the cursor below its first 120 px. Those rules guess
// without knowing the tooltip's size, so a tall tooltip opened upwards could
// run off the top of the panel and lose its header. Once the tooltip is
// measured, tooltipNudge moves it only as far as it takes to stay inside the
// panel: first by opening on the other side of the cursor, if it fits there,
// else by clamping it to the panel's edge (its top-left corner first, so the
// header stays visible). A tooltip that already fits is not moved.

// The cursor offset the tooltip opens at, in px.
export const TOOLTIP_OFFSET_X = 14;
export const TOOLTIP_OFFSET_Y = -10;

export const tooltipFlips = (x: number, y: number, boundsWidth: number) => ({
  left: x > boundsWidth * 0.65,
  up: y >= 120,
});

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

// How far to move the tooltip from where it opens, in px.
export function tooltipNudge({ x, y, width, height, boundsWidth, boundsHeight }: TooltipBox): {
  dx: number;
  dy: number;
} {
  if (!(width > 0 && height > 0 && boundsWidth > 0 && boundsHeight > 0)) {
    // Not measured (yet): leave the placement alone.
    return { dx: 0, dy: 0 };
  }
  const flips = tooltipFlips(x, y, boundsWidth);
  const left = x + TOOLTIP_OFFSET_X;
  const top = y + TOOLTIP_OFFSET_Y;
  const leftStart = flips.left ? left - width : left;
  const leftOther = flips.left ? left : left - width;
  const topStart = flips.up ? top - height : top;
  const topOther = flips.up ? top : top - height;
  return {
    dx: placeAxis(leftStart, leftOther, width, boundsWidth) - leftStart,
    dy: placeAxis(topStart, topOther, height, boundsHeight) - topStart,
  };
}

// The tooltip's CSS transform: the flip, then the nudge (only when there is one,
// so a tooltip that fits keeps exactly the transform it always had).
export const tooltipTransform = (x: number, y: number, boundsWidth: number, nudge: { dx: number; dy: number }) => {
  const flips = tooltipFlips(x, y, boundsWidth);
  const flip = `translate(${flips.left ? '-100%' : '0%'}, ${flips.up ? '-100%' : '0%'})`;
  return nudge.dx === 0 && nudge.dy === 0 ? flip : `${flip} translate(${nudge.dx}px, ${nudge.dy}px)`;
};
