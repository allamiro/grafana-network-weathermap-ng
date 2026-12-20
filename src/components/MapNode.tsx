import React, { useMemo, useRef } from 'react';
import { DrawnNode, Weathermap } from '../types';
import {
  nearestMultiple,
  getSolidFromAlphaColor,
  calculateRectangleAutoWidth,
  calculateRectangleAutoHeight,
  calculateIconY,
  calculateRectX,
  calculateRectY,
  calculateTextY,
  sanitizeUrl,
  hasUsableLink,
  isLayerVisible,
  nodeStatus,
  contrastTextOn,
  readableTextOnFill,
  timeAxisMemo,
} from '../utils';
import { css } from '@emotion/css';
import { useStyles2, useTheme2 } from '@grafana/ui';
import { DragHandler, useNodeDrag } from './useNodeDrag';
import { EDIT_ONLY, VIEW_STROKE } from '../exportSvgRegistry';
import { PanelData } from '@grafana/data';
import { StatusOptions, UNKNOWN_DASH, unknownColor } from '../missingData';
import { iconBackground, nodeIconHref } from '../vendorLogos';

interface NodeProps {
  node: DrawnNode;
  draggedNode: DrawnNode;
  // The nodes selected for a group drag, by node id (#576).
  selectedNodeIds: string[];
  wm: Weathermap;
  onDrag: DragHandler;
  onStop: DragHandler;
  onClick: React.MouseEventHandler<SVGGElement>;
  onMouseMove?: React.MouseEventHandler<SVGGElement>;
  onMouseLeave?: React.MouseEventHandler<SVGGElement>;
  onContextMenu?: React.MouseEventHandler<SVGGElement>;
  disabled: boolean;
  data: PanelData;
  // Timeline scrub position (ms) or null/undefined for live. When set, node
  // status replays the value at that time — matching link value behavior (#201).
  scrubTimeMs?: number | null;
  // The panel's Missing data shows as and its failed queries (#568).
  statusOptions?: StatusOptions;
}

