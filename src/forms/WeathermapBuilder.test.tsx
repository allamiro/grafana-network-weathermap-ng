import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { colorManipulator, createTheme, StandardEditorProps, ThemeContext } from '@grafana/data';
import { WeathermapBuilder } from './WeathermapBuilder';
import { Weathermap } from 'types';
import { CURRENT_VERSION, getSolidFromAlphaColor, handleVersionedStateUpdates } from 'utils';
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

// UX review: a new map's color scale was empty, so its legend showed a title
// with no bands. A new map now starts with the demos' five steps; a saved
// map keeps the scale it has.
describe('first-run defaults', () => {
  test('a new map starts with the five-step scale (0/40/60/80/95)', () => {
    const onChange = renderBuilder(undefined);
    expect(onChange.mock.calls[0][0].scale).toEqual([
      { percent: 0, color: '#73BF69' },
      { percent: 40, color: '#FADE2A' },
      { percent: 60, color: '#FF9830' },
      { percent: 80, color: '#F2495C' },
      { percent: 95, color: '#C4162A' },
    ]);
  });

  // UX review (Q8): new links were drawn in secondary.main, about 1.2:1
  // against the map, and the legend took about 250 px of a default panel.
  test.each(['dark', 'light'] as const)(
    'in the %s theme, a new map draws its links at 3:1 or more against the background',
    (mode) => {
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
      const wm: Weathermap = onChange.mock.calls[0][0];
      // The map draws the link color over its background (getSolidFromAlphaColor).
      const drawn = getSolidFromAlphaColor(wm.settings.link.stroke.color, wm.settings.panel.backgroundColor);
      expect(colorManipulator.getContrastRatio(drawn, wm.settings.panel.backgroundColor)).toBeGreaterThanOrEqual(3);
    }
  );

  test('a new map has a compact legend', () => {
    const { size, fontSizing } = renderBuilder(undefined).mock.calls[0][0].settings.scale;
    expect(size).toEqual({ width: 30, height: 120 });
    // On Grafana's type scale: body (14) and small (12) text.
    expect(fontSizing).toEqual({ title: 14, threshold: 12 });
  });

  test('a saved map keeps its link color and legend size (control)', () => {
    const saved = handleVersionedStateUpdates(getData(theme), theme);
    saved.settings.link.stroke.color = 'rgba(204, 204, 220, 0.10)';
    saved.settings.scale.size = { width: 50, height: 200 };
    const onChange = renderBuilder(saved);
    expect(onChange).not.toHaveBeenCalled();
    expect(saved.settings.link.stroke.color).toBe('rgba(204, 204, 220, 0.10)');
    expect(saved.settings.scale.size).toEqual({ width: 50, height: 200 });
  });

  test('a saved map with no scale keeps it empty, and nothing is written (control)', () => {
    const saved = handleVersionedStateUpdates(getData(theme), theme);
    saved.scale = [];
    const onChange = renderBuilder(saved);
    expect(onChange).not.toHaveBeenCalled();
    expect(saved.scale).toEqual([]);
    expect(document.querySelectorAll('[id^="nwm-scale-threshold-"]')).toHaveLength(0);
  });

  // The node editor's selection reaches the link editor.
  test('on a new map, Add Node then Add Link joins the new node to the next one, and a picked node starts the next link', async () => {
    const Stateful = () => {
      const [wm, setWm] = React.useState<Weathermap | undefined>(undefined);
      const props = {
        value: wm,
        onChange: setWm,
        context: { data: [] },
        item: { settings: { placeholder: '' } },
      } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
      return (
        <>
          <WeathermapBuilder {...props} />
          <output data-testid="links">
            {JSON.stringify((wm?.links ?? []).map((l) => l.nodes.map((n) => n.label)))}
          </output>
        </>
      );
    };
    render(<Stateful />);
    const links = () => JSON.parse(screen.getByTestId('links').textContent!);

    // Node 3 right of Node B; Node 4 also beside Node B, below and to the left.
    fireEvent.click(screen.getByText('Add Node'));
    fireEvent.click(screen.getByText('Add Node')); // Node 4, now selected
    fireEvent.click(screen.getByRole('button', { name: /Add Link/ }));
    // Node 4's nearest node is the one it was placed from.
    expect(links()).toEqual([
      ['Node A', 'Node B'],
      ['Node 4', 'Node B'],
    ]);

    fireEvent.keyDown(document.getElementById('nwm-node-picker')!, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByText('Node A'));
    fireEvent.click(screen.getByRole('button', { name: /Add Link/ }));
    // Node A's nearest node it is not linked to yet.
    expect(links()[2]).toEqual(['Node A', 'Node 4']);
    // It drives the whole editor (every section re-renders on each click), so
    // it gets the editor sweeps' time limit, not Jest's 5 s.
  }, 30000);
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
