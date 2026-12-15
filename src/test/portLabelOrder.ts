// Whether the port labels stacked beside parallel links read in the order of
// their lines (#722), from the panel's own markup (labelBoxes.ts).
//
// Two links that join the same two nodes run side by side, and the port
// labels at one node are then drawn one beyond the other across the lines: a
// stack. A reader matches the labels to the lines by their order, so a stack
// in the other order names each line as its neighbour.
//
// - A port label's own link is the one its point is on or nearest
//   (portLabelLines has the same rule). The panel draws a link's A label,
//   then its Z label, so of the two labels of one link the first is at A; a
//   link's only label is at the end it is nearer.
// - Two links are parallel when both their ends are at the same two nodes:
//   each end of a drawn link is at the node whose box or icon is nearest. A
//   link that ends at a VIA point (where the segments of one link meet
//   outside every node) has no node there and is in no pair, so two links
//   that merely leave one node together are not read as a pair.
// - Two labels are stacked when, along their link, one's text overlaps the
//   other's by more than STACKED_PX; a label slid along its link past the
//   other is not in a stack with it.
// - Links drawn on one and the same line have no order, and two labels less
//   than half a pixel apart across the lines are an overlap, which
//   src/labelOverlap.test.tsx lists.
import { LabelBox, labelBoxes, linkInks, overlapDepth, Point, portLabelLines, strokeBox } from './labelBoxes';

/** Two labels are stacked when their texts overlap by more than this along the link. */
export const STACKED_PX = 1;

export interface PortLabelStack {
  // the two labels' keys (labelBoxes), in drawing order
  labels: [string, string];
  // the node they are at
  node: string;
  // how far the second label's line is from the first's, across the link, in px (signed)
  lines: number;
  // and the middle of the second label's text from the first's, the same way
  texts: number;
  // whether the labels are in the order of their lines
  inOrder: boolean;
}

const centreOf = (pts: Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

const nearestPoint = (c: Point, path: Point[]): { at: Point; distance: number; dir: Point; along: number } => {
  let best = { at: path[0], distance: Infinity, dir: { x: 1, y: 0 }, along: 0 };
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const [p, q] = [path[i - 1], path[i]];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len > 0) {
      const t = Math.max(0, Math.min(1, ((c.x - p.x) * (q.x - p.x) + (c.y - p.y) * (q.y - p.y)) / (len * len)));
      const at = { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) };
      const distance = Math.hypot(c.x - at.x, c.y - at.y);
      if (distance < best.distance) {
        best = { at, distance, dir: { x: (q.x - p.x) / len, y: (q.y - p.y) / len }, along: walked + t * len };
      }
    }
    walked += len;
  }
  return best;
};

const lengthOf = (path: Point[]) =>
  path.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - path[i].x, p.y - path[i].y), 0);

