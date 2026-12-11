import React, { useRef } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2, useTheme2 } from '@grafana/ui';
import { A11Y_ONLY } from '../a11y';
import { DrawnZone, ZONE_CORNER_RADIUS, ZONE_LABEL_WEIGHT, ZONE_STROKE_WIDTH, zoneDash } from '../zones';

// Zones (#530), as drawn: the outlines under the links and nodes, in map
// coordinates, in saved order, so a zone listed later draws on top of one
// before it; the labels (MapZoneLabels) over the links, on a chip of the map's
// background color, so no link line cuts through them. Labels never cover
// their zone's nodes, so drawing them over the links hides no node.
//
// Everything a zone looks like is an attribute rather than a class, so Export
// SVG keeps it.
//
// A zone's dashboard link opens from its label, in view mode: the label chip
// takes the click, with a pointer cursor, and the keyboard reaches it too
// (MapZonesA11y). The zone's area takes no pointer events at all. It is mostly
// empty map, where a double-click resets a viewer's zoom and pan, and a
// double-click there must never navigate, however slowly it is clicked.

interface Props {
  zones: DrawnZone[];
  // View mode: labels of zones with a link can be clicked.
  interactive: boolean;
  onOpen: (zone: DrawnZone) => void;
}

// A press that moves further than this is a pan, not a click.
const CLICK_SLOP = 4;

export const MapZones = ({ zones }: Pick<Props, 'zones'>) => {
  if (zones.length === 0) {
    return null;
  }
  return (
    <g data-testid="weathermap-zones" pointerEvents="none">
      {zones.map((z) => {
        const dash = zoneDash(z.line);
        return (
          <g key={z.id} data-testid="zone" data-zone-id={z.id} data-zone-down={z.down ? 'true' : undefined}>
            <rect
              x={z.x}
              y={z.y}
              width={z.width}
              height={z.height}
              rx={ZONE_CORNER_RADIUS}
              fill={z.fill}
              stroke={z.down ? z.downColor : z.color}
              strokeWidth={ZONE_STROKE_WIDTH}
              strokeDasharray={dash.dasharray}
              strokeLinecap={dash.linecap}
            />
            {/* A label with no room to be drawn keeps its full name here. */}
            {z.labelHidden && <title>{z.label}</title>}
          </g>
        );
      })}
    </g>
  );
};

/**
 * The zone labels, drawn over the links: the label on a chip of the map's
 * background color (with any zone fill under it laid over), its ✕ when the zone is down, and the full label as a
 * <title> when it had to be cut short. In view mode a zone's label is what
 * opens its link; a cut-short one also takes the pointer, so hovering shows
 * the title.
 */
