// Accessible names for the map and its parts, and the markup that exists only
// for keyboard and screen-reader users.
//
// The map <svg> is a named group. Each node and each link gets a focus target
// in a layer drawn after everything else (MapA11yLayer), so Tab reaches the
// nodes in saved order and then the links, without reordering what is painted.
// Zones (#530) come first: each is named in MapZonesA11y, drawn just before
// that layer, and the ones with a dashboard link are Tab stops ahead of the
// nodes.
import { NodeStatus } from './utils';

// The map as a whole: "Network map: 6 nodes, 7 links".
export const mapLabel = (nodeCount: number, linkCount: number): string =>
  `Network map: ${nodeCount} ${nodeCount === 1 ? 'node' : 'nodes'}, ${linkCount} ${linkCount === 1 ? 'link' : 'links'}`;

const clean = (text: string | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();

// A node: its label plus its status when it has a status query, e.g.
// "SITE-DFW, down". A mapped status reads as its tooltip does (#722): the
// Status Legend's label for its color, "CORE-A, status loss < 1%", or with no
// such label the value the mapping was matched against, a number to a
// sensible number of decimals. `mappedText` is that reading
// (mappedStatusText); without one the value is read as it is.
// A status with no reading, shown as Unknown (#568), reads "unknown".
export const nodeName = (label: string | undefined, status: NodeStatus, mappedText?: string | null): string => {
  const name = clean(label) || 'Unlabelled node';
  switch (status.state) {
    case 'down':
      return `${name}, down`;
    case 'unknown':
      return `${name}, unknown`;
    case 'up':
      return `${name}, up`;
    case 'mapped':
      return `${name}, status ${mappedText ?? status.value}`;
    default:
      return name;
  }
};

// A link: its name when it has one (#557), "A to Z", then each direction's
// value as its label shows it, and
// DOWN when its status query reports down, e.g.
// "CORE-A to EDGE-1, 1.2 Gb/s; EDGE-1 to CORE-A, 300 Mb/s". A value label that
// already reads DOWN is not repeated. A status with no reading, shown as
// Unknown (#568), reads "status unknown"; a value with none reads "no data",
// as its label does. A link with a type (#268) says it after its ends:
// "PDU-A to SRV-1, type Power, 310 W". A status mapped to degraded (#557)
// reads "degraded", where DOWN or "status unknown" would. A link with a
// role (#557) says it next: "primary", "backup, idle".
export const linkName = (opts: {
  // The link's own name (#557), said first: "VPN tunnel 1, FW to TGW, …".
  name?: string;
  from: string | undefined;
  to: string | undefined;
  aText: string | undefined;
  zText: string | undefined;
  twoWay: boolean;
  down: boolean;
  // Each direction's second reading (#470), when it shows one: its text
  // ("4.20 Gb/s") and what it is called ("Traffic"), apart from the first
  // reading in aText/zText.
  aSecondText?: string;
  zSecondText?: string;
  aSecondLabel?: string;
  zSecondLabel?: string;
  unknown?: boolean;
  // What the link's type is called (#268), e.g. "Fiber".
  type?: string;
  degraded?: boolean;
  // The link's role in words (linkRoleText), when it has one.
  role?: string;
}): string => {
  const from = clean(opts.from) || 'A';
  const to = clean(opts.to) || 'Z';
  // The second reading is said after the first with its name: its own
  // ("-23 dBm, Traffic 4 Gb/s"), or "second reading", as the tooltip says.
  const reading = (text: string | undefined, secondText: string | undefined, label: string | undefined) =>
    secondText === undefined ? clean(text) : `${clean(text)}, ${clean(label) || 'second reading'} ${clean(secondText)}`;
  const a = reading(opts.aText, opts.aSecondText, opts.aSecondLabel);
  const z = reading(opts.zText, opts.zSecondText, opts.zSecondLabel);
  const own = clean(opts.name);
  let name = own ? `${own}, ${from} to ${to}` : `${from} to ${to}`;
  if (clean(opts.type)) {
    name += `, type ${clean(opts.type)}`;
  }
  if (opts.down) {
    name += ', DOWN';
  } else if (opts.unknown) {
    name += ', status unknown';
  } else if (opts.degraded) {
    name += ', degraded';
  }
  if (opts.role) {
    name += `, ${opts.role.toLowerCase()}`;
  }
  if (a && a !== 'DOWN') {
    name += `, ${a}`;
  }
  if (opts.twoWay && z && z !== 'DOWN') {
    name += `; ${to} to ${from}, ${z}`;
  }
  return name;
};

// Marks every element that exists only for keyboard and screen-reader users.
export const A11Y_ONLY = 'data-wm-a11y';

// Removes the keyboard and screen-reader markup from a copy of the map: the
// focus layer, the focus ring, the map <svg>'s role and name, and the
// aria-hidden that view mode puts on the drawing. Used by Export SVG, so a
// downloaded file holds only the drawing, and by the render control
// (src/test/renderSnapshot.ts), which pins how a map is drawn.
export const stripMapA11y = (root: Element): void => {
  root.querySelectorAll(`[${A11Y_ONLY}]`).forEach((el) => el.remove());
  const maps = Array.from(root.querySelectorAll('svg[id^="nw-"]'));
  if (root.matches('svg[id^="nw-"]')) {
    maps.push(root);
  }
  maps.forEach((svg) => {
    svg.removeAttribute('role');
    svg.removeAttribute('aria-label');
    // View mode hides the drawing's own groups from screen readers.
    Array.from(svg.children).forEach((g) => g.removeAttribute('aria-hidden'));
  });
};
