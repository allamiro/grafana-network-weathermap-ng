import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { colorManipulator, createTheme, StandardEditorProps, ThemeContext } from '@grafana/data';
import { WeathermapBuilder } from './WeathermapBuilder';
import { Weathermap } from 'types';
import { CURRENT_VERSION, handleVersionedStateUpdates } from 'utils';
import { getData, legacyWeathermap, theme } from 'testData';
import { deepFreeze } from '../test/deepFreeze';
import { corpusMap } from '../test/corpusMap';
import { pickOption } from '../test/editorSweep';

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

// The editor as Grafana's options pane runs it: every write comes back in as
// the new value. Returns the writes.
const openEditor = (saved: Weathermap) => {
  const writes: Weathermap[] = [];
  const Host = () => {
    const [wm, setWm] = React.useState(saved);
    const props = {
      value: wm,
      onChange: (next: Weathermap) => {
        writes.push(next);
        setWm(next);
      },
      context: { data: [] },
      item: { settings: { placeholder: '' } },
    } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
    return <WeathermapBuilder {...props} />;
  };
  render(<Host />);
  return writes;
};

// Pick the first node and link, as a user editing the map would, and open
// every collapsed section, so each field the forms have is drawn.
const pickFirstNodeAndLink = async (saved: Weathermap) => {
  const firstNode = saved.nodes?.find((n) => n);
  if (firstNode) {
    await pickOption('Select a node', firstNode.label!);
  }
  if (saved.links?.some((l) => l)) {
    fireEvent.keyDown(document.getElementById('nwm-link-picker')!, { key: 'ArrowDown' });
    fireEvent.click((await screen.findAllByRole('option'))[0]);
  }
  const sections = new Set(['Icon', 'Padding', 'Status', 'Tooltip', 'Advanced', 'Colors', 'Stroke and Arrow', 'Style']);
  Array.from(document.querySelectorAll('button'))
    .filter((b) => sections.has(b.textContent?.trim() ?? ''))
    .forEach((b) => fireEvent.click(b));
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

// #582: a saved map from the upgrade corpus (#559) with no `nodes`/`links`
// arrays, no top-level `scale` array, or a node saved without an icon
// (`nodeIcon` null, or missing as Grafana 12 loads it) drew fine in the panel
// but took down the whole Grafana page when the panel editor opened on it.
describe('saved maps the panel draws open in the editor too (#582)', () => {
  test.each([
    ['missing-nodes-links', 'Grafana 11'],
    ['missing-scale-array', 'Grafana 11'],
    ['node-icon-null', 'Grafana 11'],
    ['node-icon-null', 'Grafana 12'],
  ] as const)('%s (as %s loads it): every form draws, and opening the editor writes nothing', async (id, loadedBy) => {
    const saved = corpusMap(id, loadedBy);
    const writes = openEditor(saved);
    await pickFirstNodeAndLink(saved);

    for (const heading of ['Nodes', 'Links', 'Color Scale']) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    }
    expect(screen.getByText('Scale Title')).toBeInTheDocument();
    expect(writes).toEqual([]);
  });

  test('a map without nodes and links: Add Node saves the new node and nothing else', async () => {
    const saved = corpusMap('missing-nodes-links');
    const writes = openEditor(saved);

    fireEvent.click(screen.getByRole('button', { name: /Add Node/ }));

    expect(writes).toHaveLength(1);
    const { nodes, links, ...rest } = writes[0];
    expect(nodes).toHaveLength(1);
    expect(links).toEqual([]);
    expect(rest).toEqual(saved);
  });

  test('a map without a scale array: the color scale starts empty, and Add Scale Value saves just that value', async () => {
    const saved = corpusMap('missing-scale-array');
    const writes = openEditor(saved);
    expect(document.querySelectorAll('[id^="nwm-scale-threshold-"]')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /Add Scale Value/ }));

    expect(writes).toHaveLength(1);
    const { scale, ...rest } = writes[0];
    expect(scale).toEqual([{ percent: 0, color: '#ffffff' }]);
    expect(rest).toEqual(saved);
  });

  // A node saved without an icon shows the icon fields as "no icon", and
  // changing one saves that node's icon, starting from "no icon", the way a
  // node made in the editor has it. Every icon field writes through its own
  // handler, so each one is tried.
  const noIcon = {
    src: '',
    name: '',
    size: { width: 0, height: 0 },
    padding: { vertical: 0, horizontal: 0 },
    drawInside: false,
  };
  // The input or switch of the field labelled `label`.
  const fieldInput = (label: string) =>
    screen.getByText(label, { selector: 'label' }).parentElement!.querySelector('input')!;
  const iconEdits: Array<[string, (nodeId: string) => Promise<void>, Partial<typeof noIcon>]> = [
    [
      'picking an icon',
      async (nodeId) => {
        fireEvent.change(document.getElementById(`nwm-node-icon-${nodeId}`)!, { target: { value: 'roadm' } });
        fireEvent.click(await screen.findByText('roadm'));
      },
      {
        name: 'optical/roadm',
        src: 'public/plugins/tamirsuliman-weathermap-panel/icons/optical/roadm.svg',
        size: { width: 40, height: 40 },
      },
    ],
    [
      'Width',
      async () => {
        fireEvent.change(fieldInput('Width'), { target: { value: '32' } });
      },
      { size: { width: 32, height: 0 } },
    ],
    [
      'Padding Horizontal',
      async () => {
        const box = fieldInput('Padding Horizontal');
        fireEvent.change(box, { target: { value: '6' } });
        fireEvent.blur(box);
      },
      { padding: { vertical: 0, horizontal: 6 } },
    ],
    [
      'Draw Inside',
      async () => {
        fireEvent.click(fieldInput('Draw Inside'));
      },
      { drawInside: true },
    ],
  ];

  describe.each(['Grafana 11', 'Grafana 12'] as const)('a node saved without an icon, as %s loads it', (loadedBy) => {
    test('shows no icon', async () => {
      const saved = corpusMap('node-icon-null', loadedBy);
      expect(saved.nodes[0].nodeIcon ?? undefined).toBeUndefined();
      openEditor(saved);
      await pickFirstNodeAndLink(saved);

      expect(fieldInput('Width').value).toBe('0');
      expect(fieldInput('Height').value).toBe('0');
      expect(fieldInput('Padding Horizontal').value).toBe('0');
      expect(fieldInput('Draw Inside').checked).toBe(false);
    });

    test.each(iconEdits)('%s saves its icon, and nothing else changes', async (_name, edit, change) => {
      const saved = corpusMap('node-icon-null', loadedBy);
      const writes = openEditor(saved);
      await pickFirstNodeAndLink(saved);

      await edit(saved.nodes[0].id);

      expect(writes.length).toBeGreaterThan(0);
      expect(writes[writes.length - 1]).toEqual({
        ...saved,
        nodes: saved.nodes.map((n, i) => (i === 0 ? { ...n, nodeIcon: { ...noIcon, ...change } } : n)),
      });
    });
  });
});