export const MapZoneLabels = ({ zones, interactive, onOpen }: Props) => {
  const theme = useTheme2();
  const pressedAt = useRef<{ x: number; y: number } | null>(null);
  const labelled = zones.filter((z) => z.labelBox);
  if (labelled.length === 0) {
    return null;
  }
  return (
    <g data-testid="weathermap-zone-labels">
      {labelled.map((z) => {
        const clickable = interactive && z.link !== '';
        const box = z.labelBox!;
        return (
          <g
            key={z.id}
            data-zone-label-id={z.id}
            pointerEvents={clickable || (interactive && z.labelTruncated) ? 'visiblePainted' : 'none'}
            cursor={clickable ? 'pointer' : undefined}
            onMouseDown={clickable ? (e) => (pressedAt.current = { x: e.clientX, y: e.clientY }) : undefined}
            onClick={
              clickable
                ? (e) => {
                    const from = pressedAt.current;
                    pressedAt.current = null;
                    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_SLOP) {
                      return;
                    }
                    onOpen(z);
                  }
                : undefined
            }
          >
            <rect
              data-testid="zone-label-chip"
              x={box.x1}
              y={box.y1}
              width={box.x2 - box.x1}
              height={box.y2 - box.y1}
              rx={3}
              fill={z.chipColor}
            />
            {z.labelText !== '' && (
              <text
                x={z.labelX}
                y={z.labelY}
                textAnchor={z.labelAnchor}
                dominantBaseline="central"
                alignmentBaseline="central"
                fontSize={`${z.fontSize}px`}
                fontWeight={ZONE_LABEL_WEIGHT}
                fill={z.color}
                style={{ userSelect: 'none' }}
              >
                {z.labelTruncated && <title>{z.label}</title>}
                {z.labelText}
              </text>
            )}
            {z.down && z.badge && (
              // The same badge a down node or link wears, so the state never
              // rests on the outline's color alone.
              <g data-testid="zone-down-badge">
                <circle
                  cx={z.badge.cx}
                  cy={z.badge.cy}
                  r={z.badge.r}
                  fill={theme.colors.background.primary}
                  stroke={z.downColor}
                  strokeWidth={1.5}
                />
                <text
                  x={z.badge.cx}
                  y={z.badge.cy}
                  textAnchor="middle"
                  dominantBaseline="central"
                  alignmentBaseline="central"
                  fontSize={`${z.badge.r * 1.2}px`}
                  fontWeight="bold"
                  fill={theme.colors.text.primary}
                  style={{ userSelect: 'none' }}
                >
                  ✕
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
};

// Gap and ring as the node targets draw them (MapA11yLayer).
const RING_GAP_OFFSET = 3;
const RING_OFFSET = 5;

interface A11yProps {
  transform: string;
  zones: DrawnZone[];
  onOpen: (zone: DrawnZone) => void;
}

/**
 * Zones for keyboard and screen-reader users, in view mode. Each zone is a
 * named graphic ("Zone FTTH, 3 nodes, down"), as a node without a link is;
 * one with a dashboard link is a link instead, reached by Tab before the nodes
 * and links (MapA11yLayer) and opened with Enter or Space. Its focus ring
 * goes round the label, which is what the mouse clicks, or round the zone
 * when it has no label. Like the node targets, these draw nothing but a focus
 * ring and take no pointer events.
 */
export const MapZonesA11y = ({ transform, zones, onOpen }: A11yProps) => {
  const styles = useStyles2(getStyles);
  if (zones.length === 0) {
    return null;
  }
  return (
    <g {...{ [A11Y_ONLY]: 'zones' }} data-testid="weathermap-zone-a11y" transform={transform} pointerEvents="none">
      {zones.map((z) => {
        const isLink = z.link !== '';
        return (
          <g
            key={z.id}
            data-zone-target={z.id}
            // A named img rather than an empty group, which some screen
            // readers skip.
            role={isLink ? 'link' : 'img'}
            aria-label={z.name}
            tabIndex={isLink ? 0 : undefined}
            className={styles.target}
            onKeyDown={
              isLink
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      // Space would scroll the dashboard.
                      e.preventDefault();
                      onOpen(z);
                    }
                  }
                : undefined
            }
          >
            {isLink &&
              (() => {
                // Round the label, which the mouse clicks; round the zone
                // when it has no label.
                const ring = z.labelBox
                  ? {
                      x: z.labelBox.x1,
                      y: z.labelBox.y1,
                      w: z.labelBox.x2 - z.labelBox.x1,
                      h: z.labelBox.y2 - z.labelBox.y1,
                      r: 3,
                    }
                  : { x: z.x, y: z.y, w: z.width, h: z.height, r: ZONE_CORNER_RADIUS };
                return (
                  <>
                    <rect
                      className="wm-focus-gap"
                      x={ring.x - RING_GAP_OFFSET}
                      y={ring.y - RING_GAP_OFFSET}
                      width={ring.w + RING_GAP_OFFSET * 2}
                      height={ring.h + RING_GAP_OFFSET * 2}
                      rx={ring.r + RING_GAP_OFFSET}
                      fill="none"
                      strokeWidth={2}
                    />
                    <rect
                      className="wm-focus-ring"
                      x={ring.x - RING_OFFSET}
                      y={ring.y - RING_OFFSET}
                      width={ring.w + RING_OFFSET * 2}
                      height={ring.h + RING_OFFSET * 2}
                      rx={ring.r + RING_OFFSET}
                      fill="none"
                      strokeWidth={2}
                    />
                  </>
                );
              })()}
          </g>
        );
      })}
    </g>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  // As MapA11yLayer's node targets: the ring shows for keyboard focus only.
  target: css`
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
});
