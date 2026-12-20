import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { colorManipulator, createTheme, StandardEditorProps, ThemeContext } from '@grafana/data';
import { WeathermapBuilder } from './WeathermapBuilder';
import { NodeForm } from './NodeForm';
import { LinkForm } from './LinkForm';
import { Link, Node, Weathermap } from 'types';
import { CURRENT_VERSION, getSolidFromAlphaColor, handleVersionedStateUpdates } from 'utils';
import { getData, legacyWeathermap, theme } from 'testData';
import { deepFreeze } from '../test/deepFreeze';
import { cancelDelete, confirmDelete } from '../test/confirmDelete';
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

// The saved map after an edit to the nodes `isEdited` picks: each of them
// edited, and so is each link's copy of it (link.nodes), which the node
// editor keeps in step.
const withNodeEdit = (wm: Weathermap, isEdited: (n: Node) => boolean, edit: (n: Node) => Node): Weathermap => {
  const edited = new Map(wm.nodes.filter((n) => n && isEdited(n)).map((n) => [n.id, edit(n)]));
  const swap = (n: Node) => (n && edited.get(n.id)) || n;
  return {
    ...wm,
    nodes: wm.nodes.map(swap),
    links: wm.links.map((l) => (l && Array.isArray(l.nodes) ? { ...l, nodes: l.nodes.map(swap) as Link['nodes'] } : l)),
  };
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

  test('each new map gets its own copy of the scale, so a change to one is not in the next', () => {
    const first: Weathermap = renderBuilder(undefined).mock.calls[0][0];
    first.scale[0].color = '#000000';
    first.scale.push({ percent: 99, color: '#FFFFFF' });

    const next: Weathermap = renderBuilder(undefined).mock.calls[0][0];
    expect(next.scale).toEqual([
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

    // Node 3 right of Node B; Node 4 also beside Node B, below it.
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
    // Not a second link from Node A to Node B: in a view 200 high, Node 4
    // sat so close below Node B that the line to it passed within 60 of
    // Node B, and Add Link fell back to a parallel link (#720).
    const joinsAandB = (l: string[]) => l.includes('Node A') && l.includes('Node B');
    expect(links().filter(joinsAandB)).toHaveLength(1);
    // It drives the whole editor (every section re-renders on each click), so
    // it gets the editor sweeps' time limit, not Jest's 5 s.
  }, 30000);
});

// A new link's arrowheads were as wide as its line (8 on 8), so they read as
// pointed line ends. A link the editor creates now gets heads twice its
// line's width. A saved link is never given them: one without arrows of its
// own still gets the old size (generateBasicLink, the migration's default).
describe("a new link's arrowheads are twice as wide as its line (#557)", () => {
  const NEW_ARROWS = { width: 16, height: 10, offset: 2 };

  test("the starter map's link", () => {
    const wm: Weathermap = renderBuilder(undefined).mock.calls[0][0];
    expect(wm.links).toHaveLength(1);
    expect(wm.links[0].stroke).toBe(8);
    expect(wm.links[0].arrows).toEqual(NEW_ARROWS);
  });

  test('a link added with Add Link', () => {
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
          <output data-testid="arrows">{JSON.stringify((wm?.links ?? []).map((l) => [l.stroke, l.arrows]))}</output>
        </>
      );
    };
    render(<Stateful />);
    fireEvent.click(screen.getByText('Add Node'));
    fireEvent.click(screen.getByRole('button', { name: /Add Link/ }));
    expect(JSON.parse(screen.getByTestId('arrows').textContent!)).toEqual([
      [8, NEW_ARROWS],
      [8, NEW_ARROWS],
    ]);
  }, 30000);

  test('each new link gets its own copy, so a change to one is not in the next', () => {
    const first: Weathermap = renderBuilder(undefined).mock.calls[0][0];
    first.links[0].arrows.width = 30;
    const next: Weathermap = renderBuilder(undefined).mock.calls[0][0];
    expect(next.links[0].arrows).toEqual(NEW_ARROWS);
  });

  // Controls: saved links.
  test('a saved link keeps its 8-wide arrows, and opening the editor writes nothing', () => {
    const saved = handleVersionedStateUpdates(getData(theme), theme);
    saved.links.forEach((l) => (l.arrows = { width: 8, height: 10, offset: 2 }));
    const writes = openEditor(deepFreeze(saved));
    expect(writes).toEqual([]);
  });

  test('a saved link with no arrows of its own is still given 8 x 10, not the new size', () => {
    const saved = JSON.parse(JSON.stringify(getData(theme)));
    saved.links.forEach((l: Partial<Link>) => delete l.arrows);
    const migrated = handleVersionedStateUpdates(saved, theme);
    expect(migrated.links.length).toBeGreaterThan(0);
    migrated.links.forEach((l) => expect(l.arrows).toEqual({ width: 8, height: 10, offset: 2 }));
  });
});

