import React, { useEffect, useRef, useState } from 'react';
import { css } from '@emotion/css';
import {
  Button,
  ConfirmModal,
  ControlledCollapse,
  Field,
  IconButton,
  Input,
  RadioButtonGroup,
  Switch,
  Tooltip,
  useStyles2,
} from '@grafana/ui';
import { GrafanaTheme2, SelectableValue, StandardEditorProps } from '@grafana/data';
import { v4 as uuidv4 } from 'uuid';
import { Link, ScaleProfile, Weathermap } from 'types';
import { savedScaleProfiles, sortThresholds, unitSymbol } from 'utils';
import { ThresholdListEditor } from './ThresholdListEditor';
import { NamedUnitPicker } from './NamedUnitPicker';

interface Settings {
  placeholder: string;
}

interface Props extends StandardEditorProps<Weathermap, Settings> {}

const MODE_OPTIONS: Array<SelectableValue<'percent' | 'value'>> = [
  { label: 'Percentage', value: 'percent' },
  { label: 'Absolute Value', value: 'value' },
];

// Optional fields at their "absent" meaning are removed rather than saved, so
// a profile holds only what differs from the defaults.
const tidy = (p: ScaleProfile): ScaleProfile => {
  const out: ScaleProfile = { ...p };
  if (!out.unit) {
    delete out.unit;
  }
  if (out.signedValues !== true) {
    delete out.signedValues;
  }
  const legend = { ...(out.legend && typeof out.legend === 'object' ? out.legend : {}) };
  if (!legend.title) {
    delete legend.title;
  }
  if (legend.show !== false) {
    delete legend.show;
  }
  if (Object.keys(legend).length === 0) {
    delete out.legend;
  } else {
    out.legend = legend;
  }
  return out;
};

const linksUsing = (links: Link[], id: string) => links.filter((l) => l?.scaleProfile === id);

// The line under a collapsed profile's name, so a closed list still tells
// the profiles apart: how many links use it, then what it is.
const usageText = (users: number): string => (users === 0 ? 'No links' : `${users} link${users === 1 ? '' : 's'}`);
const modeText = (p: ScaleProfile): string => {
  if (p.mode !== 'value') {
    return 'Percentage';
  }
  return typeof p.unit === 'string' && p.unit !== '' ? `Absolute Value in ${unitSymbol(p.unit)}` : 'Absolute Value';
};
const kindText = (p: ScaleProfile): string =>
  [
    modeText(p),
    p.signedValues === true ? 'signed' : undefined,
    p.legend && typeof p.legend === 'object' && p.legend.show === false ? 'not in legend' : undefined,
  ]
    .filter(Boolean)
    .join(', ');

const HELP =
  'For links that are not traffic, such as optical power in dBm, or that need their own thresholds. Links use the Color Scale above unless you pick a profile under Links → Color Scale.';