const MapNode: React.FC<NodeProps> = (props: NodeProps) => {
  const {
    node,
    draggedNode,
    selectedNodeIds,
    wm,
    onDrag,
    onStop,
    onClick,
    onMouseMove,
    onMouseLeave,
    onContextMenu,
    disabled,
    data,
    scrubTimeMs,
    statusOptions,
  } = props;
  const styles = useStyles2(getStyles);
  const theme = useTheme2();

  // Dragging is a small local hook rather than react-draggable, whose
  // propTypes/defaultProps the Grafana plugin validator flags for React 19.
  const nodeRef = useRef<SVGGElement>(null);
  const drag = useNodeDrag({ ref: nodeRef, disabled, onDrag, onStop });

  const rectX = useMemo(() => calculateRectX(node, wm), [node, wm]);
  const rectY = useMemo(() => calculateRectY(node, wm), [node, wm]);
  const rectWidth = useMemo(() => calculateRectangleAutoWidth(node, wm), [node, wm]);
  const rectHeight = useMemo(() => calculateRectangleAutoHeight(node, wm), [node, wm]);
  const textY = useMemo(() => calculateTextY(node), [node]);

  // Status color (and, for a11y, the status itself) comes from one rule in
  // utils, so the drawn color and the node's accessible name always agree.
  const status = nodeStatus(node, data.series, scrubTimeMs, { ...statusOptions, memo: timeAxisMemo(data) });
  const nodeStatusColor = status.color;
  // Unknown (#568): a grey dashed outline, whatever the color target, and a
  // "?" badge where a down node's ✕ goes.
  const unknown = status.state === 'unknown' && !node.isConnection;
  const unknownStroke = unknown ? unknownColor(theme, wm.settings.panel.backgroundColor) : null;

  const colorTarget = node.nodeStatusColorTarget ?? 'border';
  const statusFill =
    nodeStatusColor !== null && (colorTarget === 'background' || colorTarget === 'both') ? nodeStatusColor : null;
  const statusStroke =
    nodeStatusColor !== null && (colorTarget === 'border' || colorTarget === 'both') ? nodeStatusColor : null;
  const boxFill = node.isConnection
    ? 'transparent'
    : getSolidFromAlphaColor(
        statusFill !== null ? statusFill : node.colors.background,
        wm.settings.panel.backgroundColor
      );
  // Color Target = Background or Both fills the box with the status colour,
  // which the saved font colour may not read on: the label then takes black
  // or white, whichever reads (WCAG AA). Border keeps the font colour.
  const labelFill =
    statusFill !== null && !node.isConnection ? readableTextOnFill(node.colors.font, boxFill) : node.colors.font;

  // Check if this node is selected for dragging
  const nodeIsSelected = selectedNodeIds.includes(node.id);
  // Dragged, on its own or with the selection: snapped to the grid if on.
  const dragging = Boolean(draggedNode) && (draggedNode.id === node.id || nodeIsSelected);

  // A down node says so by shape as well as color: a ✕ badge at the top-right
  // corner of its box (its icon, when it draws no box), in the link down
  // badges' style. Sized from the node's font, and centered half a radius in
  // from the corner, so it overhangs the box by half a radius only and keeps
  // clear of nearby link labels.
  const hasBox = node.label !== '' || Boolean(node.nodeIcon?.drawInside);
  const hasIcon = Boolean(node.nodeIcon && sanitizeUrl(node.nodeIcon.src) !== '');
  const badgeBox = hasBox
    ? { right: rectX + rectWidth, top: rectY }
    : hasIcon
      ? { right: node.nodeIcon!.size.width / 2, top: calculateIconY(node, wm) }
      : null;
  const badgeR = Math.max(5, (node.fontSize ?? wm.settings.fontSizing.node) * 0.5);
  // A node selected in the editor shows it by shape as well as by its border
  // color: a dashed ring just outside its box (its icon, when it draws no
  // box), in black or white, whichever stands out on the map's background.
  // The border alone could not show it when it is already the font color.
  const ringBox = hasBox
    ? { x: rectX, y: rectY, width: rectWidth, height: rectHeight }
    : hasIcon
      ? {
          x: -node.nodeIcon!.size.width / 2,
          y: calculateIconY(node, wm),
          width: node.nodeIcon!.size.width,
          height: node.nodeIcon!.size.height,
        }
      : null;
  const selectionRing =
    nodeIsSelected && ringBox ? (
      <rect
        data-testid="node-selection-ring"
        {...{ [EDIT_ONLY]: 'selection' }}
        x={ringBox.x - 6}
        y={ringBox.y - 6}
        width={ringBox.width + 12}
        height={ringBox.height + 12}
        rx={10}
        ry={11}
        fill="none"
        stroke={contrastTextOn(wm.settings.panel.backgroundColor, theme)}
        strokeWidth={1.5}
        strokeDasharray="4 3"
        pointerEvents="none"
      />
    ) : null;
  // The box's border as a viewer sees it: none on a VIA, which only joins
  // links, else the node's border or status color. The editor draws a VIA's
  // box so it can be found and dragged, and a selected node's border in its
  // font color. Export SVG copies the editor's drawing, so the box carries
  // the viewer's border too, and the file gets that one.
  const viewerBoxStroke = node.isConnection
    ? 'transparent'
    : unknownStroke !== null
      ? unknownStroke
      : getSolidFromAlphaColor(
          statusStroke !== null ? statusStroke : node.colors.border,
          wm.settings.panel.backgroundColor
        );
  const boxStroke = nodeIsSelected
    ? getSolidFromAlphaColor(node.colors.font, wm.settings.panel.backgroundColor)
    : node.isConnection && !disabled
      ? getSolidFromAlphaColor(node.colors.background, wm.settings.panel.backgroundColor)
      : viewerBoxStroke;
  const unknownBadge =
    unknown && badgeBox ? (
      // Screen readers get "unknown" from the node's name (MapA11yLayer).
      <g data-testid="node-unknown-badge">
        <circle
          cx={badgeBox.right - badgeR / 2}
          cy={badgeBox.top + badgeR / 2}
          r={badgeR}
          fill={theme.colors.background.primary}
          stroke={unknownStroke!}
          strokeWidth={1.5}
        />
        <text
          x={badgeBox.right - badgeR / 2}
          y={badgeBox.top + badgeR / 2}
          textAnchor="middle"
          dominantBaseline="central"
          alignmentBaseline="central"
          fontSize={`${badgeR * 1.2}px`}
          fontWeight="bold"
          fill={theme.colors.text.primary}
          className={styles.nodeText}
        >
          ?
        </text>
      </g>
    ) : null;
  const downBadge =
    status.state === 'down' && !node.isConnection && badgeBox ? (
      // Screen readers get "down" from the node's name (MapA11yLayer).
      <g data-testid="node-down-badge">
        <circle
          cx={badgeBox.right - badgeR / 2}
          cy={badgeBox.top + badgeR / 2}
          r={badgeR}
          fill={theme.colors.background.primary}
          stroke={getSolidFromAlphaColor(node.colors.statusDown, wm.settings.panel.backgroundColor)}
          strokeWidth={1.5}
        />
        <text
          x={badgeBox.right - badgeR / 2}
          y={badgeBox.top + badgeR / 2}
          textAnchor="middle"
          dominantBaseline="central"
          alignmentBaseline="central"
          fontSize={`${badgeR * 1.2}px`}
          fontWeight="bold"
          fill={theme.colors.text.primary}
          className={styles.nodeText}
        >
          ✕
        </text>
      </g>
    ) : null;

  return (
    <g
      ref={nodeRef}
      onMouseDown={drag.onMouseDown}
      cursor={disabled ? (hasUsableLink(node.dashboardLink) ? 'pointer' : '') : 'move'}
      display={node.label !== undefined ? 'inline' : 'none'}
      onClick={onClick}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onContextMenu={onContextMenu}
      transform={`translate(${
        wm.settings.panel.grid.enabled && dragging ? nearestMultiple(node.x, wm.settings.panel.grid.size) : node.x
      },
                    ${
                      wm.settings.panel.grid.enabled && dragging
                        ? nearestMultiple(node.y, wm.settings.panel.grid.size)
                        : node.y
                    })`}
    >
      {node.label !== '' || node.nodeIcon?.drawInside ? (
        <React.Fragment>
          <rect
            x={rectX}
            y={rectY}
            width={rectWidth}
            height={rectHeight}
            fill={boxFill}
            stroke={boxStroke}
            {...(boxStroke !== viewerBoxStroke ? { [VIEW_STROKE]: viewerBoxStroke } : {})}
            strokeDasharray={unknown ? UNKNOWN_DASH : undefined}
            strokeWidth={node.isConnection ? 2 : 4}
            rx={6}
            ry={7}
            style={{ paintOrder: 'stroke' }}
          ></rect>
          {node.showLabel !== false && isLayerVisible(wm, 'nodeLabels') && (
            <text
              // A VIA's name is drawn only for the editor (a viewer's is empty).
              {...(node.isConnection && !disabled ? { [EDIT_ONLY]: 'via-label' } : {})}
              x={0}
              y={textY}
              textAnchor={'middle'}
              alignmentBaseline={'central'}
              dominantBaseline={'central'}
              fill={labelFill}
              className={styles.nodeText}
              fontSize={node.isConnection ? '6px' : `${node.fontSize ?? wm.settings.fontSizing.node}px`}
              fontWeight={node.fontBold ? 'bold' : undefined}
            >
              {node.label !== undefined && !(node.isConnection && disabled) ? node.label : ''}
            </text>
          )}
        </React.Fragment>
      ) : (
        ''
      )}
      {node.nodeIcon && sanitizeUrl(node.nodeIcon.src) !== '' ? (
        <image
          x={-node.nodeIcon.size.width / 2}
          y={calculateIconY(node, wm)}
          width={node.nodeIcon.size.width}
          height={node.nodeIcon.size.height}
          href={nodeIconHref(
            sanitizeUrl(node.nodeIcon.src),
            // An icon drawn inside the box sits on the box's fill (#722).
            iconBackground(wm.settings.panel.backgroundColor, node.nodeIcon.drawInside ? boxFill : undefined, theme),
            theme
          )}
        />
      ) : (
        ''
      )}
      {selectionRing}
      {downBadge}
      {unknownBadge}
    </g>
  );
};

const getStyles = () => {
  return {
    nodeText: css`
      -webkit-touch-callout: none;
      -webkit-user-select: none;
      -khtml-user-select: none;
      -moz-user-select: none;
      -ms-user-select: none;
      -o-user-select: none;
      user-select: none;
    `,
  };
};

export default MapNode;
