import React, { useRef, useState } from 'react';
import { css } from '@emotion/css';
import {
  Button,
  IconButton,
  Input,
  InlineField,
  InlineFieldRow,
  InlineSwitch,
  Select,
  RadioButtonGroup,
  useStyles2,
  ControlledCollapse,
  InlineLabel,
  ColorPicker,
  useTheme2,
} from '@grafana/ui';
import { SelectableValue, StandardEditorProps } from '@grafana/data';
import { v4 as uuidv4 } from 'uuid';
import { lastPlacedNode, newNodePosition, nextNodeLabel } from './newItemDefaults';
import { Icon, Weathermap, Node, NodeStatusValueMapping, NodeTooltipMetric } from 'types';
import { newNodeColors, withoutItems } from 'generators/shared';
import { PortGridForm } from './PortGridForm';
import { RackElevationForm } from './RackElevationForm';
import { getGeneratorStyles } from './generatorFields';
import {
  CiscoIcons,
  NetworkingIcons,
  DatabaseIcons,
  ComputerIcons,
  FlagIcons,
  FlagSquareIcons,
  RackIcons,
  PlatformIcons,
  LanguageIcons,
  AerospaceIcons,
  VendorIcons,
  CloudIcons,
  OpticalIcons,
} from './iconOptions';
import { EditorSlider } from './EditorSlider';
import { NamedUnitPicker } from './NamedUnitPicker';
import { UrlField } from './UrlField';
import { SMALL_BUTTON_SIDES } from './FormDivider';
import { MiddleCut, nodePickerNames } from './pickerNames';
import { DecimalsField, ValueMappingsField } from './TooltipMetricFields';
import { buildQueryOptions, collectQueryBindings, finiteOrFallback, finitePosition, withLiveLinkEnds } from 'utils';
import { isValueMappingMode, VALUE_DISPLAY_MODES, valueDisplayModeLabel } from '../valueDisplayModes';
import { ConfirmDeleteButton, countOf } from './ConfirmDeleteButton';
import {
  isMissingDataMode,
  MISSING_DATA_PANEL_DEFAULT,
  missingDataOverrideOptions,
  panelMissingData,
} from '../missingData';

// "No icon", as a new node or a cleared icon saves it. A node saved without
// one (`nodeIcon` null or missing, in hand-written or generated maps; Grafana
// 12 drops a saved null when it loads the dashboard) shows these values in the
// icon fields, and an icon field the user changes starts from them, so the
// node keeps no `nodeIcon` until then.
const noIcon = (): Icon => ({
  src: '',
  name: '',
  size: {
    width: 0,
    height: 0,
  },
  padding: {
    vertical: 0,
    horizontal: 0,
  },
  drawInside: false,
});

interface Settings {
  placeholder: string;
}

interface Props extends StandardEditorProps<Weathermap, Settings> {
  /** Told which node is selected, so Add Link can start from it. */
  onSelectNode?: (nodeId: string | undefined) => void;
}