// Scale profiles (#469): extra named color scales for links that are not
// traffic (optical power, temperatures) or need their own thresholds. The
// default scale stays in the Color Scale section above; a link picks a
// profile in the link editor.
export const ScaleProfilesForm = (props: Props) => {
  const { value, onChange } = props;
  const styles = useStyles2(getStyles);
  const profiles = savedScaleProfiles(value);
  // The profile added or duplicated last opens, so it can be named at once.
  const [opened, setOpened] = useState<string | null>(null);
  // A profile links use, waiting for the delete to be confirmed.
  const [pendingDelete, setPendingDelete] = useState<ScaleProfile | null>(null);
  // Where keyboard focus goes once the list has re-rendered: after a delete,
  // the next profile's header (or Add Scale Profile after the last one);
  // after a cancelled delete, the Delete button again. Without it, focus is
  // left on the page body when the deleted controls or the dialog go away.
  const rootRef = useRef<HTMLDivElement>(null);
  const focusTarget = useRef<(() => HTMLElement | null | undefined) | null>(null);
  useEffect(() => {
    const find = focusTarget.current;
    const el = pendingDelete === null && find ? find() : null;
    if (el) {
      focusTarget.current = null;
      el.focus();
    }
  });
  // The element carrying `attribute` (set to `id`, when given) in this
  // editor. Compared by value, so any saved id is safe in it.
  const marked = (attribute: string, id?: string) => () =>
    Array.from(rootRef.current?.querySelectorAll<HTMLElement>(`[${attribute}]`) ?? []).find(
      (el) => id === undefined || el.getAttribute(attribute) === id
    );
  // A profile's group header control. Up to Grafana 12 the whole header is a
  // button; from 13 the label sits beside an expand IconButton.
  const headerButton = (id: string) => () => {
    let el = marked('data-scale-profile-header', id)()?.parentElement ?? null;
    while (el && el !== rootRef.current) {
      const button = el.tagName === 'BUTTON' ? el : el.querySelector<HTMLElement>('button');
      if (button) {
        return button;
      }
      el = el.parentElement;
    }
    return null;
  };
  const focusAfterDelete = (p: ScaleProfile) => {
    const next = profiles[profiles.findIndex((q) => q.id === p.id) + 1];
    focusTarget.current = next ? headerButton(next.id) : marked('data-scale-profile-add');
  };

  const save = (next: ScaleProfile[], links: Link[] = value.links) => {
    const wm: Weathermap = { ...value, links };
    if (next.length > 0) {
      wm.scaleProfiles = next;
    } else {
      // The last one gone: the map goes back to its shape before profiles.
      // Set to undefined, not deleted: Grafana merges the new options into
      // the old ones, where a key that is left out keeps its old value.
      // JSON drops an undefined key, so the saved map has none.
      wm.scaleProfiles = undefined;
    }
    onChange(wm);
  };

  const update = (id: string, patch: Partial<ScaleProfile>) =>
    save(profiles.map((p) => (p.id === id ? tidy({ ...p, ...patch }) : p)));

  const uniqueName = (base: string) => {
    const names = new Set(profiles.map((p) => p.name));
    if (!names.has(base)) {
      return base;
    }
    let n = 2;
    while (names.has(`${base} ${n}`)) {
      n++;
    }
    return `${base} ${n}`;
  };

  const add = (profile: Omit<ScaleProfile, 'id'>) => {
    const id = uuidv4();
    setOpened(id);
    save([...profiles, tidy({ id, ...profile })]);
  };

  const addNew = () => {
    let n = profiles.length + 1;
    while (profiles.some((p) => p.name === `Scale profile ${n}`)) {
      n++;
    }
    add({ name: `Scale profile ${n}`, mode: 'value', thresholds: [{ percent: 0, color: '#73BF69' }] });
  };

  const duplicateDefault = () => {
    const settings = value.settings;
    add({
      name: uniqueName(`${settings.scale?.title || 'Default'} copy`),
      mode: settings.colorScaleMode === 'value' ? 'value' : 'percent',
      unit: settings.scale?.scaleUnit,
      signedValues: settings.link?.signedValues === true,
      // A profile always applies its thresholds low to high.
      thresholds: sortThresholds(value.scale),
    });
  };

  const duplicate = (p: ScaleProfile) => {
    const { id: _id, ...rest } = structuredClone(p);
    add({ ...rest, name: uniqueName(`${p.name} copy`) });
  };

  const deleteMessage = (p: ScaleProfile) => {
    const users = linksUsing(value.links, p.id).length;
    return `Delete "${p.name}"? ${users} link${users === 1 ? '' : 's'} go${users === 1 ? 'es' : ''} back to the Default scale.`;
  };

  // Links on the profile go back to the default: the key is removed, so no
  // dangling id is saved.
  const removeNow = (p: ScaleProfile) => {
    const links =
      linksUsing(value.links, p.id).length > 0
        ? value.links.map((l) => {
            if (l?.scaleProfile !== p.id) {
              return l;
            }
            const { scaleProfile: _removed, ...rest } = l;
            return rest as Link;
          })
        : value.links;
    focusAfterDelete(p);
    save(
      profiles.filter((q) => q.id !== p.id),
      links
    );
  };

  // A profile no link uses goes at once; one in use asks first.
  const remove = (p: ScaleProfile) => {
    if (linksUsing(value.links, p.id).length > 0) {
      setPendingDelete(p);
    } else {
      removeNow(p);
    }
  };

  return (
    <div ref={rootRef}>
      <h6
        style={{
          padding: '10px 0px 5px 0px',
          marginTop: '10px',
          borderTop: '1px solid var(--in-content-button-background)',
        }}
      >
        Scale Profiles
      </h6>
      <p className={styles.help}>
        Extra color scales that links can use.{' '}
        <Tooltip content={HELP}>
          <IconButton name="info-circle" aria-label="About scale profiles" className={styles.info} />
        </Tooltip>
      </p>
      {profiles.map((p) => {
        const mode = p.mode === 'value' ? 'value' : 'percent';
        const legend = p.legend && typeof p.legend === 'object' ? p.legend : {};
        const name = typeof p.name === 'string' ? p.name : '';
        const duplicateName = profiles.some((q) => q.id !== p.id && q.name === name);
        const users = linksUsing(value.links, p.id).length;
        const idPrefix = `nwm-scale-profile-${p.id}`;
        return (
          <ControlledCollapse
            key={p.id}
            label={
              <span className={styles.header} data-scale-profile-header={p.id}>
                <span className={styles.headerName}>{name || 'Unnamed profile'}</span>{' '}
                <span className={styles.summary}>
                  <span className={styles.usage}>{usageText(users)}</span> <span>{kindText(p)}</span>
                </span>
              </span>
            }
            isOpen={opened === p.id}
          >
            {/* One label style for the whole group: each label sits above its
                control, as in Grafana's options pane, so every control has
                the group's full width. */}
            <div data-testid={`scale-profile-${p.id}`}>
              <Field label="Name" className={styles.field}>
                <Input
                  id={`${idPrefix}-name`}
                  value={name}
                  onChange={(e) => update(p.id, { name: e.currentTarget.value })}
                  placeholder="e.g. Optical Rx"
                />
              </Field>
              {duplicateName && (
                <div className={styles.warning} role="status">
                  Another profile has this name. Rename one so they are easy to tell apart in the link editor.
                </div>
              )}
              <Field label="Legend Title" className={styles.field}>
                <Input
                  id={`${idPrefix}-legend-title`}
                  value={legend.title ?? ''}
                  onChange={(e) => update(p.id, { legend: { ...legend, title: e.currentTarget.value } })}
                  placeholder={name || 'Profile name'}
                />
              </Field>
              <Field
                label="Show in Legend"
                description={
                  value.settings?.scale?.showLegend === false
                    ? 'Not drawn while Show Scale Legend, in Color Scale above, is off.'
                    : 'A legend block below the default one, while a link uses this profile.'
                }
                className={styles.field}
              >
                <Switch
                  id={`${idPrefix}-show-legend`}
                  value={legend.show !== false}
                  onChange={(e) => update(p.id, { legend: { ...legend, show: e.currentTarget.checked } })}
                />
              </Field>
              <Field label="Scale Mode" className={styles.field}>
                <div>
                  <RadioButtonGroup
                    id={`${idPrefix}-mode`}
                    options={MODE_OPTIONS}
                    value={mode}
                    onChange={(m: 'percent' | 'value') => update(p.id, { mode: m })}
                    size="sm"
                  />
                </div>
              </Field>
              {/* In a field of its own: a bare control in Grafana 13's options
                  pane is given the editor item's id, which the default scale's
                  unit picker already has. */}
              {mode === 'value' && (
                <Field
                  label="Scale Unit"
                  description="Legend labels, and the link labels of links without their own Link Units."
                  className={styles.field}
                >
                  <NamedUnitPicker label="Scale Unit" value={p.unit} onChange={(unit) => update(p.id, { unit })} />
                </Field>
              )}
              <Field
                label="Signed Values"
                description="Values keep their sign; a side with no data shows n/a in the plain link color."
                className={styles.field}
              >
                <Switch
                  id={`${idPrefix}-signed`}
                  value={p.signedValues === true}
                  onChange={(e) => update(p.id, { signedValues: e.currentTarget.checked })}
                />
              </Field>
              <Field label="Thresholds" className={styles.field}>
                <div>
                  <ThresholdListEditor
                    key={p.id}
                    thresholds={sortThresholds(p.thresholds)}
                    mode={mode}
                    idPrefix={`${idPrefix}-threshold`}
                    ariaLabel={(t) => `${name} threshold ${t.percent}`}
                    onChange={(thresholds) => update(p.id, { thresholds })}
                    buttonSize="sm"
                    clearTitle={name ? `Clear ${name} scale` : undefined}
                  />
                </div>
              </Field>
              {/* Delete sits apart from the other actions, on the right. */}
              <div className={styles.groupActions}>
                <Button variant="secondary" icon="copy" size="sm" onClick={() => duplicate(p)}>
                  Duplicate
                </Button>
                <Button
                  variant="destructive"
                  fill="outline"
                  icon="trash-alt"
                  size="sm"
                  onClick={() => remove(p)}
                  data-scale-profile-delete={p.id}
                >
                  Delete
                </Button>
              </div>
            </div>
          </ControlledCollapse>
        );
      })}
      <ConfirmModal
        isOpen={pendingDelete !== null}
        title="Delete scale profile"
        body={pendingDelete ? deleteMessage(pendingDelete) : ''}
        confirmText="Delete"
        onConfirm={() => {
          if (pendingDelete) {
            removeNow(pendingDelete);
          }
          setPendingDelete(null);
        }}
        onDismiss={() => {
          if (pendingDelete) {
            focusTarget.current = marked('data-scale-profile-delete', pendingDelete.id);
          }
          setPendingDelete(null);
        }}
      />
      <div className={styles.actions}>
        <Button variant="secondary" icon="plus" size="md" onClick={addNew} data-scale-profile-add>
          Add Scale Profile
        </Button>
        <Button
          variant="secondary"
          icon="copy"
          size="md"
          onClick={duplicateDefault}
          tooltip="A new profile with the Color Scale above as its starting point."
        >
          Duplicate Default
        </Button>
      </div>
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => {
  return {
    help: css`
      font-size: ${theme.typography.bodySmall.fontSize};
      color: ${theme.colors.text.secondary};
      margin: ${theme.spacing(0, 0, 1)};
    `,
    // A 24 px target around the 16 px icon, kept out of the line height.
    info: css`
      width: ${theme.spacing(3)};
      height: ${theme.spacing(3)};
      margin: ${theme.spacing(-0.5, 0)};
      vertical-align: middle;
      cursor: help;
    `,
    header: css`
      display: flex;
      flex-direction: column;
      min-width: 0;
    `,
    headerName: css`
      overflow-wrap: anywhere;
    `,
    summary: css`
      display: flex;
      flex-wrap: wrap;
      column-gap: ${theme.spacing(1)};
      font-size: ${theme.typography.bodySmall.fontSize};
      font-weight: ${theme.typography.fontWeightRegular};
      color: ${theme.colors.text.secondary};
    `,
    usage: css`
      color: ${theme.colors.text.primary};
      font-weight: ${theme.typography.fontWeightMedium};
    `,
    field: css`
      margin-bottom: ${theme.spacing(1.5)};
    `,
    warning: css`
      font-size: ${theme.typography.bodySmall.fontSize};
      color: ${theme.colors.warning.text};
      margin: ${theme.spacing(-1, 0, 1.5)};
    `,
    groupActions: css`
      display: flex;
      justify-content: space-between;
      gap: ${theme.spacing(1)};
      margin: ${theme.spacing(1, 0)};
    `,
    actions: css`
      display: flex;
      flex-wrap: wrap;
      gap: ${theme.spacing(1)};
      margin: ${theme.spacing(1, 0)};
    `,
  };
};