// How far a point is from a box (0 inside it).
const distanceToBox = (p: Point, corners: Point[]): number => {
  let inside = false;
  let least = Infinity;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const [a, b] = [corners[i], corners[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
    least = Math.min(least, nearestPoint(p, [a, b]).distance);
  }
  return inside ? 0 : least;
};

/** Every pair of port labels stacked beside two parallel links at one node. */
export const portLabelStacks = (svg: Element): PortLabelStack[] => {
  const boxes = labelBoxes(svg);
  const inks = linkInks(svg, boxes);
  const solid = boxes.filter((b) => (b.kind === 'node' || b.kind === 'icon') && b.node !== undefined);
  // The node an end of a link is at: the nearest one, by its box or icon.
  // None (-1) at a VIA point, where the segments of one link meet outside
  // every node.
  const joint = (p: Point, own: number) =>
    solid.every((b) => distanceToBox(p, b.corners) > 0) &&
    inks.some(
      (l, k) => k !== own && [l.path[0], l.path[l.path.length - 1]].some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.01)
    );
  const nodeAt = (p: Point, own: number): number => {
    if (joint(p, own)) {
      return -1;
    }
    let node = -1;
    let least = Infinity;
    solid.forEach((b) => {
      const d = distanceToBox(p, b.corners);
      if (d < least) {
        least = d;
        node = b.node!;
      }
    });
    return node;
  };
  const ends = inks.map((l, k) => [nodeAt(l.path[0], k), nodeAt(l.path[l.path.length - 1], k)] as const);
  const nodeText = (node: number) => solid.find((b) => b.node === node)?.text ?? '';
  // Each port label with its link, the node it is at, and the link's course there.
  interface Placed {
    box: LabelBox;
    ink: number;
    node: number;
    far: number;
    at: Point;
    dir: Point;
  }
  const ports = boxes.filter((box) => box.kind === 'port' && box.at && inks.length > 0);
  const inkOf = ports.map((box) => {
    let ink = 0;
    let least = Infinity;
    inks.forEach((l, k) => {
      const { distance } = nearestPoint(box.at!, l.path);
      if (distance < least) {
        least = distance;
        ink = k;
      }
    });
    return ink;
  });
  const placed: Placed[] = ports.map((box, n) => {
    const ink = inkOf[n];
    const near = nearestPoint(box.at!, inks[ink].path);
    // The panel draws a link's A label, then its Z label: of the two labels
    // of one link the first is at A, wherever they have slid to. A link's
    // only label is at the end it is nearer.
    const first = inkOf.indexOf(ink);
    const atA = inkOf.lastIndexOf(ink) !== first ? n === first : near.along <= lengthOf(inks[ink].path) / 2;
    const [node, far] = atA ? ends[ink] : [ends[ink][1], ends[ink][0]];
    // Away from its node.
    const dir = atA ? near.dir : { x: -near.dir.x, y: -near.dir.y };
    return { box, ink, node, far, at: near.at, dir };
  });
  const out: PortLabelStack[] = [];
  placed.forEach((a, i) =>
    placed.slice(i + 1).forEach((b) => {
      if (a.ink === b.ink || a.node < 0 || a.far < 0 || a.node !== b.node || a.far !== b.far || a.node === a.far) {
        return;
      }
      const across = { x: -a.dir.y, y: a.dir.x };
      const span = (box: LabelBox) => {
        const along = box.corners.map((p) => p.x * a.dir.x + p.y * a.dir.y);
        return [Math.min(...along), Math.max(...along)];
      };
      const [sa, sb] = [span(a.box), span(b.box)];
      if (Math.min(sa[1], sb[1]) - Math.max(sa[0], sb[0]) <= STACKED_PX) {
        return;
      }
      // The other link's line, where it passes the first label's point.
      const other = nearestPoint(a.at, inks[b.ink].path).at;
      const lines = (other.x - a.at.x) * across.x + (other.y - a.at.y) * across.y;
      const [ca, cb] = [centreOf(a.box.corners), centreOf(b.box.corners)];
      const texts = (cb.x - ca.x) * across.x + (cb.y - ca.y) * across.y;
      if (Math.abs(lines) < 0.5 || Math.abs(texts) < 0.5) {
        return;
      }
      out.push({
        labels: [a.box.key, b.box.key],
        node: nodeText(a.node),
        lines,
        texts,
        inOrder: lines > 0 === texts > 0,
      });
    })
  );
  return out;
};

export interface PortLabelByLine {
  // the label's key (labelBoxes)
  key: string;
  // how far the middle of its text is from the line of its own link, and from the nearest line of another (portLabelLines)
  own: number;
  other: number;
  // how deep a line of its own link reaches into its text, in px (0: none does)
  struck: number;
}

/**
 * Every port label with the lines it is read by (#722): it names the line it
 * is nearest, and its own line through its text makes it hard to read at all.
 * No other check sees the second: a label's own link is no obstacle to it,
 * and the links joined to its own at a VIA point are its own link here too.
 */
export const portLabelsByLine = (svg: Element): PortLabelByLine[] => {
  const boxes = labelBoxes(svg);
  const inks = linkInks(svg, boxes);
  const lines = new Map(portLabelLines(svg).map((l) => [l.key, l]));
  return boxes
    .filter((box) => box.kind === 'port' && box.at && inks.length > 0)
    .map((box) => {
      let own = 0;
      let least = Infinity;
      inks.forEach((l, k) => {
        const { distance } = nearestPoint(box.at!, l.path);
        if (distance < least) {
          least = distance;
          own = k;
        }
      });
      let struck = 0;
      inks
        .filter((l) => l.chain === inks[own].chain)
        .forEach((l) =>
          l.lines.forEach((ln) => {
            for (let s = 1; s < ln.points.length; s++) {
              const stroke = strokeBox(ln.points[s - 1], ln.points[s], ln.width);
              struck = Math.max(struck, stroke ? overlapDepth(box.corners, stroke) : 0);
            }
          })
        );
      const line = lines.get(box.key)!;
      return { key: box.key, own: line.own, other: line.other, struck };
    });
};
