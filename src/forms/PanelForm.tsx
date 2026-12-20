import React from 'react';
import {
  Button,
  ColorPicker,
  FileUpload,
  InlineField,
  InlineFieldRow,
  InlineLabel,
  InlineSwitch,
  Input,
  Select,
  useStyles2,
  useTheme2,
} from '@grafana/ui';
import { GrafanaTheme2, StandardEditorProps } from '@grafana/data';
import { Weathermap, ValueMappingMode, LayerVisibility, MissingDataMode } from 'types';
import { VALUE_DISPLAY_MODES } from 'valueDisplayModes';
import { MISSING_DATA_MODES, panelMissingData } from 'missingData';
import { MIN_LABEL_SIZE_MAX, minLabelSize, NEW_MAP_MIN_LABEL_SIZE } from 'labelFloor';
import { v4 as uuidv4 } from 'uuid';
import { UrlField } from './UrlField';
import { FormDivider } from './FormDivider';
import { NamedUnitPicker } from './NamedUnitPicker';
import { EditorSlider } from './EditorSlider';
import { css, cx } from '@emotion/css';
import {
  finiteOrFallback,
  isLayerVisible,
  sanitizeImageSource,
  formatBytes,
  BG_IMAGE_MAX_BYTES,
  BG_IMAGE_WARN_BYTES,
  resolveTooltipTextColor,
  contrastTextOn,
} from 'utils';

interface Settings {}

interface Props extends StandardEditorProps<Weathermap, Settings> {}

/**
 * An embedded background is a data: URI; a linked one is a URL. Classify the
 * SANITIZED form so an imported dashboard whose source carries whitespace or an
 * uppercase scheme is recognized the same as a freshly uploaded one — otherwise
 * the editor shows it as a wall of raw base64 in an editable field.
 */
const isEmbeddedImage = (src: string | undefined) => /^data:/i.test(sanitizeImageSource(src ?? ''));

/** "SVG, 53 KiB" for the read-only source field of an embedded image. */
const embeddedImageLabel = (raw: string) => {
  const src = sanitizeImageSource(raw);
  const type = /^data:image\/([a-z0-9+.-]+);/i.exec(src)?.[1] ?? 'image';
  // 4 base64 chars per 3 bytes, minus padding.
  const b64 = src.slice(src.indexOf(',') + 1);
  const bytes = Math.max(0, Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0));
  return `${type.replace('+xml', '').toUpperCase()}, ${formatBytes(bytes)}`;
};

const IMAGE_SOURCE_HELP =
  'Link an image by URL, or upload one to embed it in the dashboard. Embedding makes the dashboard self-contained (it travels with exports and needs no image host) at the cost of dashboard size — prefer SVG, and keep files small.';

