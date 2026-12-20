import React from 'react';
import { StandardEditorProps } from '@grafana/data';
import { Anchor, Weathermap } from 'types';
import { NodeForm } from './NodeForm';
import { LinkForm } from './LinkForm';
import { ScaleProfilesForm } from './ScaleProfilesForm';
import { ColorForm } from './ColorForm';
import { PanelForm } from './PanelForm';
import {
  DEFAULT_SCALE,
  NEW_LINK_ARROWS,
  NEW_MAP_TOOLTIP_FONT_SIZE,
  NEW_MAP_VIEWBOX,
  STARTER_NODE_POSITIONS,
} from './newItemDefaults';
import { ZonesForm } from './ZonesForm';
import { NEW_MAP_MIN_LABEL_SIZE } from 'labelFloor';
import { v4 as uuidv4 } from 'uuid';
import { useTheme2 } from '@grafana/ui';
import {
  generateBasicNode,
  CURRENT_VERSION,
  generateBasicLink,
  handleVersionedStateUpdates,
  isNewerSchema,
  needsMigration,
  normalizeWeathermap,
} from 'utils';

interface Settings {
  placeholder: string;
}

interface Props extends StandardEditorProps<Weathermap, Settings> {}

export const WeathermapBuilder = (props: Props) => {
  const theme = useTheme2();
  // The node selected in the node editor: Add Link starts from it.
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | undefined>();

  const defaultNodes = [
    generateBasicNode('Node A', [...STARTER_NODE_POSITIONS[0]], theme),
    generateBasicNode('Node B', [...STARTER_NODE_POSITIONS[1]], theme),
  ];

  const defaultValue: Weathermap = {
    version: CURRENT_VERSION,
    id: uuidv4(),
    nodes: defaultNodes.map((d, i) => {
      let v = d;
      v.anchors[i === 0 ? Anchor.Right : Anchor.Left].numLinks = 1;
      return v;
    }),
    links: [{ ...generateBasicLink([defaultNodes[0], defaultNodes[1]]), arrows: { ...NEW_LINK_ARROWS } }],
    scale: DEFAULT_SCALE.map((step) => ({ ...step })),
    settings: {
      link: {
        spacing: {
          horizontal: 10,
          vertical: 5,
        },
        stroke: {
          // A link with no reading is drawn in this color: a grey that keeps
          // at least 3:1 against the map background in both themes (the old
          // secondary.main was about 1.2:1).
          color: theme.colors.text.disabled,
        },
        label: {
          background: theme.colors.secondary.main,
          border: theme.colors.secondary.border,
          font: theme.colors.secondary.contrastText,
        },
        showAllWithPercentage: false,
        dynamicStroke: { enabled: false, minWidth: 1, maxWidth: 10 },
        flowAnimation: { enabled: false, speed: 2 },
        gradientColor: false,
        // New maps put the port labels of parallel links on their outer
        // sides (#557). Saved maps without the key keep theirs where they are.
        portLabelsOutside: true,
      },
      // New maps show missing data as Unknown (#568). Saved maps without the
      // key keep Down: they are never given it by a migration.
      missingData: 'unknown',
      fontSizing: {
        node: 10,
        link: 7,
        // New maps keep their labels readable on a small panel (#545). Saved
        // maps without the key have no minimum: they are never given it by a
        // migration.
        minOnScreen: NEW_MAP_MIN_LABEL_SIZE,
      },
      panel: {
        backgroundColor: theme.colors.background.primary,
        showTimestamp: true,
        // Landscape, to fill a new panel at a readable size (#720). Saved
        // maps keep the Viewbox they have.
        panelSize: { ...NEW_MAP_VIEWBOX },
        zoomScale: 0,
        offset: {
          x: 0,
          y: 0,
        },
        grid: {
          enabled: false,
          size: 10,
          guidesEnabled: false,
        },
      },
      tooltip: {
        // New maps' tooltips use Grafana's small text size (#722): 9 px was
        // hard to read. Saved maps keep the size they have; one saved
        // without any is still given 9 by its migration (utils.ts).
        fontSize: NEW_MAP_TOOLTIP_FONT_SIZE,
        // The text color that reads best on the default background, so a map
        // created in the light theme gets dark text instead of white (T1).
        textColor: theme.colors.getContrastText(theme.colors.background.canvas),
        backgroundColor: theme.colors.background.canvas,
        inboundColor: '#00cf00',
        outboundColor: '#fade2a',
        scaleToBandwidth: false,
      },
      scale: {
        position: {
          x: 0,
          y: 0,
        },
        // Small enough not to dominate a default-height panel.
        size: {
          width: 30,
          height: 120,
        },
        title: 'Traffic Load',
        // Grafana's body and small text sizes (typography.size md and sm).
        fontSizing: {
          title: 14,
          threshold: 12,
        },
      },
    },
  };

  // onChange does not update props.value within this render pass, so the child
  // forms must also receive the migrated options directly — otherwise they
  // crash on settings (e.g. tooltip, scale) that older saved dashboards lack (#162).
  // The migrated/default value is computed for render here and persisted in the
  // effect below: calling onChange during render is illegal in React and the
  // old code also let the migration mutate props.value in place (#199).
  const value = props.value;
  const wm = React.useMemo(() => {
    if (!value) {
      return defaultValue;
    }
    if (needsMigration(value)) {
      return handleVersionedStateUpdates(value, theme);
    }
    return value;
    // defaultValue is a per-render literal; memoizing on value/theme keeps the
    // computed default referentially stable so the persist effect fires once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, theme]);

  // The map last written back: if Grafana hands exactly that back and it
  // still needs migrating, writing it again would never end (#584).
  const lastWrite = React.useRef<string | null>(null);
  React.useEffect(() => {
    // Only persist when render had to substitute a default or migrated copy.
    // Once the write lands, wm === value and this effect goes quiet. A map
    // saved by a newer plugin release is never written back on its own.
    if (wm !== value && !isNewerSchema(value)) {
      if (lastWrite.current !== null && JSON.stringify(value) === lastWrite.current) {
        return;
      }
      lastWrite.current = JSON.stringify(wm);
      props.onChange(wm);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wm, value]);

  // The forms read the map as the panel draws it (normalizeWeathermap). This
  // copy is not written back on its own: an edit saves it, opening the editor
  // doesn't.
  const formValue = React.useMemo(() => normalizeWeathermap(wm) ?? wm, [wm]);

  return (
    <React.Fragment>
      <NodeForm {...props} value={formValue} onSelectNode={setSelectedNodeId}></NodeForm>
      <LinkForm {...props} value={formValue} selectedNodeId={selectedNodeId}></LinkForm>
      <ZonesForm {...props} value={formValue} />
      <ColorForm {...props} value={formValue}></ColorForm>
      <ScaleProfilesForm {...props} value={formValue}></ScaleProfilesForm>
      <PanelForm {...props} value={formValue}></PanelForm>
    </React.Fragment>
  );
};
