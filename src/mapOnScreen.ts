/**
 * Where the map is drawn on screen: screen x = e + a · map x, and screen
 * y = f + d · map y, for a point in the map's own units (where its nodes and
 * waypoints are saved).
 */
export interface MapOnScreen {
  a: number;
  d: number;
  e: number;
  f: number;
}

interface Size {
  width: number;
  height: number;
}

/**
 * How far the group the map is drawn in is moved, in map units: it centres
 * the map zoomed by `zoom` (a viewBox `zoom` times the map's `size`), then
 * pans it by `offset`.
 */
export const mapShiftOf = (size: Size, zoom: number, offset: { x: number; y: number }): { x: number; y: number } => ({
  x: (size.width * zoom - size.width) / 2 + offset.x,
  y: (size.height * zoom - size.height) / 2 + offset.y,
});

/**
 * Where the map is drawn on screen, worked out from the svg's box on screen
 * and the way the panel draws the map in it, not read from getScreenCTM:
 * Firefox's leaves out the CSS zoom of an ancestor, as kiosk and TV setups
 * use (#719). A box on screen counts that zoom, and any transform: scale(), in
 * every browser.
 *
 * The svg is `css` CSS pixels and `box` on screen, and its viewBox shows
 * `view` map units (the map, zoomed) fitted whole and centred, as the default
 * preserveAspectRatio does. The map is drawn in a group moved by `shift` map
 * units (centring the zoomed map, then panning it). Null while the svg has no
 * box: hidden, or under jsdom.
 */
export const mapOnScreen = (
  box: { left: number; top: number; width: number; height: number },
  css: Size,
  view: Size,
  shift: { x: number; y: number }
): MapOnScreen | null => {
  if (!(box.width > 0 && box.height > 0 && css.width > 0 && css.height > 0 && view.width > 0 && view.height > 0)) {
    return null;
  }
  // Screen pixels per CSS pixel, across and down.
  const kx = box.width / css.width;
  const ky = box.height / css.height;
  // CSS pixels per map unit, and the margins left around the fitted map.
  const fit = Math.min(css.width / view.width, css.height / view.height);
  const marginX = (css.width - view.width * fit) / 2;
  const marginY = (css.height - view.height * fit) / 2;
  return {
    a: fit * kx,
    d: fit * ky,
    e: box.left + (marginX + shift.x * fit) * kx,
    f: box.top + (marginY + shift.y * fit) * ky,
  };
};
