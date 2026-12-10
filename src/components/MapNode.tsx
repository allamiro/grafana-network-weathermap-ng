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
  isLayerVisible,
  nodeStatus,
} from '../utils';
import { css } from '@emotion/css';
import { useStyles2 } from '@grafana/ui';
import { DragHandler, useNodeDrag } from './useNodeDrag';
import { PanelData } from '@grafana/data';

interface NodeProps {
  node: DrawnNode;
  draggedNode: DrawnNode;
  selectedNodes: DrawnNode[];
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
}

const MapNode: React.FC<NodeProps> = (props: NodeProps) => {
  const {
    node,
    draggedNode,
    selectedNodes,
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
  } = props;
  const styles = useStyles2(getStyles);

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
  const nodeStatusColor = nodeStatus(node, data.series, scrubTimeMs).color;

  const colorTarget = node.nodeStatusColorTarget ?? 'border';
  const statusFill =
    nodeStatusColor !== null && (colorTarget === 'background' || colorTarget === 'both') ? nodeStatusColor : null;
  const statusStroke =
    nodeStatusColor !== null && (colorTarget === 'border' || colorTarget === 'both') ? nodeStatusColor : null;

  // Check if this node is selected for dragging
  let nodeIsSelected = selectedNodes.find((n) => n.index === node.index);

  return (
    <g
      ref={nodeRef}
      onMouseDown={drag.onMouseDown}
      cursor={disabled ? (node.dashboardLink ? 'pointer' : '') : 'move'}
      display={node.label !== undefined ? 'inline' : 'none'}
      onClick={onClick}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onContextMenu={onContextMenu}
      transform={`translate(${
        wm.settings.panel.grid.enabled &&
        draggedNode &&
        (draggedNode.index === node.index || selectedNodes.find((n) => n.index === node.index))
          ? nearestMultiple(node.x, wm.settings.panel.grid.size)
          : node.x
      },
                    ${
                      wm.settings.panel.grid.enabled &&
                      draggedNode &&
                      (draggedNode.index === node.index || selectedNodes.find((n) => n.index === node.index))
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
            fill={
              node.isConnection
                ? 'transparent'
                : getSolidFromAlphaColor(
                    statusFill !== null ? statusFill : node.colors.background,
                    wm.settings.panel.backgroundColor
                  )
            }
            stroke={
              nodeIsSelected
                ? getSolidFromAlphaColor(node.colors.font, wm.settings.panel.backgroundColor)
                : node.isConnection
                  ? disabled
                    ? 'transparent'
                    : getSolidFromAlphaColor(node.colors.background, wm.settings.panel.backgroundColor)
                  : getSolidFromAlphaColor(
                      statusStroke !== null ? statusStroke : node.colors.border,
                      wm.settings.panel.backgroundColor
                    )
            }
            strokeWidth={node.isConnection ? 2 : 4}
            rx={6}
            ry={7}
            style={{ paintOrder: 'stroke' }}
          ></rect>
          {node.showLabel !== false && isLayerVisible(wm, 'nodeLabels') && (
            <text
              x={0}
              y={textY}
              textAnchor={'middle'}
              alignmentBaseline={'central'}
              dominantBaseline={'central'}
              fill={node.colors.font}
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
          href={sanitizeUrl(node.nodeIcon.src)}
        />
      ) : (
        ''
      )}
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