// #720: a new map's Viewbox was 600 x 600, and a new panel is wide and short,
// so the panel drew the map at 0.4, with labels 3 to 5 px high. A new map now
// starts landscape, the shape of a new panel, with its nodes on the middle
// line (how big it is drawn there: WeathermapPanel.newMap.test.tsx). A saved
// map keeps the Viewbox it has, whatever its shape, also when the editor
// migrates or repairs it.
describe('Viewbox: a new map starts landscape, a saved map keeps its own (#720)', () => {
  const viewboxFields = () =>
    ['panelWidth', 'panelHeight'].map(
      (name) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value
    );

  // 230 apart, so the starter link's line shows between its two pills
  // (WeathermapPanel.newMap.test.tsx).
  test('a new map starts 450 x 220, with Node A and Node B on its middle line, 230 apart', () => {
    const wm: Weathermap = renderBuilder(undefined).mock.calls[0][0];
    expect(wm.settings.panel.panelSize).toEqual({ width: 450, height: 220 });
    expect(wm.nodes.map((n) => [n.label, n.position])).toEqual([
      ['Node A', [130, 110]],
      ['Node B', [360, 110]],
    ]);
    // The link's own copies of its ends are where the nodes are.
    expect(wm.links[0].nodes.map((n) => n.position)).toEqual([
      [130, 110],
      [360, 110],
    ]);
    expect(viewboxFields()).toEqual(['450', '220']);
  });

  test('each new map gets its own Viewbox and positions, so a change to one is not in the next', () => {
    const first: Weathermap = renderBuilder(undefined).mock.calls[0][0];
    first.settings.panel.panelSize.height = 900;
    first.nodes[0].position[1] = 450;

    const next: Weathermap = renderBuilder(undefined).mock.calls[0][0];
    expect(next.settings.panel.panelSize).toEqual({ width: 450, height: 220 });
    expect(next.nodes[0].position).toEqual([130, 110]);
  });

  // Controls: the shapes a saved map comes in, the old new-map square first.
  test.each([
    ['square 600 x 600', { width: 600, height: 600 }],
    ['landscape 1250 x 870', { width: 1250, height: 870 }],
    ['portrait 400 x 900', { width: 400, height: 900 }],
  ])('a saved %s map keeps its Viewbox, and opening the editor writes nothing', (_shape, size) => {
    const saved = handleVersionedStateUpdates(getData(theme), theme);
    saved.settings.panel.panelSize = size;
    const writes = openEditor(deepFreeze(saved));

    expect(writes).toEqual([]);
    expect(viewboxFields()).toEqual([String(size.width), String(size.height)]);
  });

  test.each([
    ['600 x 600', { width: 600, height: 600 }],
    ['1250 x 870', { width: 1250, height: 870 }],
  ])('a pre-v14 map the editor migrates keeps its %s Viewbox', (_shape, size) => {
    const legacy = JSON.parse(JSON.stringify(legacyWeathermap));
    legacy.settings.panel.panelSize = size;
    const onChange = renderBuilder(legacy);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].version).toBe(CURRENT_VERSION);
    expect(onChange.mock.calls[0][0].settings.panel.panelSize).toEqual(size);
  });

  // A saved map with an empty panelSize (the upgrade corpus's) is repaired
  // with the size every release has given it, which the panel draws it at.
  test("a saved map without a Viewbox is repaired to 600 x 600, as before, not the new map's 450 x 220", () => {
    const onChange = renderBuilder(corpusMap('empty-panel-size'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].settings.panel.panelSize).toEqual({ width: 600, height: 600 });
  });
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