export const NodeForm = ({ value, onChange: save, context, onSelectNode }: Props) => {
  // Every node edit also refreshes the copies of the nodes that links keep
  // (link.nodes), so a renamed node's links carry its new label into the
  // saved map.
  const onChange = (wm: Weathermap) => save(withLiveLinkEnds(wm));
  const styles = useStyles2(getStyles);
  const generatorStyles = useStyles2(getGeneratorStyles);
  const theme = useTheme2();
  const [lockAspectRatio, setLockAspectRatio] = useState(false);
  // Where focus goes after a delete in this section.
  const addNodeButton = useRef<HTMLButtonElement>(null);
  // The node Add Node last made, and the node it was placed from.
  const lastAdded = useRef<{ id: string; fromId?: string } | null>(null);
  const valueDisplayModeOptions = (nodeStatus = false) => [
    {
      label: `Panel default (${valueDisplayModeLabel(nodeStatus ? 'last' : value.settings.link.valueMappingMode)})`,
      value: 'panel-default',
    },
    ...VALUE_DISPLAY_MODES,
  ];

  const handleChange = (e: React.FormEvent<HTMLInputElement>, i: number) => {
    // Immutable update (#225): clone the touched node so onChange delivers a
    // new reference instead of mutating props.value in place.
    const node = { ...value.nodes[i] };
    if (e.currentTarget.name === 'X' || e.currentTarget.name === 'Y') {
      // A saved position that can't be read (null, missing) is kept as saved
      // (#339, #589) and drawn at its finite copy, which the X and Y fields
      // show. Setting one of them writes that copy with the new value; any
      // other edit leaves the saved position alone.
      const position = finitePosition(node.position);
      const axis = e.currentTarget.name === 'X' ? 0 : 1;
      position[axis] = finiteOrFallback(e.currentTarget.valueAsNumber, position[axis]);
      node.position = position;
    } else if (e.currentTarget.name === 'label') {
      node.label = e.currentTarget.value;
    } else if (e.currentTarget.name === 'zIndex') {
      // Blank clears the z-index (back to default order); otherwise store the number.
      node.zIndex = e.currentTarget.value === '' ? undefined : finiteOrFallback(e.currentTarget.valueAsNumber, 0);
    }
    onChange({ ...value, nodes: value.nodes.map((n, ni) => (ni === i ? node : n)) });
  };

  const handleDashboardLinkChange = (raw: string, i: number) => {
    let weathermap: Weathermap = structuredClone(value);
    // Saved as typed (#722), so the field keeps it: the panel opens it only
    // through sanitizeUrl, and the field says when it can't be used.
    weathermap.nodes[i].dashboardLink = raw;
    onChange(weathermap);
  };

  const handleNodePaddingChange = (num: number, i: number, type: 'vertical' | 'horizontal') => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.nodes[i].padding[type] = num;
    onChange(weathermap);
  };

  const handleSpacingChange = (e: any, i: number) => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.nodes[i].useConstantSpacing = e.currentTarget.checked;
    onChange(weathermap);
  };

  const handleCompactChange = (e: any, i: number) => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.nodes[i].compactVerticalLinks = e.currentTarget.checked;
    onChange(weathermap);
  };

  // Immutable single-node update (#225): clone the touched node so onChange
  // delivers new references instead of mutating props.value in place.
  const updateNode = (i: number, patch: Partial<Node>) => {
    onChange({
      ...value,
      nodes: value.nodes.map((n, ni) => (ni === i ? { ...n, ...patch } : n)),
    });
  };

  const handleConnectionChange = (e: React.FormEvent<HTMLInputElement>, i: number): void => {
    // Toggling "Use As Connection" must not rename the node — keep its label (#282).
    updateNode(i, { isConnection: e.currentTarget.checked });
  };

  const handleStatusQueryChange = (query: string | undefined, i: number) => {
    updateNode(i, { statusQuery: query });
  };

  const handleColorChange = (color: string, i: number, type: string) => {
    updateNode(i, { colors: { ...value.nodes[i].colors, [type as 'font' | 'background' | 'border']: color } });
  };

  const applyNodeColorToAll = () => {
    onChange({
      ...value,
      nodes: value.nodes.map((n) => ({ ...n, colors: { ...currentNode!.colors } })),
    });
  };

  const handleIconChange = (icon: string | undefined, i: number) => {
    let weathermap: Weathermap = structuredClone(value);

    if (icon === undefined) {
      weathermap.nodes[i].nodeIcon = noIcon();
    } else {
      const nodeIcon = weathermap.nodes[i].nodeIcon ?? noIcon();
      nodeIcon.src =
        icon === 'custom_icon' ? '' : 'public/plugins/tamirsuliman-weathermap-panel/icons/' + icon + '.svg';
      nodeIcon.name = icon;

      if (nodeIcon.size.width === 0) {
        nodeIcon.size = { width: 40, height: 40 };
      }
      weathermap.nodes[i].nodeIcon = nodeIcon;
    }

    onChange(weathermap);
  };

  const handleIconSizeChange = (amt: number, i: number, type: 'width' | 'height') => {
    let weathermap: Weathermap = structuredClone(value);
    const icon = weathermap.nodes[i].nodeIcon ?? noIcon();
    weathermap.nodes[i].nodeIcon = icon;
    amt = finiteOrFallback(amt, type === 'width' ? icon.size.width : icon.size.height);
    if (lockAspectRatio && icon.size.width > 0 && icon.size.height > 0) {
      const ratio = icon.size.width / icon.size.height;
      if (type === 'width') {
        icon.size.width = amt;
        icon.size.height = Math.round(amt / ratio);
      } else {
        icon.size.height = amt;
        icon.size.width = Math.round(amt * ratio);
      }
    } else {
      icon.size[type] = amt;
    }
    onChange(weathermap);
  };

  const handleIconPaddingChange = (amt: number, i: number, type: 'vertical' | 'horizontal') => {
    let weathermap: Weathermap = structuredClone(value);
    const icon = weathermap.nodes[i].nodeIcon ?? noIcon();
    icon.padding[type] = amt;
    weathermap.nodes[i].nodeIcon = icon;
    onChange(weathermap);
  };

  const handleIconDrawChange = (checked: boolean, i: number) => {
    let weathermap: Weathermap = structuredClone(value);
    const icon = weathermap.nodes[i].nodeIcon ?? noIcon();
    icon.drawInside = checked;
    weathermap.nodes[i].nodeIcon = icon;
    onChange(weathermap);
  };

  const addNewNode = () => {
    let weathermap: Weathermap = structuredClone(value);
    // "Node 3", placed next to the selected (else the last) node instead of on
    // top of whatever sits in the middle of the view.
    // Clicking Add Node again while the node just added is still selected
    // fans the next one out round the same node, instead of chaining.
    const fromId =
      lastAdded.current && lastAdded.current.id === currentNode?.id ? lastAdded.current.fromId : currentNode?.id;
    const from = weathermap.nodes.find((n) => n.id === fromId) ?? lastPlacedNode(weathermap.nodes);
    const node: Node = {
      id: uuidv4(),
      position: newNodePosition(weathermap.nodes, from, weathermap.settings.panel),
      label: nextNodeLabel(weathermap.nodes),
      anchors: {
        0: { numLinks: 0, numFilledLinks: 0 },
        1: { numLinks: 0, numFilledLinks: 0 },
        2: { numLinks: 0, numFilledLinks: 0 },
        3: { numLinks: 0, numFilledLinks: 0 },
        4: { numLinks: 0, numFilledLinks: 0 },
      },
      useConstantSpacing: false,
      compactVerticalLinks: false,
      padding: {
        vertical: 4,
        horizontal: 10,
      },
      // The first node's colors, cloned so the two don't share one object
      // (#281), else the theme's. Generated nodes get the same.
      colors: newNodeColors(weathermap.nodes, theme),
      nodeIcon: noIcon(),
      isConnection: false,
    };
    weathermap.nodes.push(node);
    onChange(weathermap);
    setCurrentNode(node);
    lastAdded.current = { id: node.id, fromId: from?.id };
  };

  const duplicateNode = (i: number) => {
    let weathermap: Weathermap = structuredClone(value);
    const source = weathermap.nodes[i];
    // Beside where the source is drawn, even if its saved position can't be read.
    const [x, y] = finitePosition(source.position);
    const copy: Node = {
      ...JSON.parse(JSON.stringify(source)),
      id: uuidv4(),
      position: [x + 20, y + 20] as [number, number],
      anchors: {
        0: { numLinks: 0, numFilledLinks: 0 },
        1: { numLinks: 0, numFilledLinks: 0 },
        2: { numLinks: 0, numFilledLinks: 0 },
        3: { numLinks: 0, numFilledLinks: 0 },
        4: { numLinks: 0, numFilledLinks: 0 },
      },
    };
    weathermap.nodes.push(copy);
    onChange(weathermap);
    setCurrentNode(copy);
  };

  const removeNode = (i: number) => {
    // Its links go with it, and give back the anchor slots they held (#390).
    onChange(withoutItems(value, [value.nodes[i].id]));
    setCurrentNode(null);
  };

  const clearNodes = () => {
    let weathermap: Weathermap = structuredClone(value);
    weathermap.nodes = [];
    weathermap.links = [];
    onChange(weathermap);
    setCurrentNode(null);
  };

  const [currentNode, setCurrentNode] = useState<Node | null>(null);
  // The picker shows the selected node only while it still exists, so a
  // node deleted anywhere (Clear All, Delete Node) never lingers in it.
  const selectedNode = value.nodes.find((n) => n.id === currentNode?.id) ?? null;
  // The links that go with a node when it is removed.
  const linksOf = (node: Node) =>
    value.links.filter((l) => l.nodes?.[0]?.id === node.id || l.nodes?.[1]?.id === node.id).length;

  const ciscoIconsFormatted = CiscoIcons.map((t) => {
    return { label: t, value: 'cisco/' + t };
  });
  const networkingIconsFormatted = NetworkingIcons.map((t) => {
    return { label: t, value: 'networking/' + t };
  });
  const databaseIconsFormatted = DatabaseIcons.map((t) => {
    return { label: t, value: 'databases/' + t };
  });
  const computerIconsFormatted = ComputerIcons.map((t) => {
    return { label: t, value: 'computers_monitors/' + t };
  });
  const flagIconsFormatted = FlagIcons.map((t) => {
    return { label: t, value: 'flags/' + t };
  });
  const rackIconsFormatted = RackIcons.map((t) => {
    return { label: t, value: 'rack/' + t };
  });
  const flagSquareIconsFormatted = FlagSquareIcons.map((t) => {
    return { label: t, value: 'flags_square/' + t };
  });
  const platformIconsFormatted = PlatformIcons.map((t) => {
    return { label: t, value: 'platforms/' + t };
  });
  const languageIconsFormatted = LanguageIcons.map((t) => {
    return { label: t, value: 'languages/' + t };
  });
  const aerospaceIconsFormatted = AerospaceIcons.map((t) => {
    return { label: t, value: 'aerospace/' + t };
  });
  const vendorIconsFormatted = VendorIcons.map((t) => {
    return { label: t, value: 'vendors/' + t };
  });
  const cloudIconsFormatted = CloudIcons.map((t) => {
    return { label: t, value: 'cloud/' + t };
  });
  const opticalIconsFormatted = OpticalIcons.map((t) => {
    return { label: t, value: 'optical/' + t };
  });

  const iconGroups: Array<SelectableValue<string> & { options?: Array<SelectableValue<string>> }> = [
    { label: 'Cisco Icons', value: 'cisco', options: ciscoIconsFormatted },
    { label: 'Networking Icons', value: 'networking', options: networkingIconsFormatted },
    { label: 'Optical Icons', value: 'optical', options: opticalIconsFormatted },
    { label: 'Database Icons', value: 'databases', options: databaseIconsFormatted },
    { label: 'Computer Icons', value: 'computers_monitors', options: computerIconsFormatted },
    { label: 'Country Flags (circle)', value: 'flags', options: flagIconsFormatted },
    { label: 'Country Flags (square)', value: 'flags_square', options: flagSquareIconsFormatted },
    { label: 'Rack Parts', value: 'rack', options: rackIconsFormatted },
    { label: 'Platforms & Apps', value: 'platforms', options: platformIconsFormatted },
    { label: 'Programming Languages', value: 'languages', options: languageIconsFormatted },
    { label: 'Aerospace', value: 'aerospace', options: aerospaceIconsFormatted },
    { label: 'Vendors', value: 'vendors', options: vendorIconsFormatted },
    { label: 'Cloud', value: 'cloud', options: cloudIconsFormatted },
    { label: 'Custom Icon', value: 'custom_icon' },
  ];

  React.useEffect(() => {
    onSelectNode?.(currentNode?.id);
  }, [currentNode, onSelectNode]);

  // One option per series, as the link pickers have: a wide frame carries a
  // bindable series in each value field (#260, #614). Node status also reads a
  // frame with a single field, so those stay offered. A number-typed time
  // column is left out (#670), unless the map is bound to it.
  const dataWithIds = buildQueryOptions(context.data, {
    singleFieldFrames: true,
    bound: collectQueryBindings(value),
  });
  // A VIA point and an unlabelled node get a name, and repeats a number (#722).
  const pickerNames = nodePickerNames(value);

  return (
    <React.Fragment>
      <h6
        style={{
          padding: '10px 0px 5px 0px',
          marginTop: '10px',
          borderTop: '1px solid var(--in-content-button-background)',
        }}
      >
        Nodes
      </h6>
      <Select
        // Explicit inputId: without one, Grafana 13's options-pane Field
        // context assigns every bare control the options-item id, producing
        // duplicate form field ids (#167).
        inputId="nwm-node-picker"
        aria-label="Node to edit"
        onChange={(v) => {
          setCurrentNode(v as unknown as Node);
          lastAdded.current = null;
        }}
        value={selectedNode}
        options={value.nodes as unknown as Array<SelectableValue<Node>>}
        getOptionLabel={(node) => pickerNames.get(node.id) ?? node.label ?? ''}
        // A long name is cut in the middle, with the whole name on hover (#722).
        formatOptionLabel={(node) => <MiddleCut text={pickerNames.get(node.id) ?? node.label ?? ''} />}
        getOptionValue={(node) => node.id}
        className={styles.nodeSelect}
        placeholder={'Select a node'}
        isClearable
      ></Select>

      {value.nodes.map((node, i) => {
        if (currentNode && node.id === currentNode.id) {
          const nodeIcon = node.nodeIcon ?? noIcon();
          return (
            <React.Fragment key={node.id}>
              <InlineFieldRow className={styles.inlineRow}>
                <InlineField grow label={'X'}>
                  <Input
                    id={`nwm-node-x-${i}`}
                    value={finitePosition(node.position)[0]}
                    onChange={(e) => handleChange(e, i)}
                    placeholder={'Position X'}
                    type={'number'}
                    className={styles.nodeLabel}
                    name={'X'}
                  />
                </InlineField>
                <InlineField grow label={'Y'}>
                  <Input
                    id={`nwm-node-y-${i}`}
                    value={finitePosition(node.position)[1]}
                    onChange={(e) => handleChange(e, i)}
                    placeholder={'Position Y'}
                    type={'number'}
                    className={styles.nodeLabel}
                    name={'Y'}
                  />
                </InlineField>
                <InlineField
                  grow
                  label={'Z-Index'}
                  tooltip={
                    'Paint order — higher values sit on top of lower ones. Leave blank for the default (creation) order.'
                  }
                >
                  <Input
                    id={`nwm-node-z-index-${i}`}
                    value={node.zIndex ?? ''}
                    onChange={(e) => handleChange(e, i)}
                    placeholder={'0'}
                    type={'number'}
                    className={styles.nodeLabel}
                    name={'zIndex'}
                  />
                </InlineField>
                <InlineField grow label={'Label'}>
                  <Input
                    id={`nwm-node-label-${i}`}
                    value={node.label ?? ''}
                    onChange={(e) => handleChange(e, i)}
                    placeholder={'Node Label'}
                    type={'text'}
                    className={styles.nodeLabel}
                    name={'label'}
                  />
                </InlineField>
                <UrlField
                  id={`nwm-node-dashboard-link-${i}`}
                  label={'Dashboard Link'}
                  value={node.dashboardLink}
                  onChange={(raw) => handleDashboardLinkChange(raw, i)}
                  example="/d/abc"
                  placeholder={'Node Dashboard Link'}
                  inputClassName={styles.nodeLabel}
                  name={'Dashboard link'}
                />
                <InlineField
                  grow
                  label={'Open Link in Same Tab'}
                  className={styles.inlineField}
                  tooltip={'When enabled, the dashboard link opens in the current tab instead of a new one.'}
                >
                  <InlineSwitch
                    id={`nwm-node-same-tab-${i}`}
                    value={node.openInSameTab === true}
                    onChange={(e) => {
                      let options = structuredClone(value);
                      options.nodes[i].openInSameTab = e.currentTarget.checked;
                      onChange(options);
                    }}
                  />
                </InlineField>
                <InlineField grow label={'Show Label'} className={styles.inlineField}>
                  <InlineSwitch
                    id={`nwm-node-show-label-${i}`}
                    value={node.showLabel !== false}
                    onChange={(e) => {
                      let options = structuredClone(value);
                      options.nodes[i].showLabel = e.currentTarget.checked;
                      onChange(options);
                    }}
                  />
                </InlineField>
              </InlineFieldRow>
              <InlineFieldRow className={styles.inlineRow}>
                <ControlledCollapse label="Icon">
                  <Select
                    // Explicit inputId: avoids Grafana 13 options-pane id
                    // collisions on bare controls (#167).
                    inputId={`nwm-node-icon-${node.id}`}
                    aria-label="Icon"
                    onChange={(v) => {
                      handleIconChange(v ? v.value : undefined, i);
                    }}
                    value={node.nodeIcon?.name}
                    options={iconGroups}
                    className={styles.nodeSelect}
                    placeholder={'Select an icon'}
                    isClearable
                  ></Select>
                  {node.nodeIcon && node.nodeIcon.name === 'custom_icon' ? (
                    <UrlField
                      id={`nwm-node-icon-src-${i}`}
                      label="Custom Icon Source"
                      className={styles.inlineField}
                      value={node.nodeIcon.src}
                      example="/public/img/icon.svg"
                      placeholder={'https://example.com/icon.svg'}
                      name={'iconImageURL'}
                      checkImage
                      onChange={(raw) => {
                        let options = structuredClone(value);
                        if (options.nodes[i].nodeIcon) {
                          // Saved as typed (#722): the panel draws it only
                          // through sanitizeUrl.
                          options.nodes[i].nodeIcon!.src = raw;
                        }
                        onChange(options);
                      }}
                    />
                  ) : (
                    ''
                  )}
                  <InlineField grow label={'Lock Aspect Ratio'}>
                    <InlineSwitch
                      id={`nwm-node-lock-aspect-${i}`}
                      value={lockAspectRatio}
                      onChange={(e) => setLockAspectRatio(e.currentTarget.checked)}
                    />
                  </InlineField>
                  <InlineField grow label={'Width'}>
                    <Input
                      id={`nwm-node-icon-width-${i}`}
                      value={nodeIcon.size.width}
                      onChange={(e) => handleIconSizeChange(e.currentTarget.valueAsNumber, i, 'width')}
                      placeholder={'Width'}
                      type={'number'}
                      min={1}
                      className={styles.nodeLabel}
                      name={'iconWidth'}
                    />
                  </InlineField>
                  <InlineField grow label={'Height'}>
                    <Input
                      id={`nwm-node-icon-height-${i}`}
                      value={nodeIcon.size.height}
                      onChange={(e) => handleIconSizeChange(e.currentTarget.valueAsNumber, i, 'height')}
                      placeholder={'Height'}
                      type={'number'}
                      min={1}
                      className={styles.nodeLabel}
                      name={'iconHeight'}
                    />
                  </InlineField>
                  <InlineField grow label={'Padding Horizontal'}>
                    <EditorSlider
                      ariaLabelForHandle={'Icon Padding Horizontal'}
                      min={0}
                      max={40}
                      value={nodeIcon.padding.horizontal}
                      step={1}
                      onChange={(num) => handleIconPaddingChange(num, i, 'horizontal')}
                    />
                  </InlineField>
                  <InlineField grow label={'Padding Vertical'}>
                    <EditorSlider
                      ariaLabelForHandle={'Icon Padding Vertical'}
                      min={0}
                      max={40}
                      value={nodeIcon.padding.vertical}
                      step={1}
                      onChange={(num) => handleIconPaddingChange(num, i, 'vertical')}
                    />
                  </InlineField>
                  <InlineField grow label={'Draw Inside'}>
                    <InlineSwitch
                      id={`nwm-node-icon-inside-${i}`}
                      value={nodeIcon.drawInside}
                      onChange={(e) => handleIconDrawChange(e.currentTarget.checked, i)}
                    />
                  </InlineField>
                  <InlineField grow label={'Attach Links to Icon Boundary'}>
                    <InlineSwitch
                      id={`nwm-node-icon-boundary-${i}`}
                      value={node.useIconBoundaryForLinks ?? false}
                      onChange={(e) => {
                        let weathermap: Weathermap = structuredClone(value);
                        weathermap.nodes[i].useIconBoundaryForLinks = e.currentTarget.checked;
                        onChange(weathermap);
                      }}
                    />
                  </InlineField>
                </ControlledCollapse>
              </InlineFieldRow>
              <InlineFieldRow className={styles.inlineRow}>
                <ControlledCollapse label="Padding">
                  <InlineFieldRow className={styles.inlineRow}>
                    <InlineField grow label={'Horizontal'}>
                      <EditorSlider
                        ariaLabelForHandle={'Node Padding Horizontal'}
                        min={0}
                        // Larger nodes (#279): the old 50 cap also snapped
                        // back typed values; saved maps render any padding.
                        max={200}
                        value={node.padding.horizontal}
                        step={1}
                        onChange={(num) => handleNodePaddingChange(num, i, 'horizontal')}
                      />
                    </InlineField>
                    <InlineField grow label={'Vertical'}>
                      <EditorSlider
                        ariaLabelForHandle={'Node Padding Vertical'}
                        min={0}
                        max={200}
                        value={node.padding.vertical}
                        step={1}
                        onChange={(num) => handleNodePaddingChange(num, i, 'vertical')}
                      />
                    </InlineField>
                  </InlineFieldRow>
                </ControlledCollapse>
              </InlineFieldRow>
              <InlineFieldRow className={styles.inlineRow}>
                <ControlledCollapse label="Status">
                  <InlineFieldRow className={styles.inlineRow}>
                    <InlineField grow label={'Query'} htmlFor={`nwm-node-status-query-${i}`}>
                      <Select
                        // Tied to its label (htmlFor) so screen readers name
                        // the query picker.
                        inputId={`nwm-node-status-query-${i}`}
                        onChange={(v) => {
                          handleStatusQueryChange(v ? v.value : undefined, i);
                        }}
                        value={dataWithIds.find((p) => p.value === node.statusQuery) ?? null}
                        options={dataWithIds}
                        placeholder={`Select query`}
                        isClearable
                      ></Select>
                    </InlineField>
                  </InlineFieldRow>
                  <InlineField
                    grow
                    label="Status Value Display Mode"
                    tooltip="Override how the status query is resolved over the time range. Panel default keeps the existing Last behavior."
                  >
                    <Select
                      aria-label="Status Value Display Mode"
                      options={valueDisplayModeOptions(true)}
                      value={
                        isValueMappingMode(node.statusValueMappingMode) ? node.statusValueMappingMode : 'panel-default'
                      }
                      onChange={(v) => {
                        const weathermap = structuredClone(value);
                        if (isValueMappingMode(v.value)) {
                          weathermap.nodes[i].statusValueMappingMode = v.value;
                        } else {
                          delete weathermap.nodes[i].statusValueMappingMode;
                        }
                        onChange(weathermap);
                      }}
                      menuShouldPortal
                    />
                  </InlineField>
                  <InlineField
                    grow
                    label="Missing Data Shows As"
                    tooltip="How this node shows a status with no reading. Panel default follows Panel Options → Missing Data Shows As."
                  >
                    <Select
                      aria-label="Node Missing Data Shows As"
                      options={missingDataOverrideOptions(panelMissingData(value.settings.missingData))}
                      value={isMissingDataMode(node.missingData) ? node.missingData : MISSING_DATA_PANEL_DEFAULT}
                      onChange={(v) => {
                        const weathermap = structuredClone(value);
                        if (isMissingDataMode(v?.value)) {
                          weathermap.nodes[i].missingData = v.value;
                        } else {
                          delete weathermap.nodes[i].missingData;
                        }
                        onChange(weathermap);
                      }}
                      menuShouldPortal
                    />
                  </InlineField>
                  <InlineLabel width={'auto'} style={{ marginBottom: '4px' }}>
                    Down Color:
                    <ColorPicker
                      color={node.colors.statusDown}
                      onChange={(color) => {
                        let weathermap: Weathermap = structuredClone(value);
                        weathermap.nodes[i].colors.statusDown = color;
                        onChange(weathermap);
                      }}
                    />
                  </InlineLabel>
                  <p style={{ margin: '8px 0 4px', fontSize: '12px', fontWeight: 600 }}>Color Target</p>
                  <div style={{ marginBottom: '8px' }}>
                    <RadioButtonGroup
                      // Stable id: without it @grafana/ui regenerates the radio
                      // input ids on every render, breaking label/input pairing
                      // and duplicating ids across groups (#162).
                      id={`nwm-status-color-target-${node.id}`}
                      options={
                        [
                          { label: 'Border', value: 'border' },
                          { label: 'Background', value: 'background' },
                          { label: 'Both', value: 'both' },
                        ] as Array<{ label: string; value: 'border' | 'background' | 'both' }>
                      }
                      value={node.nodeStatusColorTarget ?? 'border'}
                      onChange={(v) => {
                        // Clone instead of mutating props.value so the editor
                        // re-renders and the selected indicator follows (#162).
                        onChange({
                          ...value,
                          nodes: value.nodes.map((n, idx) => (idx === i ? { ...n, nodeStatusColorTarget: v } : n)),
                        });
                      }}
                    />
                  </div>
                  <p style={{ margin: '8px 0 4px', fontSize: '12px', fontWeight: 600 }}>Threshold Mappings</p>
                  <p style={{ margin: '0 0 6px', fontSize: '11px', opacity: 0.7 }}>
                    When metric value ≥ threshold, apply that color. The highest matching threshold wins. Overrides the
                    default &lt;1 = down rule.
                  </p>
                  {(node.statusValueMappings || []).map((mapping, mi) => (
                    <InlineFieldRow key={mi} className={styles.mappingRow}>
                      {/* A plain label and input rather than an InlineField,
                          whose control grows to fill the line and pushed the
                          color and remove onto lines of their own. */}
                      <InlineLabel width={'auto'} htmlFor={`nwm-status-mapping-${node.id}-${mi}`}>
                        Threshold (≥)
                      </InlineLabel>
                      <Input
                        id={`nwm-status-mapping-${node.id}-${mi}`}
                        type="number"
                        value={mapping.value}
                        onChange={(e) => {
                          let weathermap: Weathermap = structuredClone(value);
                          weathermap.nodes[i].statusValueMappings![mi].value = finiteOrFallback(
                            e.currentTarget.valueAsNumber,
                            weathermap.nodes[i].statusValueMappings![mi].value
                          );
                          onChange(weathermap);
                        }}
                        width={8}
                      />
                      <InlineLabel width={'auto'}>
                        Color:
                        <ColorPicker
                          color={mapping.color}
                          onChange={(color) => {
                            let weathermap: Weathermap = structuredClone(value);
                            weathermap.nodes[i].statusValueMappings![mi].color = color;
                            onChange(weathermap);
                          }}
                        />
                      </InlineLabel>
                      {/* Removed the way every mapping row removes one: a
                          plain bin, as on scale values and link status
                          mappings (#722). */}
                      <IconButton
                        name="trash-alt"
                        tooltip={`Remove threshold mapping ${mi + 1}`}
                        onClick={() => {
                          let weathermap: Weathermap = structuredClone(value);
                          weathermap.nodes[i].statusValueMappings!.splice(mi, 1);
                          onChange(weathermap);
                        }}
                      />
                    </InlineFieldRow>
                  ))}
                  <Button
                    variant="secondary"
                    icon="plus"
                    size="sm"
                    onClick={() => {
                      let weathermap: Weathermap = structuredClone(value);
                      const newMapping: NodeStatusValueMapping = { value: 0, color: '#ff0000' };
                      weathermap.nodes[i].statusValueMappings = [
                        ...(weathermap.nodes[i].statusValueMappings || []),
                        newMapping,
                      ];
                      onChange(weathermap);
                    }}
                    style={{ marginTop: '4px', ...SMALL_BUTTON_SIDES }}
                  >
                    Add Mapping
                  </Button>
                </ControlledCollapse>
              </InlineFieldRow>
              <InlineFieldRow className={styles.inlineRow}>
                <ControlledCollapse label="Tooltip">
                  <p style={{ margin: '0 0 6px', fontSize: '11px', opacity: 0.7 }}>
                    Show additional metric values (latency, packet loss, CPU, etc.) when hovering over this node.
                  </p>
                  {(node.tooltipMetrics ?? []).map((metric: NodeTooltipMetric, mi: number) => (
                    <React.Fragment key={mi}>
                      <InlineFieldRow>
                        <InlineField grow label={`Metric ${mi + 1} Label`} style={{ width: '100%' }}>
                          <Input
                            id={`nwm-node-metric-label-${i}-${mi}`}
                            value={metric.label}
                            onChange={(e) => {
                              let weathermap: Weathermap = structuredClone(value);
                              weathermap.nodes[i].tooltipMetrics![mi].label = e.currentTarget.value;
                              onChange(weathermap);
                            }}
                            placeholder={'e.g. Latency, Packet Loss, CPU'}
                            type={'text'}
                          />
                        </InlineField>
                      </InlineFieldRow>
                      <InlineField
                        grow
                        label={`Metric ${mi + 1} Query`}
                        style={{ width: '100%' }}
                        htmlFor={`nwm-node-metric-query-${i}-${mi}`}
                      >
                        <Select
                          inputId={`nwm-node-metric-query-${i}-${mi}`}
                          onChange={(v) => {
                            let weathermap: Weathermap = structuredClone(value);
                            weathermap.nodes[i].tooltipMetrics![mi].query = v ? v.value : undefined;
                            onChange(weathermap);
                          }}
                          value={dataWithIds.find((p) => p.value === metric.query) ?? null}
                          options={dataWithIds}
                          placeholder={'Select query'}
                          isClearable
                          menuShouldPortal
                        />
                      </InlineField>
                      <InlineField grow label={`Metric ${mi + 1} Value Display Mode`} style={{ width: '100%' }}>
                        <Select
                          aria-label={`Metric ${mi + 1} Value Display Mode`}
                          options={valueDisplayModeOptions()}
                          value={
                            isValueMappingMode(metric.valueMappingMode) ? metric.valueMappingMode : 'panel-default'
                          }
                          onChange={(v) => {
                            const weathermap = structuredClone(value);
                            if (isValueMappingMode(v.value)) {
                              weathermap.nodes[i].tooltipMetrics![mi].valueMappingMode = v.value;
                            } else {
                              delete weathermap.nodes[i].tooltipMetrics![mi].valueMappingMode;
                            }
                            onChange(weathermap);
                          }}
                          menuShouldPortal
                        />
                      </InlineField>
                      <InlineField grow label={`Metric ${mi + 1} Units`} style={{ width: '100%' }}>
                        <NamedUnitPicker
                          label={`Metric ${mi + 1} Units`}
                          onChange={(val) => {
                            let weathermap: Weathermap = structuredClone(value);
                            weathermap.nodes[i].tooltipMetrics![mi].units = val;
                            onChange(weathermap);
                          }}
                          value={metric.units}
                        />
                      </InlineField>
                      <DecimalsField
                        id={`nwm-node-metric-decimals-${i}-${mi}`}
                        label={`Metric ${mi + 1} Decimals`}
                        tooltip="Decimal places of this metric, e.g. 0 for a count. Empty follows Panel Options → Link Value Decimal Places."
                        value={metric.decimals}
                        onChange={(decimals) => {
                          let weathermap: Weathermap = structuredClone(value);
                          if (decimals === undefined) {
                            delete weathermap.nodes[i].tooltipMetrics![mi].decimals;
                          } else {
                            weathermap.nodes[i].tooltipMetrics![mi].decimals = decimals;
                          }
                          onChange(weathermap);
                        }}
                      />
                      <ValueMappingsField
                        metric={`Metric ${mi + 1}`}
                        mappings={metric.valueMappings}
                        onChange={(mappings) => {
                          let weathermap: Weathermap = structuredClone(value);
                          if (mappings === undefined) {
                            delete weathermap.nodes[i].tooltipMetrics![mi].valueMappings;
                          } else {
                            weathermap.nodes[i].tooltipMetrics![mi].valueMappings = mappings;
                          }
                          onChange(weathermap);
                        }}
                      />
                      <InlineFieldRow>
                        <Button
                          variant="secondary"
                          icon="trash-alt"
                          size="sm"
                          onClick={() => {
                            let weathermap: Weathermap = structuredClone(value);
                            weathermap.nodes[i].tooltipMetrics!.splice(mi, 1);
                            onChange(weathermap);
                          }}
                          style={{ marginBottom: '8px', ...SMALL_BUTTON_SIDES }}
                        >
                          Remove Metric {mi + 1}
                        </Button>
                      </InlineFieldRow>
                    </React.Fragment>
                  ))}
                  <Button
                    variant="secondary"
                    icon="plus"
                    size="sm"
                    onClick={() => {
                      let weathermap: Weathermap = structuredClone(value);
                      weathermap.nodes[i].tooltipMetrics = [
                        ...(weathermap.nodes[i].tooltipMetrics || []),
                        { label: '', query: undefined },
                      ];
                      onChange(weathermap);
                    }}
                    style={{ marginBottom: '8px', ...SMALL_BUTTON_SIDES }}
                  >
                    Add Metric
                  </Button>
                </ControlledCollapse>
              </InlineFieldRow>
              <InlineFieldRow className={styles.inlineRow}>
                <ControlledCollapse label="Advanced">
                  <InlineFieldRow className={styles.inlineRow}>
                    <InlineField grow label={'Constant Spacing'}>
                      <InlineSwitch
                        id={`nwm-node-constant-spacing-${i}`}
                        value={node.useConstantSpacing}
                        onChange={(e) => handleSpacingChange(e, i)}
                      />
                    </InlineField>
                    <InlineField
                      grow
                      label={'Label Font Size (override)'}
                      tooltip={'Overrides the global Node Font Size for this node only. 0 resets to the global size.'}
                    >
                      <Input
                        id={`nwm-node-font-size-${i}`}
                        value={node.fontSize ?? 0}
                        type={'number'}
                        min={0}
                        onChange={(e) => {
                          let weathermap: Weathermap = structuredClone(value);
                          const v = e.currentTarget.valueAsNumber;
                          weathermap.nodes[i].fontSize = v > 0 ? v : undefined;
                          onChange(weathermap);
                        }}
                      />
                    </InlineField>
                    <InlineField grow label={'Bold Label'}>
                      <InlineSwitch
                        id={`nwm-node-bold-${i}`}
                        value={node.fontBold ?? false}
                        onChange={(e) => {
                          let weathermap: Weathermap = structuredClone(value);
                          weathermap.nodes[i].fontBold = e.currentTarget.checked;
                          onChange(weathermap);
                        }}
                      />
                    </InlineField>
                    <InlineField grow label={'Compact Vertical Links'}>
                      <InlineSwitch
                        id={`nwm-node-compact-${i}`}
                        value={node.compactVerticalLinks}
                        onChange={(e) => handleCompactChange(e, i)}
                      />
                    </InlineField>
                    <InlineField grow label={'Use As Connection (BETA)'}>
                      <InlineSwitch
                        id={`nwm-node-connection-${i}`}
                        value={node.isConnection}
                        onChange={(e) => handleConnectionChange(e, i)}
                      />
                    </InlineField>
                  </InlineFieldRow>
                </ControlledCollapse>
              </InlineFieldRow>
              <InlineFieldRow className={styles.inlineRow}>
                <ControlledCollapse label="Colors">
                  {Object.keys(node.colors).map((colorType) => (
                    <InlineFieldRow key={colorType}>
                      <InlineLabel style={{ marginBottom: '4px', textTransform: 'capitalize', flex: '1 0 auto' }}>
                        {colorType} Color:
                        <ColorPicker
                          color={node.colors[colorType as 'font' | 'background' | 'border']}
                          onChange={(e) => handleColorChange(e, i, colorType)}
                        />
                      </InlineLabel>
                    </InlineFieldRow>
                  ))}
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => applyNodeColorToAll()}
                    style={{ marginTop: '10px' }}
                  >
                    Apply to All?
                  </Button>
                </ControlledCollapse>
              </InlineFieldRow>
              {/* Delete is small and outlined, at the far end from Duplicate and
                  spaced away from Add Node below, and it asks first. */}
              <div className={styles.nodeActions}>
                <Button
                  variant="secondary"
                  icon="copy"
                  size="sm"
                  onClick={() => duplicateNode(i)}
                  style={SMALL_BUTTON_SIDES}
                >
                  Duplicate
                </Button>
                <ConfirmDeleteButton
                  fill="outline"
                  icon="trash-alt"
                  size="sm"
                  title="Delete node"
                  body={
                    linksOf(node) > 0
                      ? `Delete ${node.label || 'this node'} and its ${countOf(linksOf(node), 'link')}?`
                      : `Delete ${node.label || 'this node'}?`
                  }
                  onConfirm={() => removeNode(i)}
                  focusAfterDelete={addNodeButton}
                >
                  Delete Node
                </ConfirmDeleteButton>
              </div>
            </React.Fragment>
          );
        }
        return;
      })}

      <Button
        ref={addNodeButton}
        variant="secondary"
        icon="plus"
        size="md"
        onClick={addNewNode}
        className={styles.addNew}
      >
        Add Node
      </Button>
      {/* Generators (#267, #319): closed until asked for, so they take no room. */}
      <div className={styles.generators}>
        <ControlledCollapse label="Generate Port Grid" className={generatorStyles.collapse}>
          <PortGridForm
            value={value}
            onChange={onChange}
            queryNames={dataWithIds.map((o) => o.value as string)}
            iconOptions={iconGroups.filter((g) => g.value !== 'custom_icon')}
          />
        </ControlledCollapse>
        <ControlledCollapse label="Generate Rack Elevation" className={generatorStyles.collapse}>
          <RackElevationForm value={value} onChange={onChange} />
        </ControlledCollapse>
      </div>
      {/* Away from Add, and it asks first: it takes every link with it. */}
      <div className={styles.clearAllRow}>
        <ConfirmDeleteButton
          fill="outline"
          icon="trash-alt"
          size="sm"
          disabled={value.nodes.length === 0 && value.links.length === 0}
          title="Clear all nodes"
          body={
            value.links.length > 0
              ? `Clear ${countOf(value.nodes.length, 'node')} and ${countOf(value.links.length, 'link')}?`
              : `Clear ${countOf(value.nodes.length, 'node')}?`
          }
          confirmText="Clear all"
          onConfirm={clearNodes}
          focusAfterDelete={addNodeButton}
        >
          Clear All
        </ConfirmDeleteButton>
      </div>
    </React.Fragment>
  );
};

