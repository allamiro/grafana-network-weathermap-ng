import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { colorManipulator, createTheme, StandardEditorProps, ThemeContext } from '@grafana/data';
import { WeathermapBuilder } from './WeathermapBuilder';
import { Weathermap } from 'types';
import { CURRENT_VERSION, handleVersionedStateUpdates } from 'utils';
import { getData, legacyWeathermap, theme } from 'testData';
import { deepFreeze } from '../test/deepFreeze';
import { confirmDelete } from '../test/confirmDelete';

const renderBuilder = (value: Weathermap | undefined) => {
  const onChange = jest.fn();
  const props = {
    value,
    onChange,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  render(<WeathermapBuilder {...props} />);
  return onChange;
};

// Regression test for #162: opening the panel editor on a dashboard saved
// before options schema v14 crashed in PanelForm because the child forms
// rendered the raw options (missing settings.tooltip / settings.scale) before
// the migrated value from onChange made it back through props.
test('renders the editor for pre-v14 weathermaps without crashing (#162)', () => {
  const onChange = renderBuilder(JSON.parse(JSON.stringify(legacyWeathermap)));

  // These sections read settings.tooltip.* and settings.scale.* directly.
  expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
  expect(screen.getByText('Scale Title')).toBeInTheDocument();

  expect(onChange).toHaveBeenCalledTimes(1);
  const migrated = onChange.mock.calls[0][0];
  expect(migrated.version).toBe(CURRENT_VERSION);
  expect(migrated.settings.tooltip).toBeDefined();
  expect(migrated.settings.scale).toBeDefined();
});

test('node and link pickers have explicit unique input ids (#167)', () => {
  renderBuilder(JSON.parse(JSON.stringify(legacyWeathermap)));

  // Without explicit ids, Grafana 13's options-pane Field context assigns
  // every bare control the options-item id, producing duplicate ids.
  expect(document.getElementById('nwm-node-picker')).toBeInTheDocument();
  expect(document.getElementById('nwm-link-picker')).toBeInTheDocument();
});

test('initializes and renders the default weathermap when no value is saved', () => {
  const onChange = renderBuilder(undefined);

  expect(onChange).toHaveBeenCalledTimes(1);
  const initialized = onChange.mock.calls[0][0];
  expect(initialized.version).toBe(CURRENT_VERSION);
  expect(initialized.nodes).toHaveLength(2);
  // Previously the builder rendered nothing on the first pass; now the forms
  // render immediately with the initialized value.
  expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
});

// #224: the editor must also repair current-version maps with missing nested
// settings — child forms read settings.tooltip/settings.scale directly.
test('renders the editor for a current-version map with missing settings (#224)', () => {
  const wm = JSON.parse(JSON.stringify(legacyWeathermap));
  wm.version = CURRENT_VERSION;
  delete wm.settings.tooltip;
  delete wm.settings.scale;
  const onChange = renderBuilder(wm);

  expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
  expect(screen.getByText('Scale Title')).toBeInTheDocument();
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange.mock.calls[0][0].settings.tooltip).toBeDefined();
  expect(onChange.mock.calls[0][0].settings.scale).toBeDefined();
});

// #199: migration/defaulting must not mutate props.value and must not fire
// onChange during the render phase — only from an effect after commit.
describe('render purity (#199)', () => {
  test('migration does not mutate props.value', () => {
    const value = JSON.parse(JSON.stringify(legacyWeathermap));
    const snapshot = JSON.parse(JSON.stringify(value));

    const onChange = renderBuilder(value);

    expect(value).toEqual(snapshot);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).not.toBe(value);
  });

  test('migration persists via an effect, not during render', () => {
    // A parent that stores the value in state: onChange fired during the
    // render phase would make React log "Cannot update a component while
    // rendering a different component", and an unguarded effect would loop
    // into "Maximum update depth exceeded".
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const Parent = () => {
      const [wm, setWm] = React.useState<Weathermap>(() => JSON.parse(JSON.stringify(legacyWeathermap)));
      const props = {
        value: wm,
        onChange: setWm,
        context: { data: [] },
        item: { settings: { placeholder: '' } },
      } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
      return <WeathermapBuilder {...props} />;
    };

    render(<Parent />);

    const renderPhaseErrors = errorSpy.mock.calls.filter(
      (c) => String(c[0]).includes('Cannot update a component') || String(c[0]).includes('Maximum update depth')
    );
    errorSpy.mockRestore();
    expect(renderPhaseErrors).toEqual([]);
    // The editor settles on the migrated value.
    expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
  });

  // #199 (fa842f1): a map that is already current needs no migration, so the
  // editor must not write anything back. An unconditional persist effect
  // would dirty the dashboard every time the editor opens.
  test('opening the editor on a current-version map writes nothing', () => {
    const onChange = renderBuilder(handleVersionedStateUpdates(getData(theme), theme));

    expect(onChange).not.toHaveBeenCalled();
  });

  // The snapshot test above only notices a write that changes a value. A
  // frozen input makes ANY write throw, including one that writes the same
  // value back, and the persisted map must be a new object.
  test('migrating a deep-frozen pre-v14 map persists a new, migrated weathermap', () => {
    const value = deepFreeze(JSON.parse(JSON.stringify(legacyWeathermap)) as Weathermap);
    const onChange = renderBuilder(value);

    expect(onChange).toHaveBeenCalledTimes(1);
    const migrated: Weathermap = onChange.mock.calls[0][0];
    expect(migrated).not.toBe(value);
    expect(migrated.version).toBe(CURRENT_VERSION);
    expect(migrated.settings.tooltip).toBeDefined();
    expect(value.version).toBeUndefined();
  });

  test('a deep-frozen current-version map renders every form and writes nothing', () => {
    const onChange = renderBuilder(deepFreeze(handleVersionedStateUpdates(getData(theme), theme)));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Tooltip Font Size')).toBeInTheDocument();
    expect(screen.getByText('Scale Title')).toBeInTheDocument();
  });
});