// #580: a current-version map whose `scale` is still the old object form,
// {"<percent>": "<color>"}, which the migration converts only for maps saved
// before v14. The editor crashed on it ("editedPercents.map is not a
// function"). The map is the upgrade corpus's (#559).
describe('a current-version map with the old object scale opens in the editor (#580)', () => {
  const converted = [
    { percent: 0, color: '#37872D' },
    { percent: 30, color: '#FADE2A' },
    { percent: 60, color: '#FF9830' },
    { percent: 85, color: '#C4162A' },
  ];

  test('every form draws, the color scale lists its thresholds, and opening the editor writes nothing', async () => {
    const saved = corpusMap('scale-object-on-v14');
    const writes = openEditor(saved);
    await pickFirstNodeAndLink(saved);

    const thresholds = Array.from(document.querySelectorAll<HTMLInputElement>('[id^="nwm-scale-threshold-"]'));
    expect(thresholds.map((t) => t.value)).toEqual(['0', '30', '60', '85']);
    expect(screen.getByText('Scale Title')).toBeInTheDocument();
    expect(writes).toEqual([]);
  });

  test('an edit to the scale saves it as an array, and nothing else changes', () => {
    const saved = corpusMap('scale-object-on-v14');
    const writes = openEditor(saved);

    fireEvent.click(screen.getByRole('button', { name: /Add Scale Value/ }));

    // The new value splits the top band (#722), in a color between its
    // neighbours': 60's orange and 85's dark red.
    const scale = [...converted.slice(0, 3), { percent: 73, color: '#E25E2F' }, converted[3]];
    expect(writes).toEqual([{ ...saved, scale }]);
  });

  test('an edit elsewhere saves the scale as an array too', async () => {
    const saved = corpusMap('scale-object-on-v14');
    const writes = openEditor(saved);
    await pickOption('Select a node', 'core-1');

    fireEvent.change(screen.getByPlaceholderText('Node Label'), { target: { value: 'core-1b' } });

    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual({
      ...withNodeEdit(
        saved,
        (n) => n === saved.nodes[0],
        (n) => ({ ...n, label: 'core-1b' })
      ),
      scale: converted,
    });
  });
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

    // Restored in finally: a render that throws must not leave the spy in
    // place for the rest of the file (jest-console-guard.js).
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    let renderPhaseErrors: unknown[][];
    try {
      render(<Parent />);
      renderPhaseErrors = errorSpy.mock.calls.filter(
        (c) => String(c[0]).includes('Cannot update a component') || String(c[0]).includes('Maximum update depth')
      );
    } finally {
      errorSpy.mockRestore();
    }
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

// #581: a `null` entry in a saved map's `links` crashed the editor too:
// "Cannot read properties of null (reading 'nodes')". The map is the upgrade
// corpus's (#559); the other shapes put the null first, and in `nodes`.
describe('a null entry in the saved nodes or links (#581)', () => {
  const clean = (): Weathermap => {
    const wm = corpusMap('null-link');
    return { ...wm, links: wm.links.filter((l) => l !== null) };
  };
  const withNull: Array<[string, () => Weathermap]> = [
    ['null at the end of links (the corpus map)', () => corpusMap('null-link')],
    ['null at the start of links', () => ({ ...clean(), links: [null, ...clean().links] as Weathermap['links'] })],
    ['null at the start of nodes', () => ({ ...clean(), nodes: [null, ...clean().nodes] as Weathermap['nodes'] })],
  ];
  const pickerOptions = async (pickerId: string) => {
    fireEvent.keyDown(document.getElementById(pickerId)!, { key: 'ArrowDown' });
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    fireEvent.keyDown(document.getElementById(pickerId)!, { key: 'Escape' });
    return options;
  };

  test.each(withNull)(
    '%s: every form draws, the pickers list the real nodes and links, and opening writes nothing',
    async (_shape, saved) => {
      const map = saved();
      const writes = openEditor(map);

      expect(await pickerOptions('nwm-node-picker')).toEqual(['core-1', 'edge-2', 'edge-3']);
      expect(await pickerOptions('nwm-link-picker')).toHaveLength(2);
      await pickFirstNodeAndLink(map);
      expect(screen.getByText('Scale Title')).toBeInTheDocument();
      expect(writes).toEqual([]);
    }
  );

  test.each(withNull)('%s: an edit saves the map without the null, and nothing else changes', async (_shape, saved) => {
    const writes = openEditor(saved());
    await pickOption('Select a node', 'edge-2');

    fireEvent.change(screen.getByPlaceholderText('Node Label'), { target: { value: 'edge-2b' } });

    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual(
      withNodeEdit(
        clean(),
        (n) => n.label === 'edge-2',
        (n) => ({ ...n, label: 'edge-2b' })
      )
    );
  });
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
// Only the two forms involved, sharing one map as the builder passes it to
// them: the whole builder (zones, colors, scale profiles, panel options) made
// this test hit Jest's 5 s timeout on a loaded machine, and none of those
// forms takes part.
test('clearing every node also empties the link picker', async () => {
  const Stateful = () => {
    const [wm, setWm] = React.useState<Weathermap>(handleVersionedStateUpdates(getData(theme), theme));
    const props = {
      value: wm,
      onChange: setWm,
      context: { data: [] },
      item: { settings: { placeholder: '' } },
    } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
    return (
      <>
        <NodeForm {...props} />
        <LinkForm {...props} />
      </>
    );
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

  // Scale Profiles (#469) reads the normalized map as the other forms do. On
  // the saved map it would count the links that use each profile in a
  // `links` array that isn't there.
  test('a map without nodes and links but with a scale profile: Scale Profiles lists it, and nothing is written', () => {
    const saved: Weathermap = {
      ...corpusMap('missing-nodes-links'),
      scaleProfiles: [{ id: 'rx', name: 'Optical Rx', thresholds: [] }],
    };
    const writes = openEditor(saved);
    expect(screen.getByRole('button', { name: /^Optical Rx / })).toBeInTheDocument();
    expect(writes).toEqual([]);
  });

  test('a map without a scale array: the color scale starts empty, and Add Scale Value saves just that value', async () => {
    const saved = corpusMap('missing-scale-array');
    const writes = openEditor(saved);
    expect(document.querySelectorAll('[id^="nwm-scale-threshold-"]')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /Add Scale Value/ }));

    expect(writes).toHaveLength(1);
    const { scale, ...rest } = writes[0];
    expect(scale).toEqual([{ percent: 0, color: '#73BF69' }]);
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
      expect(writes[writes.length - 1]).toEqual(
        withNodeEdit(
          saved,
          (n) => n === saved.nodes[0],
          (n) => ({ ...n, nodeIcon: { ...noIcon, ...change } })
        )
      );
    });
  });
});

// A link keeps a copy of each end node (link.nodes). Since the node editor's
// edits became immutable (#225, v1.5.14) a rename put a new node in the map and
// left those copies alone, so the link editor named the link by the old label
// (the link picker, the A and Z Side selects, the Delete Link dialog) and the
// saved map kept it.
describe("a renamed node's new label shows in the link editor", () => {
  // A new map's link holds the nodes themselves; a saved one holds copies
  // (Grafana hands the options back after a JSON round trip).
  const maps: Array<[string, () => Weathermap | undefined]> = [
    ['a new map', () => undefined],
    ['a saved map', () => JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(theme), theme)))],
  ];

  // The text a side's select shows: the first ancestor of its input with text.
  const sideShows = (side: 'A' | 'Z') => {
    let el: HTMLElement | null = document.getElementById(`nwm-link-side-${side}`);
    while (el && !el.textContent) {
      el = el.parentElement;
    }
    return el?.textContent;
  };
  const linkOptions = async () => {
    fireEvent.keyDown(document.getElementById('nwm-link-picker')!, { key: 'ArrowDown' });
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    fireEvent.keyDown(document.getElementById('nwm-link-picker')!, { key: 'Escape' });
    return options;
  };
  const pickLink = async (name: string) => {
    fireEvent.keyDown(document.getElementById('nwm-link-picker')!, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name }));
  };
  const rename = async (from: string, to: string) => {
    fireEvent.keyDown(document.getElementById('nwm-node-picker')!, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: from }));
    fireEvent.change(screen.getByPlaceholderText('Node Label'), { target: { value: to } });
  };
  // The Delete Link dialog's question.
  const deleteDialogAsks = () => {
    fireEvent.click(screen.getByRole('button', { name: /Delete Link/ }));
    const text = within(screen.getByRole('dialog')).getByText(/^Delete the link/).textContent;
    cancelDelete();
    return text?.match(/^Delete the link .*\?/)?.[0];
  };

  test.each(maps)('%s: the link picker, the side selects and Delete Link name it', async (_, map) => {
    openEditor(map() as Weathermap);
    await rename('Node A', 'SW-CORE');

    expect(await linkOptions()).toEqual(['SW-CORE <> Node B']);
    await pickLink('SW-CORE <> Node B');
    expect([sideShows('A'), sideShows('Z')]).toEqual(['SW-CORE', 'Node B']);
    expect(deleteDialogAsks()).toBe('Delete the link SW-CORE <> Node B?');
  });

  test.each(maps)('%s: the saved link names its end by the new label', async (_, map) => {
    const writes = openEditor(map() as Weathermap);
    await rename('Node A', 'SW-CORE');

    const out: Weathermap = JSON.parse(JSON.stringify(writes[writes.length - 1]));
    expect(out.links[0].nodes.map((n) => n.label)).toEqual(['SW-CORE', 'Node B']);
    expect(out.links[0].nodes[0].id).toBe(out.nodes[0].id);
  });

  // With the link open, a rename above it shows in its side select at once.
  test('a rename while the link is open shows in its A Side select', async () => {
    openEditor(maps[1][1]() as Weathermap);
    await pickLink('Node A <> Node B');
    expect(sideShows('A')).toBe('Node A');
    await rename('Node A', 'SW-CORE');
    expect(sideShows('A')).toBe('SW-CORE');
  });

  // A map saved by v1.5.14 to v1.8.0 after a rename: its link still holds
  // the old label. It opens with the new one, and opening writes nothing.
  test('a map saved with an old label in its link opens with the new one', async () => {
    const saved: Weathermap = JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(theme), theme)));
    saved.nodes[0].label = 'SW-CORE';
    expect(saved.links[0].nodes[0].label).toBe('Node A');
    const writes = openEditor(saved);

    expect(await linkOptions()).toEqual(['SW-CORE <> Node B']);
    await pickLink('SW-CORE <> Node B');
    expect([sideShows('A'), sideShows('Z')]).toEqual(['SW-CORE', 'Node B']);
    expect(writes).toEqual([]);
  });

  // Control: a map nobody renamed keeps its labels, and opening writes nothing.
  test('an untouched map keeps its labels', async () => {
    const saved: Weathermap = JSON.parse(JSON.stringify(handleVersionedStateUpdates(getData(theme), theme)));
    const writes = openEditor(saved);

    expect(await linkOptions()).toEqual(['Node A <> Node B']);
    await pickLink('Node A <> Node B');
    expect([sideShows('A'), sideShows('Z')]).toEqual(['Node A', 'Node B']);
    expect(deleteDialogAsks()).toBe('Delete the link Node A <> Node B?');
    expect(writes).toEqual([]);
  });
});

