// Every editor control has an accessible name (#722). A switch, text box,
// select, number box or slider with no name is read by a screen reader as
// "switch, off" or "edit text", with nothing to say which option it sets.
// Grafana's InlineField names its control only when the control carries the
// id its label points at (or an aria-label), and a slider's number box is
// Grafana's own <input> with neither, so each form has to give one. This
// renders the whole editor in the states that show the most controls: the
// panel options with every optional group on, a node with every section
// open, and a link with every section open.
import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { StandardEditorProps, toDataFrame } from '@grafana/data';
import { WeathermapBuilder } from './WeathermapBuilder';
import { Weathermap } from 'types';
import { pickOption, richMap } from '../test/editorSweep';

type Props = StandardEditorProps<Weathermap, { placeholder: string }>;

const frames = [
  toDataFrame({
    refId: 'A',
    fields: [
      { name: 'Time', values: [1, 2] },
      { name: 'Value', values: [10, 20], config: { displayNameFromDS: 'series-a' } },
    ],
  }),
  toDataFrame({
    refId: 'B',
    fields: [
      { name: 'Time', values: [1, 2] },
      { name: 'Value', values: [30, 40], config: { displayNameFromDS: 'series-b' } },
    ],
  }),
];

// Every optional panel group switched on, so its controls are drawn: the
// background image, flow animation, dynamic stroke, grid, status legend. The
// two options a saved map can predate are left unset, so their hints and
// buttons show too.
const busyMap = (): Weathermap => {
  const wm = richMap();
  wm.settings.panel.backgroundImage = { url: 'https://example.com/bg.png', fit: 'contain' };
  wm.settings.link.flowAnimation = { enabled: true, speed: 2 };
  wm.settings.link.dynamicStroke = { enabled: true, minWidth: 1, maxWidth: 10 };
  wm.settings.panel.grid = { enabled: true, size: 10, guidesEnabled: true };
  wm.settings.statusLegend = {
    enabled: true,
    position: { x: 1, y: 1 },
    items: [{ color: '#73BF69', label: 'up', id: 'up' }],
  };
  delete wm.settings.missingData;
  delete (wm.settings.fontSizing as { minOnScreen?: number }).minOnScreen;
  const [link] = wm.links;
  link.statusMappings = [{ value: 1, state: 'up' }];
  link.role = 'backup';
  link.type = 'custom';
  return wm;
};

const Host = ({ initial }: { initial: Weathermap }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: wm,
    onChange: setWm,
    context: { data: frames },
    item: { settings: { placeholder: '' } },
  } as unknown as Props;
  return <WeathermapBuilder {...props} />;
};

const openSections = (...labels: string[]) => {
  const wanted = new Set(labels);
  Array.from(document.querySelectorAll('button'))
    .filter((b) => wanted.has(b.textContent?.trim() ?? ''))
    .forEach((b) => fireEvent.click(b));
};

// How a failure names a control: its id or name, else the text of the label
// nearest to it, so the list says which field to fix.
const describeControl = (el: HTMLElement) => {
  let p: HTMLElement | null = el.parentElement;
  let label = '';
  for (let depth = 0; p && depth < 7 && !label; depth++, p = p.parentElement) {
    label =
      Array.from(p.children)
        .find((c) => c.tagName === 'LABEL' && c.textContent?.trim())
        ?.textContent?.trim() ?? '';
  }
  return label || el.id || el.getAttribute('name') || el.outerHTML.slice(0, 80);
};

const ROLES = ['switch', 'textbox', 'combobox', 'spinbutton', 'slider'] as const;

// The controls of these roles that have no accessible name, as
// "role: field".
const unnamedControls = (root: HTMLElement) =>
  ROLES.flatMap((role) => {
    const named = new Set(within(root).queryAllByRole(role, { name: /\S/ }));
    return within(root)
      .queryAllByRole(role)
      .filter((el) => !named.has(el))
      .map((el) => `${role}: ${describeControl(el)}`);
  });

// How many controls of each role a state draws, so a fixture that stops
// showing a section fails instead of passing on fewer controls.
const counts = (root: HTMLElement) =>
  Object.fromEntries(ROLES.map((role) => [role, within(root).queryAllByRole(role).length]));

describe('every editor control has an accessible name (#722)', () => {
  test('the panel options, with every optional group on', () => {
    const { container } = render(<Host initial={busyMap()} />);
    expect(unnamedControls(container)).toEqual([]);
    const n = counts(container);
    expect(n.switch).toBeGreaterThanOrEqual(25);
    expect(n.slider).toBeGreaterThanOrEqual(19);
    expect(n.textbox).toBeGreaterThanOrEqual(19);
  });

  // Two fields with the same label are told apart only by where they sit,
  // which a screen reader listing the form's fields does not say (#722).
  test('no two labels in the panel options read the same', () => {
    const { container } = render(<Host initial={busyMap()} />);
    const texts = Array.from(container.querySelectorAll('label'))
      .map((l) => l.textContent?.trim() ?? '')
      .filter(Boolean);
    expect(texts.length).toBeGreaterThanOrEqual(60);
    expect(texts.filter((t, i) => texts.indexOf(t) !== i)).toEqual([]);
  });

  test('the node editor, with every section open', async () => {
    const { container } = render(<Host initial={busyMap()} />);
    await pickOption('Select a node', 'Node A');
    openSections('Icon', 'Padding', 'Status', 'Tooltip', 'Advanced', 'Colors');
    // The icon fields of Node A, which has a custom icon.
    expect(screen.getByDisplayValue('https://example.com/icon.svg')).toBeInTheDocument();
    expect(unnamedControls(container)).toEqual([]);
  });

  test('the link editor, with every section open', async () => {
    const { container } = render(<Host initial={busyMap()} />);
    fireEvent.keyDown(document.getElementById('nwm-link-picker')!, { key: 'ArrowDown' });
    fireEvent.click((await screen.findAllByRole('option'))[0]);
    openSections('Stroke and Arrow');
    // Link A-B with its waypoint, status mapping and backup role drawn.
    expect(screen.getByRole('button', { name: 'Remove waypoint 1' })).toBeInTheDocument();
    expect(screen.getByRole('spinbutton', { name: 'Backup Active Above' })).toBeInTheDocument();
    expect(unnamedControls(container)).toEqual([]);
  });
});