// The Grafana 13 "Status Color Target radio loses selection" bug was caused
// by duplicate element ids across the options pane (#167). Guard the whole
// editor: no two rendered elements may share an id, and radio inputs must
// all carry one.
test('editor renders no duplicate element ids (#167)', async () => {
  renderBuilder(getData(theme));

  // Expand the sections that mount id-carrying controls lazily.
  const picker = screen.getAllByRole('combobox')[0];
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));
  fireEvent.click(screen.getByText('Status'));
  fireEvent.click(screen.getByText('Advanced'));

  const ids = Array.from(document.querySelectorAll('[id]'))
    .map((el) => el.id)
    .filter((id) => id.length > 0);
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  expect(duplicates).toEqual([]);

  for (const radio of screen.getAllByRole('radio')) {
    expect(radio.id).not.toBe('');
  }
});

// T1: a new map's default tooltip text was always white, on a background taken
// from the current theme, so a map created in the light theme got white text
// on a near-white tooltip.
describe('default tooltip colors for a new map (T1)', () => {
  const newMapIn = (mode: 'light' | 'dark') => {
    const onChange = jest.fn();
    const props = {
      value: undefined,
      onChange,
      context: { data: [] },
      item: { settings: { placeholder: '' } },
    } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
    render(
      <ThemeContext.Provider value={createTheme({ colors: { mode } })}>
        <WeathermapBuilder {...props} />
      </ThemeContext.Provider>
    );
    return onChange.mock.calls[0][0] as Weathermap;
  };

  test.each(['light', 'dark'] as const)('text is readable on the background in the %s theme', (mode) => {
    const { textColor, backgroundColor } = newMapIn(mode).settings.tooltip;
    // asHexString also reads named colors such as 'white'.
    const ratio = colorManipulator.getContrastRatio(colorManipulator.asHexString(textColor!), backgroundColor);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test('a new map in the light theme gets dark text', () => {
    const t = createTheme({ colors: { mode: 'light' } });
    const { textColor, backgroundColor } = newMapIn('light').settings.tooltip;
    expect(backgroundColor).toBe(t.colors.background.canvas);
    expect(colorManipulator.getLuminance(colorManipulator.asHexString(textColor!))).toBeLessThan(0.2);
  });

  test('a new map in the dark theme keeps white text (control)', () => {
    const { textColor } = newMapIn('dark').settings.tooltip;
    expect(colorManipulator.asHexString(textColor!).toLowerCase()).toBe('#ffffff');
  });

  test('a saved map keeps its saved tooltip colors in the light theme (no migration)', () => {
    const saved = handleVersionedStateUpdates(getData(theme), theme);
    saved.settings.tooltip.textColor = 'white';
    saved.settings.tooltip.backgroundColor = '#F4F5F5';
    const onChange = jest.fn();
    const props = {
      value: saved,
      onChange,
      context: { data: [] },
      item: { settings: { placeholder: '' } },
    } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
    render(
      <ThemeContext.Provider value={createTheme({ colors: { mode: 'light' } })}>
        <WeathermapBuilder {...props} />
      </ThemeContext.Provider>
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(saved.settings.tooltip.textColor).toBe('white');
  });
});

// UX review: after Clear All under Nodes, the link picker kept showing the
// deleted "Node A <> Node B", which read as if the delete had not happened.
test('clearing every node also empties the link picker', async () => {
  const Stateful = () => {
    const [wm, setWm] = React.useState<Weathermap>(handleVersionedStateUpdates(getData(theme), theme));
    const props = {
      value: wm,
      onChange: setWm,
      context: { data: [] },
      item: { settings: { placeholder: '' } },
    } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
    return <WeathermapBuilder {...props} />;
  };
  render(<Stateful />);

  fireEvent.keyDown(document.getElementById('nwm-link-picker')!, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A <> Node B'));
  expect(screen.getByText('Node A <> Node B')).toBeInTheDocument();

  // The first Clear All is the node list's.
  fireEvent.click(screen.getAllByRole('button', { name: /Clear All/ })[0]);
  await confirmDelete();

  expect(screen.queryByText('Node A <> Node B')).not.toBeInTheDocument();
  expect(screen.getByText('Select a link')).toBeInTheDocument();
});