// Missing data shows as (#568): a new map shows missing data as Unknown. A
// saved map without the setting keeps Down, its behaviour before the option:
// the editor never writes the key into it on its own.
describe('Missing Data Shows As for new and saved maps (#568)', () => {
  test('a new map saves Unknown', () => {
    const onChange = renderBuilder(undefined);
    expect(onChange.mock.calls[0][0].settings.missingData).toBe('unknown');
  });

  test('a saved map that is migrated is not given the setting', () => {
    const onChange = renderBuilder(JSON.parse(JSON.stringify(legacyWeathermap)));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].settings).not.toHaveProperty('missingData');
  });

  test('a current saved map is not written back at all', () => {
    const onChange = renderBuilder(handleVersionedStateUpdates(getData(theme), theme));
    expect(onChange).not.toHaveBeenCalled();
  });
});

// Minimum Label Size (#545): a new map keeps its labels at least 9 px high on
// screen. A saved map without the setting has no minimum, its behaviour
// before the option: the editor never writes the key into it on its own.
describe('Minimum Label Size for new and saved maps (#545)', () => {
  test('a new map saves 9 px', () => {
    const onChange = renderBuilder(undefined);
    expect(onChange.mock.calls[0][0].settings.fontSizing).toEqual({ node: 10, link: 7, minOnScreen: 9 });
  });

  test('a saved map that is migrated is not given the setting', () => {
    const onChange = renderBuilder(JSON.parse(JSON.stringify(legacyWeathermap)));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].settings.fontSizing).not.toHaveProperty('minOnScreen');
  });

  test('a current saved map is not written back at all', () => {
    const onChange = renderBuilder(handleVersionedStateUpdates(getData(theme), theme));
    expect(onChange).not.toHaveBeenCalled();
  });
});

