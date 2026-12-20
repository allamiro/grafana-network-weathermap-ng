import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { css } from '@emotion/css';
import { DataFrame, GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';
import { DrawnLink, DrawnNode, Position, Weathermap } from '../types';
import {
  hasUsableLink,
  linkDisplayName,
  mappedStatusText,
  nodeDrawnBoxes,
  nodeStatus,
  sanitizeUrl,
  splitSecondReading,
  TimeAxisMemo,
} from '../utils';
import { A11Y_ONLY, linkName, nodeName } from '../a11y';
import { StatusOptions } from '../missingData';
import { isLinkRole, linkRoleText } from '../linkStatus';

// Keyboard and screen-reader access to the map in view mode.
//
// Links are painted before nodes (nodes sit on top), and nodes are painted in
// z-index order, so neither the links nor the nodes are in the DOM in the order
// Tab should visit them. This layer is drawn after everything else and holds
// one focus target per node, in saved order, then one per link. The targets
// draw nothing and take no pointer events, so the map looks and behaves for
// the mouse exactly as it does without them. In view mode the drawing itself
// is hidden from screen readers (aria-hidden): these targets carry its
// content, without the run of loose label text the drawing would read as.
//
// The layer is memoized and its handlers are delegated (three for the whole
// layer), so hovering the map, which re-renders the panel on every mouse
// move, does not re-render it.

export type A11yTarget =
  | { kind: 'node'; node: DrawnNode }
  // `side` is set when the link's two halves are stops of their own (see
  // linkTargets); `link` is then the segment that half is drawn on.
  | { kind: 'link'; link: DrawnLink; side?: 'A' | 'Z' };

export interface A11yHandlers {
  // Focus landed on a target; `el` is its focus element, for positioning.
  focus: (target: A11yTarget, el: Element) => void;
  blur: () => void;
  // Escape: returns true when it closed something, so the key is kept from
  // Grafana (which would otherwise leave panel view on the same press).
  escape: () => boolean;
  // Enter or Space: returns true when it opened a drill-down link.
  activate: (target: A11yTarget) => boolean;
}

interface Props {
  // The map's pan and zoom, the same as the drawing's.
  transform: string;
  nodes: DrawnNode[];
  links: DrawnLink[];
  wm: Weathermap;
  series: DataFrame[];
  // The time-axis memo of the data snapshot `series` comes from (#707).
  timeAxis?: TimeAxisMemo;
  scrubTimeMs: number | null;
  // The panel's Missing data shows as and its failed queries (#568).
  statusOptions?: StatusOptions;
  // The target whose tooltip is open ("node:<id>", or "link:<id>:A" and
  // "link:<id>:Z" for the side shown) and the tooltip's element id, so the
  // open tooltip describes its target.
  describedKey: string | null;
  describedById: string | null;
  handlers: A11yHandlers;
}

interface NodeTarget {
  key: string;
  node: DrawnNode;
  name: string;
  isLink: boolean;
  box: { x: number; y: number; width: number; height: number };
}

interface LinkTarget {
  key: string;
  link: DrawnLink;
  side?: 'A' | 'Z';
  name: string;
  isLink: boolean;
  points: string;
  // The open tooltips that describe this target (describedKey values).
  describedBy: string[];
}

// Gap and ring as Grafana draws focus (getFocusStyles): 2px of canvas, then
// 2px of the primary color, outside the node's 4px border.
const RING_GAP_OFFSET = 3;
const RING_OFFSET = 5;

const toPoints = (pts: Position[]) => pts.map((p) => `${p.x},${p.y}`).join(' ');

// The links that continue a link through VIA (connection) nodes, in order,
// starting with `first`. A chain is one link to the reader: it is reached
// once, at its first segment, and named after its real end nodes.
export const linkChainFrom = (first: DrawnLink, links: DrawnLink[], nodes: DrawnNode[]): DrawnLink[] => {
  const chain = [first];
  let end = first;
  while (nodes[end.target.index]?.isConnection && chain.length <= links.length) {
    const next = links.filter((l) => l.source.id === end.target.id);
    if (next.length !== 1) {
      break;
    }
    end = next[0];
    chain.push(end);
  }
  return chain;
};

export const isA11yLinkStart = (d: DrawnLink, nodes: DrawnNode[]) =>
  d.nodes[0].id !== d.nodes[1].id && !nodes[d.source.index]?.isConnection;

const MapA11yLayerInner = ({
  transform,
  nodes,
  links,
  wm,
  series,
  timeAxis,
  scrubTimeMs,
  statusOptions,
  describedKey,
  describedById,
  handlers,
}: Props) => {
  const styles = useStyles2(getStyles);

  const nodeTargets = useMemo(
    () =>
      nodes.flatMap((node): NodeTarget[] => {
        // VIA points are bends in a link, not devices; a node without a label
        // is not drawn at all.
        if (node.isConnection || node.label === undefined) {
          return [];
        }
        const boxes = nodeDrawnBoxes(node, wm);
        if (boxes.length === 0) {
          return [];
        }
        const x1 = Math.min(...boxes.map((b) => b.x1));
        const y1 = Math.min(...boxes.map((b) => b.y1));
        const x2 = Math.max(...boxes.map((b) => b.x2));
        const y2 = Math.max(...boxes.map((b) => b.y2));
        // A mapped status is named as the node's tooltip names it (#722).
        const status = nodeStatus(node, series, scrubTimeMs, { ...statusOptions, memo: timeAxis });
        return [
          {
            key: `node:${node.id}`,
            node,
            name: nodeName(node.label, status, mappedStatusText(status, wm.settings?.statusLegend?.items)),
            isLink: hasUsableLink(node.dashboardLink),
            box: { x: x1, y: y1, width: x2 - x1, height: y2 - y1 },
          },
        ];
      }),
    [nodes, wm, series, timeAxis, scrubTimeMs, statusOptions]
  );

  const linkTargets = useMemo(
    () =>
      links.flatMap((link): LinkTarget[] => {
        if (!isA11yLinkStart(link, nodes)) {
          return [];
        }
        const chain = linkChainFrom(link, links, nodes);
        const end = chain[chain.length - 1];
        const endsAtNode = !nodes[end.target.index]?.isConnection;
        const aReading = splitSecondReading(link.sides.A);
        const zReading = splitSecondReading(end.sides.Z);
        const twoWay = endsAtNode && !end.singleDirection;
        const down = chain.some((l) => l.isDown);
        const unknown = chain.some((l) => l.statusUnknown);
        // Said by every stop of the link, split halves included.
        const displayName = linkDisplayName(link);
        const degraded = chain.some((l) => l.statusDegraded);
        const role = isLinkRole(link.role) ? linkRoleText(link.role, link.backupActive) : undefined;
        // Only a link the panel will open counts (#722): an unsafe one is none.
        const aHref = sanitizeUrl(link.sides.A.dashboardLink);
        const zHref = sanitizeUrl(end.sides.Z.dashboardLink);
        if (twoWay && aHref && zHref && aHref !== zHref) {
          // A click opens the drill-down of the half it lands on. When the
          // halves open different pages, each half is a stop of its own, A's
          // direction first, so the keyboard reaches both, as the mouse does.
          return [
            {
              key: `link:${link.id}:A`,
              link,
              side: 'A',
              name: linkName({
                from: link.source.label,
                to: end.target.label,
                aText: aReading.first,
                zText: undefined,
                twoWay: false,
                down,
                aSecondText: aReading.second,
                aSecondLabel: link.sides.A.secondaryName,
                unknown,
                type: link.presentation?.name,
                name: displayName,
                degraded,
                role,
              }),
              isLink: true,
              points: toPoints(chain.flatMap((l) => l.pathPointsA ?? [l.lineStartA, l.lineEndA])),
              describedBy: [`link:${link.id}:A`],
            },
            {
              key: `link:${end.id}:Z`,
              link: end,
              side: 'Z',
              name: linkName({
                from: end.target.label,
                to: link.source.label,
                aText: zReading.first,
                zText: undefined,
                twoWay: false,
                down,
                aSecondText: zReading.second,
                aSecondLabel: end.sides.Z.secondaryName,
                unknown,
                type: link.presentation?.name,
                name: displayName,
                degraded,
                role,
              }),
              isLink: true,
              points: toPoints(end.pathPointsZ ?? [end.lineStartZ, end.lineEndZ]),
              describedBy: [`link:${end.id}:Z`],
            },
          ];
        }
        return [
          {
            key: `link:${link.id}`,
            link,
            name: linkName({
              name: displayName,
              from: link.source.label,
              to: end.target.label,
              aText: aReading.first,
              zText: zReading.first,
              twoWay,
              down,
              aSecondText: aReading.second,
              zSecondText: zReading.second,
              aSecondLabel: link.sides.A.secondaryName,
              zSecondLabel: end.sides.Z.secondaryName,
              unknown,
              type: link.presentation?.name,
              degraded,
              role,
            }),
            isLink: aHref.length > 0 || zHref.length > 0,
            points: toPoints(chain.flatMap((l) => l.pathPoints ?? [l.lineStartA, l.lineStartZ])),
            describedBy: [`link:${link.id}:A`, `link:${link.id}:Z`],
          },
        ];
      }),
    [links, nodes]
  );

  const targetByKey = useMemo(() => {
    const map = new Map<string, A11yTarget>();
    nodeTargets.forEach((t) => map.set(t.key, { kind: 'node', node: t.node }));
    linkTargets.forEach((t) => map.set(t.key, { kind: 'link', link: t.link, side: t.side }));
    return map;
  }, [nodeTargets, linkTargets]);

  // Delegated handlers: the target is found from the focused element's key.
  const targetOf = (el: EventTarget | null): [A11yTarget, Element] | null => {
    const found = el instanceof Element ? el.closest('[data-a11y-target]') : null;
    const target = found ? targetByKey.get(found.getAttribute('data-a11y-target') ?? '') : undefined;
    return found && target ? [target, found] : null;
  };

  const describe = (keys: string[]) =>
    describedKey && describedById && keys.includes(describedKey) ? describedById : undefined;

  // The focused target's element. A redraw can remove it while it has focus:
  // its key changes (a link's two stops become one, or the reverse) or it
  // leaves the map. Focus then falls to the page with no blur event, so the
  // ring and the tooltip it opened would stay (#722). Close them as a blur
  // would.
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (focused.current && !focused.current.isConnected) {
      focused.current = null;
      handlers.blur();
    }
  });

  return (
    <g
      {...{ [A11Y_ONLY]: 'layer' }}
      data-testid="weathermap-a11y-layer"
      transform={transform}
      pointerEvents="none"
      onFocus={(e) => {
        const hit = targetOf(e.target);
        if (hit) {
          focused.current = hit[1];
          handlers.focus(hit[0], hit[1]);
        }
      }}
      onBlur={() => {
        focused.current = null;
        handlers.blur();
      }}
      onKeyDown={(e) => {
        const hit = targetOf(e.target);
        if (!hit) {
          return;
        }
        if (e.key === 'Escape') {
          if (handlers.escape()) {
            e.stopPropagation();
          }
        } else if (e.key === 'Enter' || e.key === ' ') {
          // Space would scroll the dashboard; Enter on a target without a
          // drill-down does nothing, like a click.
          if (handlers.activate(hit[0]) || e.key === ' ') {
            e.preventDefault();
          }
        }
      }}
    >
      {nodeTargets.map((t) => (
        <g
          key={t.key}
          data-a11y-target={t.key}
          tabIndex={0}
          role={t.isLink ? 'link' : 'img'}
          aria-label={t.name}
          aria-describedby={describe([t.key])}
          className={styles.nodeTarget}
        >
          <rect
            className="wm-focus-gap"
            x={t.box.x - RING_GAP_OFFSET}
            y={t.box.y - RING_GAP_OFFSET}
            width={t.box.width + RING_GAP_OFFSET * 2}
            height={t.box.height + RING_GAP_OFFSET * 2}
            rx={6 + RING_GAP_OFFSET}
            fill="none"
            strokeWidth={2}
          />
          <rect
            className="wm-focus-ring"
            x={t.box.x - RING_OFFSET}
            y={t.box.y - RING_OFFSET}
            width={t.box.width + RING_OFFSET * 2}
            height={t.box.height + RING_OFFSET * 2}
            rx={6 + RING_OFFSET}
            fill="none"
            strokeWidth={2}
          />
        </g>
      ))}
      {linkTargets.map((t) => (
        <polyline
          key={t.key}
          data-a11y-target={t.key}
          tabIndex={0}
          role={t.isLink ? 'link' : 'img'}
          aria-label={t.name}
          aria-describedby={describe(t.describedBy)}
          className={styles.linkTarget}
          points={t.points}
          fill="none"
          stroke="none"
        />
      ))}
    </g>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  // The node ring is drawn by the target itself, only for keyboard focus.
  nodeTarget: css`
    outline: none;
    & .wm-focus-gap,
    & .wm-focus-ring {
      visibility: hidden;
    }
    & .wm-focus-gap {
      stroke: ${theme.colors.background.canvas};
    }
    & .wm-focus-ring {
      stroke: ${theme.colors.primary.main};
    }
    &:focus-visible .wm-focus-gap,
    &:focus-visible .wm-focus-ring {
      visibility: visible;
    }
  `,
  // A link's ring is drawn under the link (LinkFocusRing), where it can
  // outline the line without covering it.
  linkTarget: css`
    outline: none;
  `,
});

export const MapA11yLayer = React.memo(MapA11yLayerInner);

// The focus ring of a link: the same gap and ring as a node's, drawn as wide
// strokes under the link's own line, so the line stays visible on top.
export const LinkFocusRing = ({ paths, width }: { paths: Position[][]; width: number }) => {
  const styles = useStyles2(getRingStyles);
  return (
    <g {...{ [A11Y_ONLY]: 'focus-ring' }} data-testid="weathermap-link-focus-ring" pointerEvents="none">
      {paths.map((p, i) => (
        <polyline
          key={`ring-${i}`}
          className={styles.ring}
          points={toPoints(p)}
          fill="none"
          strokeWidth={width + 8}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      {paths.map((p, i) => (
        <polyline
          key={`gap-${i}`}
          className={styles.gap}
          points={toPoints(p)}
          fill="none"
          strokeWidth={width + 4}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
    </g>
  );
};

const getRingStyles = (theme: GrafanaTheme2) => ({
  ring: css`
    stroke: ${theme.colors.primary.main};
  `,
  gap: css`
    stroke: ${theme.colors.background.canvas};
  `,
});