export const PanelForm = ({ value, onChange }: Props) => {
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  // Grafana's Slider reads its value once, when it mounts: the Minimum Label
  // Size hint's button (#545) remounts it, so it shows the size it saved.
  const [minLabelSliderKey, setMinLabelSliderKey] = React.useState(0);
  const [bgUploadNote, setBgUploadNote] = React.useState<{ level: 'info' | 'warn' | 'error'; text: string } | null>(
    null
  );
  // A FileReader read is async, so its onload must NOT close over the `value`
  // of the render that started it: by the time it fires the user may have
  // removed the background, edited the URL, or picked another file, and cloning
  // that stale snapshot would silently undo those changes (or resurrect a
  // deleted background). Read the latest value through a ref, and stamp each
  // read so a superseded one discards itself.
  const valueRef = React.useRef(value);
  React.useLayoutEffect(() => {
    valueRef.current = value;
  });
  const uploadSeq = React.useRef(0);
  // Invalidate any in-flight read and drop its note — used when the background
  // is added or removed, so a stale result can neither land nor be reported.
  const resetUploads = () => {
    uploadSeq.current += 1;
    setBgUploadNote(null);
  };

  // Layer visibility (#269). Writes only into settings.layers so toggling a
  // layer can never touch node/link config — hiding must be reversible by
  // flipping the same switch back, with nothing else changed.
  const updateLayer = (layer: keyof LayerVisibility, visible: boolean) => {
    onChange({
      ...value,
      settings: {
        ...value.settings,
        layers: { ...(value.settings.layers ?? {}), [layer]: visible },
      },
    });
  };

  // Immutable panel-settings update (#225): clone the settings path so
  // onChange delivers new references instead of mutating props.value.
  const updatePanelSettings = (patch: Partial<Weathermap['settings']['panel']>) => {
    onChange({
      ...value,
      settings: { ...value.settings, panel: { ...value.settings.panel, ...patch } },
    });
  };

  // The scale's automatic font color: the text color that reads on the panel
  // background color, as the scale itself picks it (ColorScale), so a saved
  // named or transparent background reads as it does there (#574).
  const autoScaleFontColor = (wm: Weathermap) => contrastTextOn(wm.settings.panel.backgroundColor, theme);

  const handleColorChange = (color: string) => {
    let options = structuredClone(value);
    if (!color.startsWith('image') && options.settings.panel.backgroundColor.startsWith('image')) {
      options.settings.panel.backgroundColor =
        'image|' + color + '|' + options.settings.panel.backgroundColor.split('|', 3)[2];
    } else {
      options.settings.panel.backgroundColor = color;
    }
    onChange(options);
  };

  if (value) {
    return (
      <React.Fragment>
        <FormDivider title="Panel" />
        {/* One inset for every row (#722): these were an empty "Background:"
            row with "- Color:" and "- Image:" indented 12 px under it, and
            the image's own rows 24 px. */}
        <InlineLabel width={'auto'} style={{ marginBottom: '4px' }}>
          Background Color:
          <ColorPicker
            color={
              value.settings.panel.backgroundColor.startsWith('image')
                ? value.settings.panel.backgroundColor.split('|', 3)[1]
                : value.settings.panel.backgroundColor
            }
            onChange={handleColorChange}
          />
        </InlineLabel>
        <InlineField grow label="Background Image" className={styles.inlineField}>
          {value.settings.panel.backgroundImage ? (
            <Button
              variant="destructive"
              size="md"
              icon="trash-alt"
              data-testid="bg-image-remove"
              aria-label="Remove background image"
              onClick={() => {
                if (!confirm('Are you sure you want to remove the background image?')) {
                  return;
                }
                let options = structuredClone(value);
                options.settings.panel.backgroundImage = undefined;
                resetUploads();
                onChange(options);
              }}
              style={{ justifyContent: 'center' }}
            ></Button>
          ) : (
            <Button
              onClick={() => {
                let options = structuredClone(value);
                options.settings.panel.backgroundImage = {
                  url: '',
                  fit: 'contain',
                };
                resetUploads();
                onChange(options);
              }}
              icon="plus"
              data-testid="bg-image-add"
              aria-label="Add background image"
              style={{ justifyContent: 'center' }}
            ></Button>
          )}
        </InlineField>
        {value.settings.panel.backgroundImage ? (
          <>
            {isEmbeddedImage(value.settings.panel.backgroundImage.url) ? (
              <InlineField
                grow
                label="Image Source"
                className={cx(styles.inlineField, styles.fullWidthControl)}
                tooltip={IMAGE_SOURCE_HELP}
              >
                <Input
                  id="nwm-bg-image-source"
                  value={`Embedded image (${embeddedImageLabel(value.settings.panel.backgroundImage.url)})`}
                  readOnly
                  type={'text'}
                  name={'bgImageURL'}
                ></Input>
              </InlineField>
            ) : (
              // Saved as typed (#722), so the field keeps it: the panel draws
              // it only through sanitizeImageSource, and the field says when
              // it can't be used.
              <UrlField
                id="nwm-bg-image-source"
                label="Image Source"
                className={cx(styles.inlineField, styles.fullWidthControl)}
                tooltip={IMAGE_SOURCE_HELP}
                placeholder={'https://example.com/background.jpg'}
                example="/public/img/background.png"
                name={'bgImageURL'}
                value={value.settings.panel.backgroundImage.url}
                onChange={(raw) => {
                  // Typing a URL is a newer choice than any read still in
                  // flight — invalidate it so it cannot land on top.
                  resetUploads();
                  let options = structuredClone(value);
                  if (options.settings.panel.backgroundImage) {
                    options.settings.panel.backgroundImage.url = raw;
                  }
                  onChange(options);
                }}
              />
            )}
            <InlineField grow label="Upload Image" className={styles.inlineField}>
              <div>
                {/* Grafana's file picker: a button that Tab reaches and that
                    matches the editor, over the browser's own file input. Its
                    default size is the row's height, so it lines up with the
                    Upload Image label. */}
                <FileUpload
                  accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
                  onFileUpload={(e) => {
                    const file = e.currentTarget.files?.[0];
                    // Reset so re-picking the same file fires change again.
                    e.currentTarget.value = '';
                    if (!file) {
                      return;
                    }
                    if (file.size > BG_IMAGE_MAX_BYTES) {
                      // Picking this file supersedes any read still running,
                      // even though this one is refused.
                      uploadSeq.current += 1;
                      setBgUploadNote({
                        level: 'error',
                        text: `${file.name} is ${formatBytes(file.size)} — too large to embed (limit ${formatBytes(
                          BG_IMAGE_MAX_BYTES
                        )}). Link it by URL instead, or use an SVG.`,
                      });
                      return;
                    }
                    const seq = ++uploadSeq.current;
                    const superseded = () => seq !== uploadSeq.current;
                    const reader = new FileReader();
                    reader.onerror = () => {
                      if (!superseded()) {
                        setBgUploadNote({ level: 'error', text: `Could not read ${file.name}.` });
                      }
                    };
                    reader.onload = () => {
                      if (superseded()) {
                        return;
                      }
                      const dataUri = sanitizeImageSource(String(reader.result ?? ''));
                      if (!dataUri) {
                        setBgUploadNote({
                          level: 'error',
                          text: `${file.name} is not a supported image type (PNG, JPEG, GIF, WebP, SVG).`,
                        });
                        return;
                      }
                      // Latest value, not the one captured when the read began.
                      const latest = valueRef.current;
                      if (!latest.settings.panel.backgroundImage) {
                        // The background was removed while the file was being
                        // read — do not resurrect it.
                        setBgUploadNote({
                          level: 'error',
                          text: 'The background image was removed while the file was loading — add it again to upload.',
                        });
                        return;
                      }
                      let options = structuredClone(latest);
                      if (options.settings.panel.backgroundImage) {
                        options.settings.panel.backgroundImage.url = dataUri;
                      }
                      onChange(options);
                      setBgUploadNote(
                        file.size > BG_IMAGE_WARN_BYTES
                          ? {
                              level: 'warn',
                              text: `Embedded ${formatBytes(
                                file.size
                              )}. Large embeds are stored in the dashboard itself and slow every save — an SVG or a linked URL is usually better.`,
                            }
                          : { level: 'info', text: `Embedded ${file.name} (${formatBytes(file.size)}).` }
                      );
                    };
                    reader.readAsDataURL(file);
                  }}
                >
                  Choose image
                </FileUpload>
                {bgUploadNote ? (
                  <div
                    data-testid="bg-image-upload-note"
                    className={css`
                      margin-top: 4px;
                      font-size: 11px;
                      color: ${
                        bgUploadNote.level === 'error'
                          ? theme.colors.error.text
                          : bgUploadNote.level === 'warn'
                            ? theme.colors.warning.text
                            : theme.colors.text.secondary
                      };
                    `}
                  >
                    {bgUploadNote.text}
                  </div>
                ) : null}
              </div>
            </InlineField>
            <InlineField grow label="Image Fit" className={styles.inlineField}>
              <Select
                inputId="nwm-bg-image-fit"
                onChange={(v) => {
                  let options = structuredClone(value);
                  if (options.settings.panel.backgroundImage) {
                    options.settings.panel.backgroundImage.fit = v.value ? v.value : 'contain';
                  }
                  onChange(options);
                }}
                value={value.settings.panel.backgroundImage.fit}
                options={['contain', 'cover', 'auto'].map((s) => {
                  return { label: s, value: s };
                })}
                placeholder={'Select image fit'}
              ></Select>
            </InlineField>
            <InlineField
              grow
              label="Move With Map"
              className={styles.inlineField}
              tooltip={
                'Attach the background image to the map canvas so it pans and zooms with the nodes and links instead of staying fixed.'
              }
            >
              <InlineSwitch
                id="nwm-bg-image-move-with-map"
                value={value.settings.panel.backgroundImage.attachToCanvas ?? false}
                onChange={(e) => {
                  let options = structuredClone(value);
                  if (options.settings.panel.backgroundImage) {
                    options.settings.panel.backgroundImage.attachToCanvas = e.currentTarget.checked;
                  }
                  onChange(options);
                }}
              />
            </InlineField>
          </>
        ) : (
          ''
        )}
        <InlineField grow label="Viewbox Width (px)" className={styles.inlineField}>
          <Input
            id="nwm-viewbox-width"
            value={value.settings.panel.panelSize.width}
            placeholder={'Panel Width'}
            type={'number'}
            name={'panelWidth'}
            onChange={(e) => {
              updatePanelSettings({
                panelSize: {
                  ...value.settings.panel.panelSize,
                  width: finiteOrFallback(e.currentTarget.valueAsNumber, value.settings.panel.panelSize.width),
                },
              });
            }}
          ></Input>
        </InlineField>
        <InlineField grow label="Viewbox Height (px)" className={styles.inlineField}>
          <Input
            id="nwm-viewbox-height"
            value={value.settings.panel.panelSize.height}
            placeholder={'Panel Height'}
            type={'number'}
            name={'panelHeight'}
            onChange={(e) => {
              updatePanelSettings({
                panelSize: {
                  ...value.settings.panel.panelSize,
                  height: finiteOrFallback(e.currentTarget.valueAsNumber, value.settings.panel.panelSize.height),
                },
              });
            }}
          ></Input>
        </InlineField>
        <InlineField grow label="Zoom Scale" className={styles.inlineField}>
          <Input
            id="nwm-zoom-scale"
            value={value.settings.panel.zoomScale}
            placeholder={'Zoom Scale'}
            type={'number'}
            onChange={(e) => {
              updatePanelSettings({
                zoomScale: finiteOrFallback(e.currentTarget.valueAsNumber, value.settings.panel.zoomScale),
              });
            }}
          ></Input>
        </InlineField>
        <InlineField grow label="View Offset X" className={styles.inlineField}>
          <Input
            id="nwm-offset-x"
            value={value.settings.panel.offset.x}
            placeholder={'Offset X'}
            type={'number'}
            onChange={(e) => {
              updatePanelSettings({
                offset: {
                  ...value.settings.panel.offset,
                  x: finiteOrFallback(e.currentTarget.valueAsNumber, value.settings.panel.offset.x),
                },
              });
            }}
          ></Input>
        </InlineField>
        <InlineField grow label="View Offset Y" className={styles.inlineField}>
          <Input
            id="nwm-offset-y"
            value={value.settings.panel.offset.y}
            placeholder={'Offset Y'}
            type={'number'}
            onChange={(e) => {
              updatePanelSettings({
                offset: {
                  ...value.settings.panel.offset,
                  y: finiteOrFallback(e.currentTarget.valueAsNumber, value.settings.panel.offset.y),
                },
              });
            }}
          ></Input>
        </InlineField>
        <InlineField grow label={'Display Timestamp'}>
          <InlineSwitch
            id="nwm-show-timestamp"
            value={value.settings.panel.showTimestamp}
            onChange={(e) => {
              let wm = structuredClone(value);
              wm.settings.panel.showTimestamp = e.currentTarget.checked;
              onChange(wm);
            }}
          />
        </InlineField>
        <FormDivider title="Link Options" />
        <InlineField grow label={'Toggle all as Percentage Throughput'}>
          <InlineSwitch
            id="nwm-all-percentage"
            value={value.settings.link.showAllWithPercentage}
            onChange={(e) => {
              let wm = structuredClone(value);
              wm.settings.link.showAllWithPercentage = e.currentTarget.checked;
              onChange(wm);
            }}
          />
        </InlineField>
        <InlineField
          grow
          label={'Signed Values'}
          tooltip={
            'For readings that are not throughput, such as optical power in dBm or temperatures. Link values keep their sign (live and timeline), thresholds are applied low to high, and a side with no data shows n/a in the plain link color instead of the color of 0. Pair with Color Scale Mode = Absolute Value. Off: negative values show as 0, as for traffic. Applies to links on the default Color Scale; a scale profile has its own Signed Values switch.'
          }
        >
          <InlineSwitch
            id="nwm-signed-values"
            data-testid="nwm-signed-values"
            value={value.settings.link.signedValues ?? false}
            onChange={(e) => {
              let wm = structuredClone(value);
              wm.settings.link.signedValues = e.currentTarget.checked;
              onChange(wm);
            }}
          />
        </InlineField>
        <InlineField
          grow
          label={'Value Display Mode'}
          tooltip={
            'How each metric value is resolved across the selected dashboard time range: the most recent point, or an aggregate (average, minimum, maximum, or 95th percentile) over the whole range. ' +
            'A link’s tooltip metrics and status query can each override it in the link editor.'
          }
        >
          <Select
            inputId="nwm-value-display-mode"
            options={VALUE_DISPLAY_MODES}
            value={value.settings.link.valueMappingMode ?? 'last'}
            onChange={(selected) => {
              let wm = structuredClone(value);
              wm.settings.link.valueMappingMode = selected.value as ValueMappingMode;
              onChange(wm);
            }}
          />
        </InlineField>
        <InlineField
          grow
          label={'Missing Data Shows As'}
          tooltip={
            'How a reading that is not there is drawn: the query failed, returned no series, or the series has no real sample in the time range. ' +
            'Unknown: grey and short-dashed, "no data" on links and "?" on nodes. Down: a missing status is DOWN and a missing value takes the color of 0 (maps saved before 1.8.0). ' +
            'Lowest threshold: a missing value takes the lowest threshold color and a missing status reads up. A link or node can override it.'
          }
        >
          <Select
            aria-label="Missing Data Shows As"
            options={MISSING_DATA_MODES}
            value={panelMissingData(value.settings.missingData)}
            onChange={(selected) => {
              onChange({
                ...value,
                settings: { ...value.settings, missingData: selected.value as MissingDataMode },
              });
            }}
          />
        </InlineField>
        {value.settings.missingData === undefined && (
          // Maps saved before the option read missing data as Down while
          // their queries return data, and as Unknown when they return none
          // (drawnMissingData, #722). One click moves them to Unknown;
          // nothing changes until someone does.
          <div className={styles.savedBeforeHint} data-testid="nwm-missing-data-hint">
            <span>
              Saved before this option: a missing reading shows as Down while the queries return data, and as Unknown
              when they return none.
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onChange({ ...value, settings: { ...value.settings, missingData: 'unknown' } })}
            >
              Use Unknown
            </Button>
          </div>
        )}
        <InlineField
          grow
          label={'Timeline Slider'}
          tooltip={
            'Show a slider at the bottom of the panel to scrub through the selected time range and view link values as they were at that moment.'
          }
        >
          <InlineSwitch
            id="nwm-timeline"
            value={value.settings.link.timeline?.enabled ?? false}
            onChange={(e) => {
              let wm = structuredClone(value);
              wm.settings.link.timeline = { enabled: e.currentTarget.checked };
              onChange(wm);
            }}
          />
        </InlineField>
        <InlineField grow label={'Default Link Units'}>
          <NamedUnitPicker
            label="Default Link Units"
            onChange={(val) => {
              let wm = structuredClone(value);
              wm.settings.link.defaultUnits = val;
              onChange(wm);
            }}
            value={value.settings.link.defaultUnits ? value.settings.link.defaultUnits : 'bps'}
          />
        </InlineField>
        <InlineField
          grow
          label={'Link Value Decimal Places'}
          tooltip={
            'Number of decimal places for throughput labels and percentage values. Leave blank for automatic precision.'
          }
        >
          <Input
            id="nwm-link-decimals"
            type="number"
            min={0}
            max={10}
            placeholder="auto"
            value={value.settings.link.linkDecimals ?? ''}
            onChange={(e) => {
              let wm = structuredClone(value);
              const v = e.currentTarget.valueAsNumber;
              wm.settings.link.linkDecimals = isNaN(v) ? undefined : Math.max(0, Math.floor(v));
              onChange(wm);
            }}
          />
        </InlineField>
        <InlineField grow label={'Reset All Links to Default Units'}>
          <Button
            variant="destructive"
            size="md"
            icon="trash-alt"
            aria-label="Reset all link units"
            onClick={() => {
              if (!confirm('Are you sure you want to reset all link units?')) {
                return;
              }
              let options = structuredClone(value);
              for (let l of options.links) {
                l.units = undefined;
              }
              onChange(options);
            }}
            style={{ justifyContent: 'center' }}
          ></Button>
        </InlineField>

        <InlineLabel width="auto" style={{ marginBottom: '4px' }}>
          Base Color:
          <ColorPicker
            color={value.settings.link.stroke.color}
            onChange={(color) => {
              let options = structuredClone(value);
              options.settings.link.stroke.color = color;
              onChange(options);
            }}
          />
        </InlineLabel>
        <InlineField grow label="Link Spacing Horizontal" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Link Spacing Horizontal"
            min={0}
            max={30}
            value={value.settings.link.spacing.horizontal}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.link.spacing.horizontal = num;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField grow label="Link Spacing Vertical" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Link Spacing Vertical"
            min={0}
            max={30}
            value={value.settings.link.spacing.vertical}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.link.spacing.vertical = num;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineLabel width="auto" style={{ marginBottom: '4px' }}>
          Label Background Color:
          <ColorPicker
            color={value.settings.link.label.background}
            onChange={(color) => {
              let options = structuredClone(value);
              options.settings.link.label.background = color;
              onChange(options);
            }}
          />
        </InlineLabel>
        <InlineLabel width="auto" style={{ marginBottom: '4px' }}>
          Label Border Color:
          <ColorPicker
            color={value.settings.link.label.border}
            onChange={(color) => {
              let options = structuredClone(value);
              options.settings.link.label.border = color;
              onChange(options);
            }}
          />
        </InlineLabel>
        <InlineLabel width="auto" style={{ marginBottom: '4px' }}>
          Label Font Color:
          <ColorPicker
            color={value.settings.link.label.font}
            onChange={(color) => {
              let options = structuredClone(value);
              options.settings.link.label.font = color;
              onChange(options);
            }}
          />
        </InlineLabel>
        <FormDivider title="Link Visualization" />
        <InlineField
          grow
          label="Gradient Color"
          tooltip="Blend A-side and Z-side utilization colors along each link"
          className={styles.inlineField}
        >
          <InlineSwitch
            id="nwm-gradient-color"
            value={value.settings.link.gradientColor ?? false}
            onChange={(e) => {
              let options = structuredClone(value);
              options.settings.link.gradientColor = e.currentTarget.checked;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField
          grow
          label="Flow Animation"
          tooltip="Animate dashes along each link to indicate traffic direction"
          className={styles.inlineField}
        >
          <InlineSwitch
            id="nwm-flow-animation"
            value={value.settings.link.flowAnimation?.enabled ?? false}
            onChange={(e) => {
              let options = structuredClone(value);
              if (!options.settings.link.flowAnimation) {
                options.settings.link.flowAnimation = { enabled: false, speed: 2 };
              }
              options.settings.link.flowAnimation.enabled = e.currentTarget.checked;
              onChange(options);
            }}
          />
        </InlineField>
        {value.settings.link.flowAnimation?.enabled && (
          <InlineField
            grow
            label="Animation Speed (s)"
            tooltip="Duration in seconds for one full animation cycle"
            className={styles.inlineField}
          >
            <EditorSlider
              ariaLabelForHandle="Animation Speed (s)"
              min={0.5}
              max={10}
              value={value.settings.link.flowAnimation?.speed ?? 2}
              step={0.5}
              onChange={(num) => {
                let options = structuredClone(value);
                if (!options.settings.link.flowAnimation) {
                  options.settings.link.flowAnimation = { enabled: true, speed: 2 };
                }
                options.settings.link.flowAnimation.speed = num;
                onChange(options);
              }}
            />
          </InlineField>
        )}
        <InlineField
          grow
          label="Dynamic Stroke Width"
          tooltip="Scale link thickness with traffic utilization instead of using a fixed stroke"
          className={styles.inlineField}
        >
          <InlineSwitch
            id="nwm-dynamic-stroke"
            value={value.settings.link.dynamicStroke?.enabled ?? false}
            onChange={(e) => {
              let options = structuredClone(value);
              if (!options.settings.link.dynamicStroke) {
                options.settings.link.dynamicStroke = { enabled: false, minWidth: 1, maxWidth: 10 };
              }
              options.settings.link.dynamicStroke.enabled = e.currentTarget.checked;
              onChange(options);
            }}
          />
        </InlineField>
        {value.settings.link.dynamicStroke?.enabled && (
          <>
            <InlineField grow label="Min Stroke Width" className={styles.inlineField}>
              <EditorSlider
                ariaLabelForHandle="Min Stroke Width"
                min={1}
                max={20}
                value={value.settings.link.dynamicStroke?.minWidth ?? 1}
                step={1}
                onChange={(num) => {
                  let options = structuredClone(value);
                  options.settings.link.dynamicStroke!.minWidth = num;
                  onChange(options);
                }}
              />
            </InlineField>
            <InlineField grow label="Max Stroke Width" className={styles.inlineField}>
              <EditorSlider
                ariaLabelForHandle="Max Stroke Width"
                min={1}
                max={30}
                value={value.settings.link.dynamicStroke?.maxWidth ?? 10}
                step={1}
                onChange={(num) => {
                  let options = structuredClone(value);
                  options.settings.link.dynamicStroke!.maxWidth = num;
                  onChange(options);
                }}
              />
            </InlineField>
          </>
        )}

        <FormDivider title="Layers" />
        <InlineField
          grow
          label="Show Node Labels"
          className={styles.inlineField}
          tooltip={
            'Hide device names without deleting them. Nodes with "Show Label" already off stay hidden either way.'
          }
        >
          <InlineSwitch
            id="nwm-layer-node-labels"
            value={isLayerVisible(value, 'nodeLabels')}
            onChange={(e) => updateLayer('nodeLabels', e.currentTarget.checked)}
            data-testid="layer-nodeLabels"
          />
        </InlineField>
        <InlineField
          grow
          label="Show Value Labels"
          className={styles.inlineField}
          tooltip={
            'Hide the throughput value on each link. Independent of Hide Labels When Zoomed Out, which hides the same labels only past a zoom threshold.'
          }
        >
          <InlineSwitch
            id="nwm-layer-value-labels"
            value={isLayerVisible(value, 'valueLabels')}
            onChange={(e) => updateLayer('valueLabels', e.currentTarget.checked)}
            data-testid="layer-valueLabels"
          />
        </InlineField>
        <InlineField
          grow
          label="Show Port Labels"
          className={styles.inlineField}
          tooltip={'Hide the per-side interface names alongside each link.'}
        >
          <InlineSwitch
            id="nwm-layer-port-labels"
            value={isLayerVisible(value, 'portLabels')}
            onChange={(e) => updateLayer('portLabels', e.currentTarget.checked)}
            data-testid="layer-portLabels"
          />
        </InlineField>
        <InlineField
          grow
          label="Show Zones"
          className={styles.inlineField}
          tooltip={'Hide the boxes drawn around groups of nodes, and their labels.'}
        >
          <InlineSwitch
            id="nwm-layer-zones"
            value={isLayerVisible(value, 'zones')}
            onChange={(e) => updateLayer('zones', e.currentTarget.checked)}
            data-testid="layer-zones"
          />
        </InlineField>
        <InlineField
          grow
          label="Show Link Type Markers"
          className={styles.inlineField}
          tooltip={'Hide the letter marker on links that have a link type. Their line style and legend row stay.'}
        >
          <InlineSwitch
            id="nwm-layer-type-markers"
            value={isLayerVisible(value, 'typeMarkers')}
            onChange={(e) => updateLayer('typeMarkers', e.currentTarget.checked)}
            data-testid="layer-typeMarkers"
          />
        </InlineField>
        <FormDivider title="Grid Options" />
        <InlineFieldRow className={styles.inlineRow}>
          <InlineField grow label="Enable Node Grid Snapping" className={styles.inlineField}>
            <InlineSwitch
              id="nwm-grid"
              value={value.settings.panel.grid.enabled}
              onChange={(e) => {
                let wm = structuredClone(value);
                wm.settings.panel.grid.enabled = e.currentTarget.checked;
                wm.settings.panel.grid.guidesEnabled = false;
                onChange(wm);
              }}
            />
          </InlineField>
          {value.settings.panel.grid.enabled ? (
            <InlineField grow label="Grid Size (px)" className={styles.inlineField}>
              <EditorSlider
                ariaLabelForHandle="Grid Size (px)"
                min={2}
                max={50}
                value={value.settings.panel.grid.size}
                step={1}
                onChange={(num) => {
                  let options = structuredClone(value);
                  options.settings.panel.grid.size = num;
                  onChange(options);
                }}
              />
            </InlineField>
          ) : (
            ''
          )}
        </InlineFieldRow>
        {value.settings.panel.grid.enabled ? (
          <InlineFieldRow className={styles.inlineRow}>
            <InlineField grow label="Grid Guides" className={styles.inlineField}>
              <InlineSwitch
                id="nwm-grid-guides"
                value={value.settings.panel.grid.guidesEnabled}
                onChange={(e) => {
                  let wm = structuredClone(value);
                  wm.settings.panel.grid.guidesEnabled = e.currentTarget.checked;
                  onChange(wm);
                }}
              />
            </InlineField>
          </InlineFieldRow>
        ) : (
          ''
        )}
        <FormDivider title="Font Options" />
        <InlineField grow label="Node Font Size" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Node Font Size"
            min={2}
            max={40}
            value={value.settings.fontSizing.node}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.fontSizing.node = num;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField grow label="Link Font Size" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Link Font Size"
            min={2}
            max={40}
            value={value.settings.fontSizing.link}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.fontSizing.link = num;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField
          grow
          label="Minimum Label Size (px)"
          className={styles.inlineField}
          tooltip={
            'The size node and link labels are drawn at on screen when the map is drawn shrunk (a small panel, a large Viewbox, or zoomed out). A label that would be smaller grows toward it, with its box, as far as it can without covering another label or node or going past the map edge. Labels already this size or larger are unchanged. 0 turns it off: labels shrink with the map.'
          }
        >
          <EditorSlider
            key={minLabelSliderKey}
            ariaLabelForHandle="Minimum Label Size (px)"
            min={0}
            max={MIN_LABEL_SIZE_MAX}
            step={1}
            value={minLabelSize(value.settings.fontSizing.minOnScreen)}
            onChange={(num) => {
              onChange({
                ...value,
                settings: { ...value.settings, fontSizing: { ...value.settings.fontSizing, minOnScreen: num } },
              });
            }}
          />
        </InlineField>
        {value.settings.fontSizing.minOnScreen === undefined && (
          // Maps saved before the option have no minimum: their labels shrink
          // with the map as they always have. One click gives them the new
          // maps' minimum; nothing changes until someone does.
          <div className={styles.savedBeforeHint} data-testid="nwm-min-label-size-hint">
            <span>Saved before this option, so labels shrink with the map.</span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setMinLabelSliderKey((k) => k + 1);
                onChange({
                  ...value,
                  settings: {
                    ...value.settings,
                    fontSizing: { ...value.settings.fontSizing, minOnScreen: NEW_MAP_MIN_LABEL_SIZE },
                  },
                });
              }}
            >
              Use {NEW_MAP_MIN_LABEL_SIZE} px
            </Button>
          </div>
        )}
        <FormDivider title="Interaction & Labels" />
        <InlineField
          grow
          label="View Mode Zoom & Pan"
          className={styles.inlineField}
          tooltip={
            'Let viewers zoom with the mouse wheel and pan by dragging; double-click resets. ' +
            'On a touch screen, drag with one finger to pan, pinch to zoom, and double-tap to reset. ' +
            'When off, viewers zoom with Shift+wheel and pan with Shift+drag. ' +
            'Either way, a viewer’s zoom and pan are never saved.'
          }
        >
          <InlineSwitch
            id="nwm-view-zoom-pan"
            data-testid="nwm-view-zoom-pan"
            value={value.settings.panel.viewZoomPan ?? false}
            onChange={(e) => {
              updatePanelSettings({ viewZoomPan: e.currentTarget.checked });
            }}
          />
        </InlineField>
        <InlineField
          grow
          label="Hover Highlight"
          className={styles.inlineField}
          tooltip={'Hovering a link highlights its whole path (including VIA segments) and fades unrelated links.'}
        >
          <InlineSwitch
            id="nwm-hover-highlight"
            value={value.settings.link.hoverHighlight ?? false}
            onChange={(e) => {
              let options = structuredClone(value);
              options.settings.link.hoverHighlight = e.currentTarget.checked;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField
          grow
          label="Label Collision Avoidance"
          className={styles.inlineField}
          tooltip={'Nudge overlapping link value labels along their links so they stop covering each other.'}
        >
          <InlineSwitch
            id="nwm-label-collision"
            value={value.settings.link.labelCollision ?? false}
            onChange={(e) => {
              let options = structuredClone(value);
              options.settings.link.labelCollision = e.currentTarget.checked;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField
          grow
          label="Port Labels Outside Parallel Links"
          className={styles.inlineField}
          tooltip={
            'A link with a Link Offset draws its port labels on its offset side. A parallel pair’s port labels then never land on the other link. New maps start with it on.'
          }
        >
          <InlineSwitch
            id="nwm-port-labels-outside"
            aria-label="Port Labels Outside Parallel Links"
            value={value.settings.link.portLabelsOutside ?? false}
            onChange={(e) => {
              let options = structuredClone(value);
              if (e.currentTarget.checked) {
                options.settings.link.portLabelsOutside = true;
              } else {
                delete options.settings.link.portLabelsOutside;
              }
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField
          grow
          label="Hide Labels When Zoomed Out"
          className={styles.inlineField}
          tooltip={
            'Hide link value labels once the map is zoomed out this many scroll steps or more. 0 always shows labels.'
          }
        >
          <EditorSlider
            ariaLabelForHandle="Hide Labels When Zoomed Out"
            min={0}
            max={10}
            step={1}
            value={value.settings.link.labelHideZoom ?? 0}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.link.labelHideZoom = num;
              onChange(options);
            }}
          />
        </InlineField>
        <FormDivider title="Status Legend" />
        <InlineField
          grow
          label="Show Status Legend"
          className={styles.inlineField}
          tooltip={'A small legend explaining your status colors, positioned in panel percent coordinates.'}
        >
          <InlineSwitch
            id="nwm-status-legend"
            value={value.settings.statusLegend?.enabled ?? false}
            onChange={(e) => {
              let options = structuredClone(value);
              if (!options.settings.statusLegend) {
                options.settings.statusLegend = {
                  enabled: e.currentTarget.checked,
                  position: { x: 1, y: 1 },
                  items: [
                    { color: '#73BF69', label: 'up', id: uuidv4() },
                    { color: '#F2495C', label: 'down', id: uuidv4() },
                  ],
                };
              } else {
                options.settings.statusLegend.enabled = e.currentTarget.checked;
              }
              onChange(options);
            }}
          />
        </InlineField>
        {value.settings.statusLegend?.enabled ? (
          <React.Fragment>
            <InlineField grow label="Legend Position X (%)" className={styles.inlineField}>
              <EditorSlider
                ariaLabelForHandle="Legend Position X (%)"
                min={0}
                max={100}
                step={1}
                value={value.settings.statusLegend.position.x}
                onChange={(num) => {
                  let options = structuredClone(value);
                  options.settings.statusLegend!.position.x = num;
                  onChange(options);
                }}
              />
            </InlineField>
            <InlineField grow label="Legend Position Y (%)" className={styles.inlineField}>
              <EditorSlider
                ariaLabelForHandle="Legend Position Y (%)"
                min={0}
                max={100}
                step={1}
                value={value.settings.statusLegend.position.y}
                onChange={(num) => {
                  let options = structuredClone(value);
                  options.settings.statusLegend!.position.y = num;
                  onChange(options);
                }}
              />
            </InlineField>
            <InlineField
              grow
              label="List Link Types"
              className={styles.inlineField}
              tooltip={
                'Add a row to the legend for each link type the map uses, with its line style and marker. Links without a type add none.'
              }
            >
              <InlineSwitch
                id="nwm-status-legend-link-types"
                value={value.settings.statusLegend.linkTypes ?? false}
                onChange={(e) => {
                  let options = structuredClone(value);
                  if (e.currentTarget.checked) {
                    options.settings.statusLegend!.linkTypes = true;
                  } else {
                    delete options.settings.statusLegend!.linkTypes;
                  }
                  onChange(options);
                }}
                data-testid="status-legend-link-types-switch"
              />
            </InlineField>
            {value.settings.statusLegend.items.map((item, li) => (
              <InlineFieldRow key={item.id ?? li} className={styles.inlineRow}>
                <InlineLabel width={'auto'} style={{ marginBottom: '4px' }}>
                  Color:
                  <ColorPicker
                    color={item.color}
                    onChange={(color) => {
                      let options = structuredClone(value);
                      options.settings.statusLegend!.items[li].color = color;
                      onChange(options);
                    }}
                  />
                </InlineLabel>
                <InlineField grow label="Label">
                  <Input
                    id={`nwm-legend-item-label-${li}`}
                    value={item.label}
                    type={'text'}
                    onChange={(e) => {
                      let options = structuredClone(value);
                      options.settings.statusLegend!.items[li].label = e.currentTarget.value;
                      onChange(options);
                    }}
                  />
                </InlineField>
                <Button
                  variant="destructive"
                  icon="trash-alt"
                  size="sm"
                  aria-label="Remove legend item"
                  onClick={() => {
                    let options = structuredClone(value);
                    options.settings.statusLegend!.items.splice(li, 1);
                    onChange(options);
                  }}
                />
              </InlineFieldRow>
            ))}
            <Button
              variant="secondary"
              icon="plus"
              size="sm"
              onClick={() => {
                let options = structuredClone(value);
                options.settings.statusLegend!.items.push({ color: '#FF9830', label: 'label', id: uuidv4() });
                onChange(options);
              }}
            >
              Add Legend Item
            </Button>
          </React.Fragment>
        ) : (
          ''
        )}
        <FormDivider title="Tooltip Options" />
        <InlineLabel width={'auto'} style={{ marginBottom: '4px' }}>
          Tooltip Background Color:
          <ColorPicker
            color={value.settings.tooltip.backgroundColor}
            onChange={(color) => {
              let options = structuredClone(value);
              options.settings.tooltip.backgroundColor = color;
              onChange(options);
            }}
          />
        </InlineLabel>
        <InlineLabel width="auto" style={{ marginBottom: '4px' }}>
          Text Color:
          <ColorPicker
            color={value.settings.tooltip.textColor || resolveTooltipTextColor(value.settings.tooltip, theme)}
            onChange={(color) => {
              let options = structuredClone(value);
              options.settings.tooltip.textColor = color;
              onChange(options);
            }}
          />
        </InlineLabel>
        <InlineField grow label="Tooltip Font Size" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Tooltip Font Size"
            min={2}
            max={40}
            value={value.settings.tooltip.fontSize}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.tooltip.fontSize = num;
              onChange(options);
            }}
          />
        </InlineField>
        {/* Named after the side each colours, A first, as the tooltip's rows
            and legend are: the A side's line and swatch use outboundColor,
            the Z side's inboundColor (#571, #596). */}
        <InlineLabel width="auto" style={{ marginBottom: '4px' }}>
          A Side Graph Color:
          <ColorPicker
            color={value.settings.tooltip.outboundColor}
            onChange={(color) => {
              let options = structuredClone(value);
              options.settings.tooltip.outboundColor = color;
              onChange(options);
            }}
          />
        </InlineLabel>
        <InlineLabel width="auto" style={{ marginBottom: '4px' }}>
          Z Side Graph Color:
          <ColorPicker
            color={value.settings.tooltip.inboundColor}
            onChange={(color) => {
              let options = structuredClone(value);
              options.settings.tooltip.inboundColor = color;
              onChange(options);
            }}
          />
        </InlineLabel>
        <InlineField grow label="Scale to Include Bandwidth" className={styles.inlineField}>
          <InlineSwitch
            id="nwm-tooltip-scale-to-bandwidth"
            value={value.settings.tooltip.scaleToBandwidth}
            onChange={(e) => {
              let wm = structuredClone(value);
              wm.settings.tooltip.scaleToBandwidth = e.currentTarget.checked;
              onChange(wm);
            }}
          />
        </InlineField>
        <FormDivider title="Scale Options" />
        <InlineField grow label="Scale Title" className={styles.inlineField}>
          <Input
            id="nwm-scale-title"
            value={value.settings.scale.title}
            placeholder={'Scale Title'}
            type={'text'}
            name={'scaleTitle'}
            onChange={(e) => {
              let options = structuredClone(value);
              options.settings.scale.title = e.currentTarget.value;
              onChange(options);
            }}
          ></Input>
        </InlineField>
        <InlineField grow label="Scale Width" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Scale Width"
            min={10}
            max={200}
            value={value.settings.scale.size.width}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.scale.size.width = num;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField grow label="Scale Height" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Scale Height"
            min={0}
            max={1000}
            value={value.settings.scale.size.height}
            step={10}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.scale.size.height = num;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField grow label="Scale Position X" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Scale Position X"
            min={0}
            max={100}
            value={value.settings.scale.position.x}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.scale.position.x = num;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField grow label="Scale Position Y" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Scale Position Y"
            min={0}
            max={100}
            value={value.settings.scale.position.y}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.scale.position.y = num;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField grow label="Title Font Size" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Title Font Size"
            min={2}
            max={40}
            value={value.settings.scale.fontSizing.title}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.scale.fontSizing.title = num;
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField grow label="Threshold Font Size" className={styles.inlineField}>
          <EditorSlider
            ariaLabelForHandle="Threshold Font Size"
            min={2}
            max={40}
            value={value.settings.scale.fontSizing.threshold}
            step={1}
            onChange={(num) => {
              let options = structuredClone(value);
              options.settings.scale.fontSizing.threshold = num;
              onChange(options);
            }}
          />
        </InlineField>
        {/* Legibility overrides (#278): explicit font color and an optional
            background box, so the scale stays readable over background images
            or light map content. Unset = previous automatic behavior. */}
        <InlineLabel width={'auto'} style={{ marginBottom: '4px' }}>
          Scale Font Color:
          {/* The swatch stays at the right edge, like the other swatches. It
              comes first in the markup so the label still names it (and a
              click on the label opens it, not Reset to Auto). */}
          <span className={styles.swatchWithState}>
            <ColorPicker
              // Unset is Auto: show the color the scale actually draws with.
              color={value.settings.scale.fontColor || autoScaleFontColor(value)}
              onChange={(color) => {
                let options = structuredClone(value);
                options.settings.scale.fontColor = color;
                onChange(options);
              }}
            />
            {value.settings.scale.fontColor ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  let options = structuredClone(value);
                  options.settings.scale.fontColor = undefined;
                  onChange(options);
                }}
              >
                Reset to Auto
              </Button>
            ) : (
              <span className={styles.autoState}>Auto</span>
            )}
          </span>
        </InlineLabel>
        <InlineLabel width={'auto'} style={{ marginBottom: '4px' }}>
          Scale Background:
          <ColorPicker
            color={value.settings.scale.backgroundColor || 'rgba(0, 0, 0, 0)'}
            onChange={(color) => {
              let options = structuredClone(value);
              options.settings.scale.backgroundColor = color;
              onChange(options);
            }}
          />
          {value.settings.scale.backgroundColor ? (
            <Button
              variant="secondary"
              size="sm"
              style={{ marginLeft: '8px' }}
              onClick={() => {
                let options = structuredClone(value);
                options.settings.scale.backgroundColor = undefined;
                onChange(options);
              }}
            >
              None
            </Button>
          ) : (
            ''
          )}
        </InlineLabel>
        <FormDivider title="Animation" />
        {/* Animation foundation (#264): master switch and safety gates for
            traffic-flow particles (#273) and future animation features.
            Everything defaults to off/conservative. */}
        <InlineField
          grow
          label="Enable Traffic Animation"
          className={styles.inlineField}
          tooltip="Animated dots along links showing metric-derived direction and intensity. Individual links can also opt in or out in the link editor. Viewers whose system asks for reduced motion see no movement."
        >
          <InlineSwitch
            id="nwm-animation-enabled"
            data-testid="nwm-animation-enabled"
            value={value.settings.animation?.enabled ?? false}
            onChange={(e) => {
              let options = structuredClone(value);
              options.settings.animation = {
                ...(options.settings.animation ?? {}),
                enabled: e.currentTarget.checked,
              };
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField grow label="Pause In Edit Mode" className={styles.inlineField}>
          <InlineSwitch
            id="nwm-animation-pause-in-edit"
            value={value.settings.animation?.pauseInEditMode ?? true}
            onChange={(e) => {
              let options = structuredClone(value);
              options.settings.animation = {
                enabled: options.settings.animation?.enabled ?? false,
                ...(options.settings.animation ?? {}),
                pauseInEditMode: e.currentTarget.checked,
              };
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField
          grow
          label="Show Animation Legend"
          className={styles.inlineField}
          tooltip="Legend explaining the animation glyphs, on a panel with animation on. While animation is paused for reduced motion or the timeline, it shows only the ✕ row."
        >
          <InlineSwitch
            id="nwm-animation-legend"
            value={value.settings.animation?.showLegend ?? true}
            onChange={(e) => {
              let options = structuredClone(value);
              options.settings.animation = {
                enabled: options.settings.animation?.enabled ?? false,
                ...(options.settings.animation ?? {}),
                showLegend: e.currentTarget.checked,
              };
              onChange(options);
            }}
          />
        </InlineField>
        <InlineField grow label="Max Animated Links" className={styles.inlineField}>
          <Input
            id="nwm-max-animated-links"
            value={value.settings.animation?.maxAnimatedLinks ?? 100}
            type={'number'}
            min={0}
            onChange={(e) => {
              let options = structuredClone(value);
              options.settings.animation = {
                enabled: options.settings.animation?.enabled ?? false,
                ...(options.settings.animation ?? {}),
                maxAnimatedLinks: Math.max(
                  0,
                  finiteOrFallback(e.currentTarget.valueAsNumber, options.settings.animation?.maxAnimatedLinks ?? 100)
                ),
              };
              onChange(options);
            }}
          />
        </InlineField>
      </React.Fragment>
    );
  } else {
    return <React.Fragment />;
  }
};

const getStyles = (theme: GrafanaTheme2) => {
  return {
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
    swatchWithState: css`
      display: inline-flex;
      flex-direction: row-reverse;
      align-items: center;
      gap: ${theme.spacing(1)};
    `,
    autoState: css`
      color: ${theme.colors.text.secondary};
      font-weight: ${theme.typography.fontWeightRegular};
    `,
    // The note under an option a saved map predates (#568, #545): its text
    // takes the row and its button goes under it, with 12 px each side
    // (#722); beside the button the text wrapped to three short lines.
    savedBeforeHint: css`
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: ${theme.spacing(0.5, 1)};
      margin: ${theme.spacing(0, 0, 1, 0)};
      font-size: ${theme.typography.bodySmall.fontSize};
      color: ${theme.colors.text.secondary};
      & > span {
        flex: 1 1 100%;
      }
      & > button {
        padding-left: ${theme.spacing(1.5)};
        padding-right: ${theme.spacing(1.5)};
      }
    `,
    // A field whose value is long (an image address) goes under its label,
    // full width, so the address is not cut at 126 px (#722). Important over
    // fitOptionsPane's 140 px rule for inputs, whose selector is longer.
    fullWidthControl: css`
      & > label + div {
        flex-basis: 100% !important;
      }
    `,
  };
};