// Port labels outside parallel links (#557): a new map starts with the
// option on. A saved map without it keeps every port label where it is: the
// editor never writes the key into it on its own.
describe('Port Labels Outside Parallel Links for new and saved maps (#557)', () => {
  test('a new map saves it on', () => {
    const onChange = renderBuilder(undefined);
    expect(onChange.mock.calls[0][0].settings.link.portLabelsOutside).toBe(true);
  });

  test('a saved map that is migrated is not given the setting', () => {
    const onChange = renderBuilder(JSON.parse(JSON.stringify(legacyWeathermap)));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].settings.link).not.toHaveProperty('portLabelsOutside');
  });

  test('a current saved map is not written back at all', () => {
    const onChange = renderBuilder(handleVersionedStateUpdates(getData(theme), theme));
    expect(onChange).not.toHaveBeenCalled();
  });
});

// The whole new map, every field, with its generated ids numbered in order
// so the snapshot is stable. The upgrade corpus only sees the new map's
// digest change; this pins what changed (#545, #557) and that nothing else
// did.
test('the new map the editor writes for a panel with no map, whole', () => {
  const ids = new Map<string, string>();
  const stable = JSON.parse(JSON.stringify(renderBuilder(undefined).mock.calls[0][0]), (k, v) => {
    if ((k === 'id' || k === 'index') && typeof v === 'string') {
      if (!ids.has(v)) {
        ids.set(v, `<id-${ids.size + 1}>`);
      }
      return ids.get(v);
    }
    return v;
  });
  expect(stable).toMatchSnapshot();
});

// Tooltip font size (#722): a new map's tooltips use 12 px, Grafana's small
// text size, instead of 9. A saved map keeps the size it has, and one saved
// without a tooltip is still given 9 by its migration.
describe('Tooltip font size for new and saved maps (#722)', () => {
  test('a new map saves 12 px', () => {
    const onChange = renderBuilder(undefined);
    expect(onChange.mock.calls[0][0].settings.tooltip.fontSize).toBe(12);
  });

  test('a migrated map keeps the size it saved', () => {
    const saved = JSON.parse(JSON.stringify(legacyWeathermap));
    saved.settings.tooltip = { ...saved.settings.tooltip, fontSize: 10 };
    const onChange = renderBuilder(saved);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].settings.tooltip.fontSize).toBe(10);
  });

  test('a map saved without a tooltip is given 9, as before', () => {
    const onChange = renderBuilder(corpusMap('missing-tooltip'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].settings.tooltip.fontSize).toBe(9);
  });

  test('a current saved map is not written back at all', () => {
    const onChange = renderBuilder(handleVersionedStateUpdates(getData(theme), theme));
    expect(onChange).not.toHaveBeenCalled();
  });
});