const getStyles = () => {
  return {
    nodeLabel: css`
      margin: 0px 0px;
    `,
    addNew: css`
      width: 100%;
      justify-content: center;
      margin: 10px 0px 0px;
    `,
    nodeActions: css`
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin: 8px 0px 24px;
    `,
    generators: css`
      margin: 8px 0px 0px;
    `,
    clearAllRow: css`
      display: flex;
      justify-content: flex-end;
      margin: 8px 0px 10px;
    `,
    nodeSelect: css`
      margin: 5px 0px;
    `,
    inlineField: css`
      flex: 1 0 auto;
    `,
    // A column of fields: each runs to the column's right edge (#722).
    inlineRow: css`
      flex-flow: column;
      & > div:has(> label + div),
      & > label {
        margin-right: 0;
      }
    `,
    // One status mapping per line: threshold, color, remove. The section
    // style above stacks its children, which stretched the remove button
    // across the pane (#722). Each part keeps its own size: shrunk, the
    // threshold field wraps its input under its label. A pane too narrow for
    // all three wraps the row instead.
    mappingRow: css`
      flex-flow: row wrap;
      align-items: center;
      gap: 4px;
      & > * {
        /* !important: the options pane grows any input that follows a
           label (label + div:has(input)), from a more specific selector */
        flex: 0 0 auto !important;
      }
    `,
  };
};
