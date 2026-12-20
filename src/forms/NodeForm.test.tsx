import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DataFrame, FieldType, StandardEditorProps, toDataFrame } from '@grafana/data';
import { NodeForm } from './NodeForm';
import { Anchor, Weathermap } from 'types';
import { generateBasicLink, generateBasicNode } from 'utils';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';
import { openSections, pickOption, richMap, sweepInParts, SWEEP_PART_TIMEOUT } from '../test/editorSweep';
import { cancelDelete, confirmDelete } from '../test/confirmDelete';

// Stateful harness: the editor only re-renders when onChange delivers a new
// options object, which is exactly the behavior under test (#162).
const Harness = ({
  initial,
  onChangeSpy,
  data = [],
}: {
  initial: Weathermap;
  onChangeSpy: jest.Mock;
  data?: DataFrame[];
}) => {
  const [wm, setWm] = useState(initial);
  const props = {
    // Frozen: any in-place mutation of props.value throws (#233); handlers
    // must deliver new state.
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      onChangeSpy(v);
      setWm(v);
    },
    context: { data },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <NodeForm {...props} />;
};

const openStatusSection = async () => {
  // Pick "Node A" in the react-select node picker, then expand Status.
  const picker = screen.getAllByRole('combobox')[0];
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));
  fireEvent.click(screen.getByText('Status'));
};

test('status color target keeps its selected indicator after changing (#162)', async () => {
  const spy = jest.fn();
  const initial = getData(theme);
  render(<Harness initial={initial} onChangeSpy={spy} />);
  await openStatusSection();

  expect(screen.getByRole('radio', { name: 'Border' })).toBeChecked();

  const background = screen.getByRole('radio', { name: 'Background' });
  fireEvent.click(background);

  expect(background).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Border' })).not.toBeChecked();
  // The editor must receive a new object, not a mutation of the rendered one,
  // or the options pane can skip re-rendering on reference equality.
  const updated = spy.mock.calls[0][0];
  expect(updated).not.toBe(initial);
  const nodeA = updated.nodes.find((n: { label: string }) => n.label === 'Node A');
  expect(nodeA.nodeStatusColorTarget).toBe('background');
});

test('status color target radios have stable per-node ids (#162)', async () => {
  const initial = getData(theme);
  render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
  await openStatusSection();

  const nodeA = initial.nodes.find((n) => n.label === 'Node A')!;
  for (const target of ['border', 'background', 'both']) {
    const id = `option-${target}-nwm-status-color-target-${nodeA.id}`;
    expect(document.getElementById(id)).toBeInTheDocument();
  }
});

// #467: the optical set is a category of its own in the icon picker, and the
// picker's search finds its icons by name.
describe('optical icons in the picker (#467)', () => {
  const openIconPicker = async (initial: Weathermap) => {
    const picker = screen.getAllByRole('combobox')[0];
    fireEvent.keyDown(picker, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByText('Node A'));
    fireEvent.click(screen.getByText('Icon'));
    const nodeA = initial.nodes.find((n) => n.label === 'Node A')!;
    return document.getElementById(`nwm-node-icon-${nodeA.id}`) as HTMLInputElement;
  };

  test('searching "roadm" shows it under Optical Icons and selecting it stores the optical path', async () => {
    const initial = getData(theme);
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);
    const input = await openIconPicker(initial);

    fireEvent.change(input, { target: { value: 'roadm' } });
    expect(await screen.findByText('Optical Icons')).toBeInTheDocument();
    // the search narrows the list: other sets' groups are gone
    expect(screen.queryByText('Networking Icons')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('roadm'));

    const nodeA = spy.mock.calls[spy.mock.calls.length - 1][0].nodes.find(
      (n: { label: string }) => n.label === 'Node A'
    );
    expect(nodeA.nodeIcon.name).toBe('optical/roadm');
    expect(nodeA.nodeIcon.src).toBe('public/plugins/tamirsuliman-weathermap-panel/icons/optical/roadm.svg');
  });

  test('searching "amplifier" finds the optical amplifiers next to the Cisco one', async () => {
    const initial = getData(theme);
    render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
    const input = await openIconPicker(initial);

    fireEvent.change(input, { target: { value: 'amplifier' } });
    expect(await screen.findByText('Optical Icons')).toBeInTheDocument();
    expect(screen.getByText('Cisco Icons')).toBeInTheDocument();
    for (const name of ['amplifier', 'raman-amplifier', 'optical-amplifier']) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
  });
});

// #200: blank numeric inputs must not write NaN into node positions.
describe('number inputs do not store NaN (#200)', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

  const openNodeA = async () => {
    const picker = screen.getAllByRole('combobox')[0];
    fireEvent.keyDown(picker, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByText('Node A'));
  };

  test('clearing the X position keeps the previous coordinate', async () => {
    const initial = getData(theme);
    const nodeA = initial.nodes.find((n) => n.label === 'Node A')!;
    const startX = nodeA.position[0];
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);
    await openNodeA();

    const xInput = container.querySelector('input[name="X"]')!;
    fireEvent.change(xInput, { target: { value: '' } });

    const updated = lastValue(spy).nodes.find((n) => n.label === 'Node A')!;
    expect(updated.position[0]).toBe(startX);
    expect(Number.isNaN(updated.position[0])).toBe(false);
  });

  test('0 is a valid coordinate and typing resumes after a blank', async () => {
    const spy = jest.fn();
    const { container } = render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    await openNodeA();

    const xInput = container.querySelector('input[name="X"]')!;
    fireEvent.change(xInput, { target: { value: '0' } });
    expect(lastValue(spy).nodes.find((n) => n.label === 'Node A')!.position[0]).toBe(0);

    fireEvent.change(xInput, { target: { value: '' } });
    fireEvent.change(xInput, { target: { value: '250' } });
    expect(lastValue(spy).nodes.find((n) => n.label === 'Node A')!.position[0]).toBe(250);
  });

  // Resolve Node A by label, as the form does, not by fixture order.
  const nodeA = (wm: Weathermap) => wm.nodes.find((n) => n.label === 'Node A')!;

  // #200 (22e71ad): a blank icon width reports NaN; it must keep the previous
  // size instead of saving NaN into the icon geometry.
  test('clearing the icon width keeps the previous size', async () => {
    const initial = getData(theme);
    // A real icon with a non-zero size: the basic node's 0x0 placeholder would
    // make "kept the previous value" indistinguishable from a reset.
    nodeA(initial).nodeIcon = {
      src: 'public/plugins/tamirsuliman-weathermap-panel/icons/x.svg',
      name: 'x',
      size: { width: 40, height: 40 },
      padding: { vertical: 0, horizontal: 0 },
      drawInside: false,
    };
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);
    await openNodeA();
    fireEvent.click(screen.getByText('Icon'));

    const width = container.querySelector('input[placeholder="Width"]')!;
    fireEvent.change(width, { target: { value: '' } });
    expect(nodeA(lastValue(spy)).nodeIcon!.size.width).toBe(40);

    // 0 is still a real value, not treated as blank.
    fireEvent.change(width, { target: { value: '0' } });
    expect(nodeA(lastValue(spy)).nodeIcon!.size.width).toBe(0);
  });

  // #200 (22e71ad): a blank status-mapping threshold must keep the previous
  // threshold instead of saving NaN (which matches no value at all).
  test('clearing a status-mapping threshold keeps the previous value', async () => {
    const initial = getData(theme);
    nodeA(initial).statusValueMappings = [{ value: 5, color: '#ff0000' }];
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await openStatusSection();

    let row: HTMLElement | null = screen.getByText('Threshold (≥)');
    while (row && !row.querySelector('input[type="number"]')) {
      row = row.parentElement;
    }
    const threshold = row!.querySelector('input[type="number"]')!;
    fireEvent.change(threshold, { target: { value: '' } });

    expect(nodeA(lastValue(spy)).statusValueMappings![0].value).toBe(5);
  });
});

// The flex direction and wrap the stylesheet rules give an element, the
// last matching rule winning. jsdom's getComputedStyle doesn't expand the
// flex-flow shorthand, which is what Grafana and these styles use.

// jsdom's selector engine rejects some vendor pseudo-elements Grafana ships
// (::-moz-placeholder); those rules never style a row anyway.
const matches = (el: Element, selector: string) => {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
};
const flexOf = (el: Element) => {
  const out = { direction: 'row', wrap: 'nowrap' };
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSStyleRule) || !matches(el, rule.selectorText)) {
        continue;
      }
      // in declaration order: Grafana's row sets flex-direction and then the
      // section style's flex-flow shorthand overrides it in the same rule
      for (const name of Array.from(rule.style)) {
        const value = rule.style.getPropertyValue(name);
        if (name === 'flex-direction') {
          out.direction = value;
        } else if (name === 'flex-wrap') {
          out.wrap = value;
        } else if (name === 'flex-flow') {
          for (const part of value.split(/\s+/)) {
            if (/^(row|column)(-reverse)?$/.test(part)) {
              out.direction = part;
            } else if (/^(nowrap|wrap|wrap-reverse)$/.test(part)) {
              out.wrap = part;
            }
          }
        }
      }
    }
  }
  return out;
};

// The value the matching stylesheet rules declare for a property, '' when
// none does: an !important declaration wins, then the last one. The flex
// shorthand counts for its grow and shrink parts.
const declared = (el: Element, prop: string) => {
  let out = '';
  let important = false;
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSStyleRule) || !matches(el, rule.selectorText)) {
        continue;
      }
      for (const name of Array.from(rule.style)) {
        const isImportant = rule.style.getPropertyPriority(name) === 'important';
        if (important && !isImportant) {
          continue;
        }
        const value = rule.style.getPropertyValue(name);
        if (name === prop) {
          out = value;
          important = isImportant;
        } else if (name === 'flex' && (prop === 'flex-grow' || prop === 'flex-shrink')) {
          out = value.split(/\s+/)[prop === 'flex-grow' ? 0 : 1] ?? out;
          important = isImportant;
        }
      }
    }
  }
  return out;
};

// #722: each status mapping is one row: threshold, color, remove. The rows
// used the section style (flex-flow: column), which put the three on lines
// of their own and stretched the remove button into a full-width red bar.
// jsdom has no layout, so the test pins the flex rules the row is drawn by:
// a row whose parts keep their own size.
test('a status mapping keeps threshold, color and remove on one row', async () => {
  const initial = getData(theme);
  initial.nodes.find((n) => n.label === 'Node A')!.statusValueMappings = [
    { value: 0, color: '#ff0000' },
    { value: 1, color: '#00ff00' },
  ];
  render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
  await openStatusSection();
  // Grafana's options pane grows any input that follows a label
  // (label + div:has(input)) from a selector more specific than the row's;
  // added last, this stand-in wins the same way.
  const pane = document.createElement('style');
  pane.textContent = 'label + div { flex-grow: 1; flex-shrink: 1; flex-basis: 140px; }';
  document.head.appendChild(pane);

  const removes = [1, 2].map((n) => screen.getByRole('button', { name: `Remove threshold mapping ${n}` }));
  // each threshold input stays labelled, now by a plain label beside it
  const thresholds = screen.getAllByLabelText('Threshold (≥)');
  expect(thresholds.map((t) => (t as HTMLInputElement).value)).toEqual(['0', '1']);
  for (const [k, remove] of removes.entries()) {
    const row = remove.parentElement!;
    expect(row).toContainElement(thresholds[k]);
    // the threshold, the color and the remove button share the row
    expect(within(row).getByText('Threshold (≥)')).toBeInTheDocument();
    expect(within(row).getByText('Color:')).toBeInTheDocument();
    expect(flexOf(row).direction).toBe('row');
    // no part stretches or shrinks: a stretched remove button was the red
    // bar, a shrunk threshold field puts its input under its label
    for (const part of Array.from(row.children)) {
      expect(declared(part, 'flex-grow')).toBe('0');
      expect(declared(part, 'flex-shrink')).toBe('0');
    }
  }
  pane.remove();
});

// #722: the node's down-status color is named like the link's and the zone's
// ("Down Color"). It read "StatusDown Color:", two words run together.
test('the node status section names its color "Down Color:"', async () => {
  render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);
  await openStatusSection();

  expect(screen.getByText('Down Color:')).toBeInTheDocument();
  expect(screen.queryByText(/StatusDown/)).toBeNull();
});

// #225: form updates must deliver new object references, not mutations of
// props.value.
test('position change delivers a new weathermap and node reference (#225)', async () => {
  const initial = getData(theme);
  const before = JSON.parse(JSON.stringify(initial));
  const spy = jest.fn();
  const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);
  const picker = screen.getAllByRole('combobox')[0];
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));

  fireEvent.change(container.querySelector('input[name="X"]')!, { target: { value: '321' } });

  const updated = spy.mock.calls[spy.mock.calls.length - 1][0];
  expect(updated).not.toBe(initial);
  expect(updated.nodes).not.toBe(initial.nodes);
  const idx = updated.nodes.findIndex((n: { label?: string }) => n.label === 'Node A');
  expect(updated.nodes[idx]).not.toBe(initial.nodes[idx]);
  expect(updated.nodes[idx].position[0]).toBe(321);
  // The original object is untouched.
  expect(initial).toEqual(before);
});

// #225 follow-up (review): color/status/connection handlers must also deliver
// new references.
test('node color change delivers new node and colors references (#225)', async () => {
  const initial = getData(theme);
  const before = JSON.parse(JSON.stringify(initial));
  const spy = jest.fn();
  render(<Harness initial={initial} onChangeSpy={spy} />);
  const picker = screen.getAllByRole('combobox')[0];
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));

  // The apply-to-all button (inside the Colors collapse) exercises the bulk
  // path without opening color pickers.
  fireEvent.click(screen.getByText('Colors'));
  fireEvent.click(screen.getByText(/Apply to All/i));

  const updated = spy.mock.calls[spy.mock.calls.length - 1][0];
  expect(updated).not.toBe(initial);
  expect(updated.nodes).not.toBe(initial.nodes);
  expect(updated.nodes[0]).not.toBe(initial.nodes[0]);
  expect(updated.nodes[0].colors).not.toBe(initial.nodes[0].colors);
  expect(initial).toEqual(before);
});

test('toggling Use As Connection keeps the node label (#282)', async () => {
  const spy = jest.fn();
  const initial = getData(theme);
  render(<Harness initial={initial} onChangeSpy={spy} />);

  // Select Node A and open the Advanced section.
  const picker = screen.getAllByRole('combobox')[0];
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));
  fireEvent.click(screen.getByText('Advanced'));

  // Toggle "Use As Connection (BETA)".
  let el: HTMLElement | null = screen.getByText('Use As Connection (BETA)');
  while (el && !el.querySelector('input')) {
    el = el.parentElement;
  }
  const toggle = el!.querySelector('input') as HTMLInputElement;
  fireEvent.click(toggle);

  const updated = spy.mock.calls[spy.mock.calls.length - 1][0];
  const nodeA = updated.nodes.find((n: { label?: string }) => n.label === 'Node A');
  // The node keeps its label (not renamed to "C0") and becomes a connection.
  expect(nodeA).toBeDefined();
  expect(nodeA.isConnection).toBe(true);
});

test('a newly added node gets its own colors object (#281)', () => {
  const spy = jest.fn();
  const initial = getData(theme);
  render(<Harness initial={initial} onChangeSpy={spy} />);

  fireEvent.click(screen.getByText('Add Node'));

  const updated = spy.mock.calls[spy.mock.calls.length - 1][0];
  const newNode = updated.nodes[updated.nodes.length - 1];
  // Same values as the first node, but a distinct object — so editing one
  // node's color can never affect another (#281).
  expect(newNode.colors).toEqual(updated.nodes[0].colors);
  expect(newNode.colors).not.toBe(updated.nodes[0].colors);
});

// UX review: Add Node made a node called "Test Label" in the middle of the
// view, on top of the link between the two default nodes. A new node is now
// "Node 3", "Node 4", …, placed beside the selected (else the last) node, and
// more clicks spread round that node rather than stacking in a column.
describe('Add Node', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  const clearOfOthers = (wm: Weathermap, added: Weathermap['nodes'][number]) =>
    wm.nodes
      .filter((n) => n.id !== added.id)
      .every((n) => Math.hypot(n.position[0] - added.position[0], n.position[1] - added.position[1]) >= 60);

  const distance = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  test('names the node "Node 3" and places it beside the last node, not in the middle', () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />); // Node A (200, 300), Node B (400, 300)
    fireEvent.click(screen.getByText('Add Node'));

    const added = lastValue(spy).nodes[2];
    expect(added.label).toBe('Node 3');
    // One step from Node B, on its side away from Node A.
    expect(added.position).toEqual([500, 300]);
    expect(clearOfOthers(lastValue(spy), added)).toBe(true);
  });

  test('more clicks spread "Node 4" and "Node 5" round the same node, not in a column', () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    fireEvent.click(screen.getByText('Add Node'));
    fireEvent.click(screen.getByText('Add Node'));
    fireEvent.click(screen.getByText('Add Node'));

    const wm = lastValue(spy);
    const [, b, n3, n4, n5] = wm.nodes;
    expect([n4.label, n5.label]).toEqual(['Node 4', 'Node 5']);
    for (const added of [n3, n4, n5]) {
      expect(distance(added.position, b.position)).toBeCloseTo(100, 0);
      expect(clearOfOthers(wm, added)).toBe(true);
    }
    // Three different directions from Node B.
    const direction = (n: typeof b) =>
      Math.round((Math.atan2(n.position[1] - b.position[1], n.position[0] - b.position[0]) * 4) / Math.PI);
    expect(new Set([n3, n4, n5].map(direction)).size).toBe(3);
  });

  test('goes beside the selected node', async () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    await pickOption('Select a node', 'Node A');
    fireEvent.click(screen.getByText('Add Node'));
    // One step from Node A, on its side away from Node B.
    expect(lastValue(spy).nodes[2].position).toEqual([100, 300]);
  });

  // A saved position that can't be read stays as saved (#339, #654), and the
  // panel draws the node at 0 (finitePosition). Add Node read position[0] of
  // it and threw.
  test.each([
    ['null', null],
    ['missing', undefined],
  ])('beside a last node whose saved position is %s, it goes one step from where the node is drawn', (_, saved) => {
    const initial = getData(theme); // Node A (200, 300), Node B (400, 300)
    (initial.nodes[1] as unknown as { position: unknown }).position = saved;
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);
    fireEvent.click(screen.getByText('Add Node'));

    const wm = lastValue(spy);
    expect(wm.nodes[2].label).toBe('Node 3');
    expect(distance(wm.nodes[2].position, [0, 0])).toBeCloseTo(100, 0);
    expect(clearOfOthers({ ...wm, nodes: [wm.nodes[0], wm.nodes[2]] }, wm.nodes[2])).toBe(true);
    // Node B keeps its saved position.
    expect(wm.nodes[1].position).toBe(saved);
  });
});

test('node padding sliders allow values above the old 50 cap (#279)', async () => {
  const spy = jest.fn();
  const initial = getData(theme);
  render(<Harness initial={initial} onChangeSpy={spy} />);

  // Pick "Node A", then expand the Padding section.
  const picker = screen.getAllByRole('combobox')[0];
  fireEvent.keyDown(picker, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));
  fireEvent.click(screen.getByText('Padding'));

  // Both padding sliders advertise the raised bound, so typed values up to
  // 200 no longer snap back to 50.
  const sliders = screen.getAllByRole('slider').filter((el) => el.getAttribute('aria-valuemax') !== null);
  const maxes = sliders.map((el) => el.getAttribute('aria-valuemax'));
  expect(maxes).toEqual(expect.arrayContaining(['200']));
  expect(maxes).not.toContain('50');
});

// Dashboard link and custom icon source handlers: they clone before writing
// (#233), and keep what is typed while saying when it can't be used (#722).
describe('node link and icon URL inputs (#233, #133, #722)', () => {
  // Resolve Node A by label, as the picker does, not by fixture order.
  const nodeA = (wm: Weathermap) => wm.nodes.find((n) => n.label === 'Node A')!;
  const lastNodeA = (spy: jest.Mock) => nodeA(spy.mock.calls[spy.mock.calls.length - 1][0]);

  const selectNodeA = async () => {
    const picker = screen.getAllByRole('combobox')[0];
    fireEvent.keyDown(picker, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByText('Node A'));
  };

  // #233 (d96e5a6): the dashboard link handler wrote into the frozen
  // props.value, which throws in the harness and never reaches onChange.
  test('dashboard link change delivers a new weathermap', async () => {
    const initial = getData(theme);
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);
    await selectNodeA();

    fireEvent.change(container.querySelector('input[name="Dashboard link"]')!, { target: { value: '/d/abc' } });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).not.toBe(initial);
    expect(lastNodeA(spy).dashboardLink).toBe('/d/abc');
  });

  // #133 refused an unsafe address by saving '' on every keystroke, which
  // erased the field mid-typing: "localhost:" reads as a scheme, so typing
  // localhost:3000/d/abc lost everything at the colon (#722). The field now
  // keeps the text, marks it invalid and says why; the panel sanitizes the
  // saved text where it opens a link or draws an icon, so nothing unsafe is
  // followed (WeathermapPanel.hostile.test.tsx).
  const expectKept = (input: Element, value: string) => {
    expect(input).toHaveValue(value);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(/^Use an http\(s\) address or a path such as /);
  };
  const expectValid = (input: Element) => {
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(/^Use an http\(s\) address/)).toBeNull();
  };

  test('dashboard link keeps what is typed, and says when the panel will not use it', async () => {
    const spy = jest.fn();
    const { container } = render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    await selectNodeA();
    const link = container.querySelector('input[name="Dashboard link"]')!;

    for (const typed of ['localhost:', 'localhost:3000/d/abc', 'javascript:alert(1)', '//evil.example/x']) {
      fireEvent.change(link, { target: { value: typed } });
      expect(lastNodeA(spy).dashboardLink).toBe(typed);
      expectKept(link, typed);
    }
    expect(screen.getByRole('alert')).toHaveTextContent('Use an http(s) address or a path such as /d/abc.');

    fireEvent.change(link, { target: { value: 'https://grafana.example/d/x' } });
    expect(lastNodeA(spy).dashboardLink).toBe('https://grafana.example/d/x');
    expectValid(link);
  });

  const withCustomIcon = (src = '') => {
    const initial = getData(theme);
    nodeA(initial).nodeIcon = {
      src,
      name: 'custom_icon',
      size: { width: 40, height: 40 },
      padding: { vertical: 0, horizontal: 0 },
      drawInside: false,
    };
    return initial;
  };

  // The custom icon source only renders when the node's icon is the
  // "custom_icon" choice.
  test('custom icon source keeps what is typed, and says when the panel will not use it', async () => {
    const spy = jest.fn();
    const { container } = render(<Harness initial={withCustomIcon()} onChangeSpy={spy} />);
    await selectNodeA();
    fireEvent.click(screen.getByText('Icon'));
    const src = container.querySelector('input[name="iconImageURL"]')!;

    for (const typed of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zy8+', '//evil.example/x.svg']) {
      fireEvent.change(src, { target: { value: typed } });
      expect(lastNodeA(spy).nodeIcon!.src).toBe(typed);
      expectKept(src, typed);
    }

    fireEvent.change(src, { target: { value: 'https://grafana.example/icon.svg' } });
    expect(lastNodeA(spy).nodeIcon!.src).toBe('https://grafana.example/icon.svg');
    expectValid(src);
  });

  // A custom icon that does not load drew nothing, and the editor said
  // nothing (#722). The editor now tries the address once typing pauses.
  describe('a custom icon that does not load', () => {
    const realImage = window.Image;
    let tried: string[] = [];
    beforeEach(() => {
      tried = [];
      // jsdom loads no images: this one fails for any address with "missing"
      // in it and loads any other.
      window.Image = class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(value: string) {
          tried.push(value);
          setTimeout(() => (value.includes('missing') ? this.onerror?.() : this.onload?.()), 0);
        }
      } as unknown as typeof Image;
    });
    afterEach(() => {
      window.Image = realImage;
    });

    const openIcon = async (src: string) => {
      render(<Harness initial={withCustomIcon(src)} onChangeSpy={jest.fn()} />);
      await selectNodeA();
      fireEvent.click(screen.getByText('Icon'));
      return document.querySelector('input[name="iconImageURL"]')!;
    };

    test('gets a warning beside its field', async () => {
      const input = await openIcon('/public/img/missing.svg');
      const warning = await screen.findByText('This icon did not load. Check the address.', {}, { timeout: 3000 });
      expect(warning.closest('[role="status"]')).not.toBeNull();
      expect(input).toHaveAccessibleDescription('This icon did not load. Check the address.');
      expect(tried).toEqual(['/public/img/missing.svg']);
    });

    test('an icon that loads gets none', async () => {
      await openIcon('/public/img/icon.svg');
      await waitFor(() => expect(tried).toEqual(['/public/img/icon.svg']), { timeout: 3000 });
      await act(() => new Promise((r) => setTimeout(r, 50)));
      expect(screen.queryByText(/did not load/)).toBeNull();
    });

    test('an address the panel will not use is never tried', async () => {
      await openIcon('javascript:alert(1)');
      await act(() => new Promise((r) => setTimeout(r, 900)));
      expect(tried).toEqual([]);
      expect(screen.queryByText(/did not load/)).toBeNull();
    });
  });
});

// #54 (4168874): the status query dropdown must name each frame against ALL
// frames. With two datasources Grafana prefixes the frame name ("Prometheus
// value"); a name computed against the frame alone is a bare "value" for
// both, which the map can't bind and the user can't tell apart.
test('the status query dropdown offers the frame-prefixed names the map binds (#54)', async () => {
  const frame = (name: string) =>
    toDataFrame({
      name,
      fields: [
        { name: 'time', type: FieldType.time, values: [1000] },
        { name: 'value', type: FieldType.number, values: [1] },
      ],
    });
  render(
    <Harness initial={getData(theme)} onChangeSpy={jest.fn()} data={[frame('Prometheus'), frame('ClickHouse')]} />
  );
  await openStatusSection();

  let control: HTMLElement | null = screen.getByText('Select query');
  while (control && !control.querySelector('[role="combobox"]')) {
    control = control.parentElement;
  }
  fireEvent.keyDown(control!.querySelector('[role="combobox"]')!, { key: 'ArrowDown' });

  const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
  expect(options).toEqual(['Prometheus value', 'ClickHouse value']);
});

// #390: Delete Node deletes the links attached to the node, and must release
// the anchor slots those links held on the nodes that survive, the same way
// LinkForm's removeLink does. Links are spread across an anchor by numLinks,
// so a stale count keeps the old spacing.
describe('Delete Node releases anchor slots on the surviving nodes (#390)', () => {
  // A, B and C with links A-B, A-C and B-C. generateBasicLink puts side A on
  // the Right anchor and side Z on the Left anchor.
  const triangle = () => {
    const wm = getData(theme); // A-B, with A.Right = 1 and B.Left = 1
    const [a, b] = wm.nodes;
    const c = generateBasicNode('Node C', [300, 450], theme);
    wm.nodes.push(c);
    wm.links.push(generateBasicLink([a, c]), generateBasicLink([b, c]));
    a.anchors[Anchor.Right].numLinks = 2; // A-B, A-C
    b.anchors[Anchor.Right].numLinks = 1; // B-C
    c.anchors[Anchor.Left].numLinks = 2; // A-C, B-C
    return wm;
  };

  const removeNode = async (label: string) => {
    const picker = screen.getAllByRole('combobox')[0];
    fireEvent.keyDown(picker, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByText(label));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Node' }));
    await confirmDelete();
  };

  const counts = (wm: Weathermap) =>
    Object.fromEntries(wm.nodes.map((n) => [n.label, [Anchor.Left, Anchor.Right].map((k) => n.anchors[k].numLinks)]));

  test('removing C decrements the anchors its links used on A and B', async () => {
    const spy = jest.fn();
    render(<Harness initial={triangle()} onChangeSpy={spy} />);
    await removeNode('Node C');

    const next: Weathermap = spy.mock.calls[spy.mock.calls.length - 1][0];
    expect(next.nodes.map((n) => n.label)).toEqual(['Node A', 'Node B']);
    expect(next.links.map((l) => l.nodes.map((n) => n.label))).toEqual([['Node A', 'Node B']]);
    // [Left, Right]: A keeps only A-B on its Right; B keeps A-B on its Left
    // and loses B-C on its Right.
    expect(counts(next)).toEqual({ 'Node A': [0, 1], 'Node B': [1, 0] });
  });

  test('a saved map missing an anchor entry still removes the node', async () => {
    const spy = jest.fn();
    const wm = triangle();
    // Hand-edited / partial saved maps must not crash the editor.
    delete (wm.nodes[0].anchors as Partial<(typeof wm.nodes)[0]['anchors']>)[Anchor.Right];
    render(<Harness initial={wm} onChangeSpy={spy} />);
    await removeNode('Node C');

    const next: Weathermap = spy.mock.calls[spy.mock.calls.length - 1][0];
    expect(next.nodes.map((n) => n.label)).toEqual(['Node A', 'Node B']);
    expect(next.nodes[1].anchors[Anchor.Right].numLinks).toBe(0);
  });

  test('partial saved links (missing endpoints or a side) do not crash removal', async () => {
    const spy = jest.fn();
    const wm = triangle();
    const [a, , c] = wm.nodes;
    type SavedLink = Weathermap['links'][number];
    const noEndpoints = { ...generateBasicLink([a, c]), id: 'no-endpoints', nodes: [] } as unknown as SavedLink;
    const onlyC = { ...generateBasicLink([a, c]), id: 'only-c', nodes: [c] } as unknown as SavedLink;
    const noZSide = generateBasicLink([a, c]);
    noZSide.id = 'no-z-side';
    delete (noZSide.sides as Partial<SavedLink['sides']>).Z;
    wm.links.push(noEndpoints, onlyC, noZSide);
    a.anchors[Anchor.Right].numLinks = 3; // A-B, A-C, and the A side of no-z-side
    render(<Harness initial={wm} onChangeSpy={spy} />);
    await removeNode('Node C');

    const next: Weathermap = spy.mock.calls[spy.mock.calls.length - 1][0];
    // The endpoint-less link never touched C, so it stays; the other two go.
    expect(next.links.map((l) => l.id)).toEqual(['nw-link-0', 'no-endpoints']);
    expect(counts(next)).toEqual({ 'Node A': [0, 1], 'Node B': [1, 0] });
  });

  test('an already-drifted count stays at 0 instead of going negative', async () => {
    const spy = jest.fn();
    const wm = triangle();
    wm.nodes[1].anchors[Anchor.Right].numLinks = 0; // B: B-C not counted
    render(<Harness initial={wm} onChangeSpy={spy} />);
    await removeNode('Node C');

    const next: Weathermap = spy.mock.calls[spy.mock.calls.length - 1][0];
    expect(counts(next)).toEqual({ 'Node A': [0, 1], 'Node B': [1, 0] });
  });
});

// Delete Node and Clear All rebuild both the node and the link lists. The
// harness freezes props.value, so a write into it throws, and the frozen
// original must come out unchanged.
describe('removing nodes', () => {
  // Node A links to B and to C; the B-C link does not touch A.
  const threeNodeMap = () => {
    const wm = getData(theme);
    const [a, b] = wm.nodes;
    const c = generateBasicNode('Node C', [300, 450], theme);
    wm.nodes.push(c);
    wm.links.push({ ...generateBasicLink([b, c]), id: 'link-b-c' }, { ...generateBasicLink([a, c]), id: 'link-a-c' });
    return wm;
  };
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];

  test('Delete Node deletes the node and only the links attached to it', async () => {
    const initial = threeNodeMap();
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);
    fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' });
    fireEvent.click(await screen.findByText('Node A'));

    fireEvent.click(screen.getByRole('button', { name: /Delete Node/ }));
    await confirmDelete();

    expect(spy).toHaveBeenCalledTimes(1);
    const updated = lastValue(spy);
    expect(updated).not.toBe(initial);
    expect(updated.nodes.map((n) => n.label)).toEqual(['Node B', 'Node C']);
    expect(updated.links.map((l) => l.id)).toEqual(['link-b-c']);
    // The frozen original still holds every node and link.
    expect(initial.nodes.map((n) => n.label)).toEqual(['Node A', 'Node B', 'Node C']);
    expect(initial.links.map((l) => l.id)).toEqual(['nw-link-0', 'link-b-c', 'link-a-c']);
  });

  test('Clear All removes every node and link', async () => {
    const initial = threeNodeMap();
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);

    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    await confirmDelete();

    expect(spy).toHaveBeenCalledTimes(1);
    const updated = lastValue(spy);
    expect(updated).not.toBe(initial);
    expect(updated.nodes).toEqual([]);
    expect(updated.links).toEqual([]);
    expect(updated.settings).toEqual(initial.settings);
    expect(initial.nodes).toHaveLength(3);
    expect(initial.links).toHaveLength(3);
  });
});

// UX review: Clear All deleted every node and link, and Remove Node (now Delete Node) a node and
// its links, on one click with nothing to say so. Both now ask first, saying
// exactly what goes, and Cancel deletes nothing. A deleted node no longer
// lingers in the node picker.
describe('deleting nodes asks first', () => {
  const threeNodeMap = () => {
    const wm = getData(theme);
    const [a, b] = wm.nodes;
    const c = generateBasicNode('Node C', [300, 450], theme);
    wm.nodes.push(c);
    wm.links.push({ ...generateBasicLink([b, c]), id: 'link-b-c' }, { ...generateBasicLink([a, c]), id: 'link-a-c' });
    return wm;
  };
  const selectNode = async (label: string) => {
    fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' });
    fireEvent.click(await screen.findByText(label));
  };

  test('Clear All names the node and link counts, and Cancel keeps everything', async () => {
    const spy = jest.fn();
    render(<Harness initial={threeNodeMap()} onChangeSpy={spy} />);

    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Clear all nodes')).toBeInTheDocument();
    expect(within(dialog).getByText('Clear 3 nodes and 3 links?')).toBeInTheDocument();
    cancelDelete();
    expect(spy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    await confirmDelete();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].nodes).toEqual([]);
  });

  test('Clear All on a map with nodes but no links counts only the nodes', () => {
    const wm = getData(theme);
    wm.links = [];
    render(<Harness initial={wm} onChangeSpy={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    expect(within(screen.getByRole('dialog')).getByText('Clear 2 nodes?')).toBeInTheDocument();
  });

  test('Clear All has nothing to delete on an empty map', () => {
    const wm = getData(theme);
    wm.nodes = [];
    wm.links = [];
    render(<Harness initial={wm} onChangeSpy={jest.fn()} />);
    expect(screen.getByRole('button', { name: /Clear All/ })).toBeDisabled();
  });

  test('Delete Node names the node and how many links go with it, and Cancel keeps them', async () => {
    const spy = jest.fn();
    render(<Harness initial={threeNodeMap()} onChangeSpy={spy} />);
    await selectNode('Node A');

    fireEvent.click(screen.getByRole('button', { name: /Delete Node/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Delete node')).toBeInTheDocument();
    expect(within(dialog).getByText('Delete Node A and its 2 links?')).toBeInTheDocument();
    cancelDelete();
    expect(spy).not.toHaveBeenCalled();
  });

  test('Delete Node on a node without links names only the node', async () => {
    const wm = threeNodeMap();
    wm.links = [];
    render(<Harness initial={wm} onChangeSpy={jest.fn()} />);
    await selectNode('Node C');
    fireEvent.click(screen.getByRole('button', { name: /Delete Node/ }));
    expect(within(screen.getByRole('dialog')).getByText('Delete Node C?')).toBeInTheDocument();
  });

  test.each([
    ['Delete Node', /Delete Node/],
    ['Clear All', /Clear All/],
  ])('after %s the node picker no longer shows the deleted node (#552)', async (_, button) => {
    render(<Harness initial={threeNodeMap()} onChangeSpy={jest.fn()} />);
    await selectNode('Node A');
    expect(screen.getByText('Node A')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: button }));
    await confirmDelete();

    expect(screen.queryByText('Node A')).not.toBeInTheDocument();
    expect(screen.getByText('Select a node')).toBeInTheDocument();
  });

  // The map can lose a node without the node editor, as when a VIA is removed
  // by right-clicking it on the map. The picker follows the map.
  test('a node removed outside the node editor leaves the picker too', async () => {
    const wm = threeNodeMap();
    const props = (value: Weathermap) =>
      ({
        value,
        onChange: jest.fn(),
        context: { data: [] },
        item: { settings: { placeholder: '' } },
      }) as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
    const { rerender } = render(<NodeForm {...props(wm)} />);
    await selectNode('Node A');
    expect(screen.getByText('Node A')).toBeInTheDocument();

    rerender(<NodeForm {...props({ ...wm, nodes: wm.nodes.filter((n) => n.label !== 'Node A'), links: [] })} />);

    expect(screen.queryByText('Node A')).not.toBeInTheDocument();
    expect(screen.getByText('Select a node')).toBeInTheDocument();
  });
});

// UX review: when a confirm dialog closed, focus fell to the page body. It
// returns to the button that opened the dialog after Cancel or Escape, and
// moves to Add Node after a delete (the button is then disabled or gone).
describe('focus after a delete dialog', () => {
  const selectNode = async (label: string) => {
    fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' });
    fireEvent.click(await screen.findByText(label));
  };

  test('Cancel returns focus to Clear All', async () => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Clear All/ }));
    cancelDelete();
    await waitFor(() => expect(screen.getByRole('button', { name: /Clear All/ })).toHaveFocus());
  });

  test('Escape returns focus to Delete Node and keeps the node', async () => {
    const spy = jest.fn();
    render(<Harness initial={getData(theme)} onChangeSpy={spy} />);
    await selectNode('Node A');
    fireEvent.click(screen.getByRole('button', { name: /Delete Node/ }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(spy).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /Delete Node/ })).toHaveFocus());
  });

  test.each([
    ['Clear All', /Clear All/, false],
    ['Delete Node', /Delete Node/, true],
  ])('after %s, focus moves to Add Node', async (_, button, select) => {
    render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);
    if (select) {
      await selectNode('Node A');
    }
    fireEvent.click(screen.getByRole('button', { name: button }));
    await confirmDelete();
    await waitFor(() => expect(screen.getByRole('button', { name: /Add Node/ })).toHaveFocus());
  });
});

// Every control in the form, driven once against a deep-frozen value: none may
// throw, and each onChange must carry a new object that differs from the one
// it replaced (#225, #233). The count is how many controls must deliver a
// change, so a handler that stops calling onChange fails too. The sweep runs
// in parts so each fits its timeout (#621). See src/test/editorSweep.tsx.
describe('every NodeForm control delivers new state without mutating props.value', () => {
  const sweep = sweepInParts(
    {
      Form: NodeForm,
      initial: richMap,
      setup: async () => {
        await pickOption('Select a node', 'Node A');
        openSections('Icon', 'Padding', 'Status', 'Tooltip', 'Advanced', 'Colors');
      },
    },
    4
  );
  test.each(sweep.parts)(
    'controls, part %i of 4',
    async (n) => {
      expect(await sweep.run(n)).toEqual([]);
    },
    SWEEP_PART_TIMEOUT
  );

  test('each control delivers a change, or is one of the known silent ones', () => {
    const { changed, silent } = sweep.totals();
    // Pinned exactly: a control that stops delivering moves into `silent`, a
    // removed one lowers the count, and a new one has to be classified here.
    // The node picker only chooses which node to edit, the section buttons only expand, and Lock Aspect Ratio is local UI state.
    expect(silent).toEqual([
      'select "Node to edit"',
      'button "Icon"',
      'toggle "nwm-node-lock-aspect-0"',
      'button "Padding"',
      'button "Status"',
      'button "Tooltip"',
      'button "Advanced"',
      'button "Colors"',
      // Only expand the generators (#267, #319), whose own controls are
      // covered with a frozen map in PortGridForm.test.tsx and
      // RackElevationForm.test.tsx.
      'button "Generate Port Grid"',
      'button "Generate Rack Elevation"',
    ]);
    // Two new override selects, one for status and one for the fixture metric,
    // the node's Missing Data Shows As (#568), and the fixture metric's
    // Decimals and Add Value Mapping (#557).
    expect(changed).toHaveLength(50);
  });
});

// Grafana's UnitPicker gives its input no id or name up to 12.x, so a label
// beside it doesn't name it and screen readers read its placeholder, "Choose".
test('a node metric units picker is named by its label, not by its placeholder', async () => {
  const initial = getData(theme);
  initial.nodes[0].tooltipMetrics = [{ label: 'Loss', query: 'loss' }];
  render(<Harness initial={initial} onChangeSpy={jest.fn()} />);
  await openStatusSection();
  fireEvent.click(screen.getByText('Tooltip'));
  expect(screen.getByRole('textbox', { name: 'Metric 1 Units' })).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'Choose' })).toBeNull();
});

test('node metric and status Value Display Mode overrides save independently and clear to default', async () => {
  const spy = jest.fn();
  const initial = getData(theme);
  initial.settings.link.valueMappingMode = 'min';
  initial.nodes[0].tooltipMetrics = [{ label: 'Loss', query: 'loss' }];
  render(<Harness initial={initial} onChangeSpy={spy} />);
  await openStatusSection();
  fireEvent.click(screen.getByText('Tooltip'));
  expect(spy).not.toHaveBeenCalled();
  const pickMode = async (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByLabelText(label), { key: 'ArrowDown' });
    const menu = await screen.findByLabelText('Select options menu');
    fireEvent.click(within(menu).getByText(option));
  };
  const latest = (): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  await pickMode('Metric 1 Value Display Mode', 'Max');
  expect(latest().nodes[0].tooltipMetrics![0].valueMappingMode).toBe('max');
  expect(latest().nodes[0]).not.toHaveProperty('statusValueMappingMode');
  await pickMode('Status Value Display Mode', 'Min');
  expect(latest().nodes[0].statusValueMappingMode).toBe('min');
  expect(latest().nodes[0].tooltipMetrics![0].valueMappingMode).toBe('max');
  await pickMode('Metric 1 Value Display Mode', /^Panel default/);
  expect(latest().nodes[0].tooltipMetrics![0]).not.toHaveProperty('valueMappingMode');
  await pickMode('Status Value Display Mode', /^Panel default/);
  expect(latest().nodes[0]).not.toHaveProperty('statusValueMappingMode');
});

// A saved position that can't be read stays as saved (#339, #589), and the
// panel draws the node at 0 (finitePosition). The node editor read
// position[0] of it: picking the node, or editing its label, threw and took
// the whole editor down.
describe('a node saved with a null or missing position', () => {
  const lastValue = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  const withPosition = (position: unknown) => {
    const wm = getData(theme);
    (wm.nodes[0] as unknown as { position: unknown }).position = position;
    return wm;
  };
  const positions: Array<[string, unknown]> = [
    ['null', null],
    ['missing', undefined],
  ];

  test.each(positions)('at %s, it opens in the editor with X and Y where the panel draws it', async (_, position) => {
    render(<Harness initial={withPosition(position)} onChangeSpy={jest.fn()} />);
    await pickOption('Select a node', 'Node A');
    expect(screen.getByPlaceholderText('Position X')).toHaveValue(0);
    expect(screen.getByPlaceholderText('Position Y')).toHaveValue(0);
  });

  test.each(positions)('at %s, a label edit keeps the saved position', async (_, position) => {
    const spy = jest.fn();
    render(<Harness initial={withPosition(position)} onChangeSpy={spy} />);
    await pickOption('Select a node', 'Node A');
    fireEvent.change(screen.getByDisplayValue('Node A'), { target: { value: 'Core' } });
    expect(lastValue(spy).nodes[0].label).toBe('Core');
    expect(lastValue(spy).nodes[0].position).toBe(position);
  });

  test.each(positions)(
    'at %s, setting X places the node at the new X and the Y it is drawn at',
    async (_, position) => {
      const spy = jest.fn();
      render(<Harness initial={withPosition(position)} onChangeSpy={spy} />);
      await pickOption('Select a node', 'Node A');
      fireEvent.change(screen.getByPlaceholderText('Position X'), { target: { value: '250' } });
      expect(lastValue(spy).nodes[0].position).toEqual([250, 0]);
    }
  );

  test.each(positions)('at %s, Duplicate puts the copy beside where the node is drawn', async (_, position) => {
    const spy = jest.fn();
    render(<Harness initial={withPosition(position)} onChangeSpy={spy} />);
    await pickOption('Select a node', 'Node A');
    fireEvent.click(screen.getByRole('button', { name: /Duplicate/ }));
    const wm = lastValue(spy);
    expect(wm.nodes[wm.nodes.length - 1].position).toEqual([20, 20]);
    expect(wm.nodes[0].position).toBe(position);
  });

  // Duplicate is 20 px right and down from where the source is drawn: from
  // its saved position when that reads, and per coordinate when only one does.
  test.each([
    ['(200, 300)', [200, 300], [220, 320]],
    ['[NaN, 300]', [NaN, 300], [20, 320]],
  ])('a node at %s duplicates to 20 px right and down from where it is drawn', async (_, position, expected) => {
    const spy = jest.fn();
    render(<Harness initial={withPosition(position)} onChangeSpy={spy} />);
    await pickOption('Select a node', 'Node A');
    fireEvent.click(screen.getByRole('button', { name: /Duplicate/ }));
    const wm = lastValue(spy);
    expect(wm.nodes[wm.nodes.length - 1].position).toEqual(expected);
    expect(wm.nodes[0].position).toEqual(position);
  });
});

// A link keeps a copy of each end node (link.nodes). A node edit put a new
// node in the map and left those copies alone, so a renamed node's links kept
// its old label in the saved map, and the link editor showed it.
describe("a node edit keeps its links' copies of it in step", () => {
  // As saved: a JSON round trip, so the copies are objects of their own. A
  // second link, B to A, puts Node A at both ends of a link; a third node and
  // link that don't touch Node A are the control.
  const saved = (): Weathermap => {
    const wm = richMap();
    const c = { ...generateBasicNode('Node C', [600, 300], theme), id: 'node-c' };
    wm.nodes.push(c);
    wm.links.push({ ...generateBasicLink([wm.nodes[1], c]), id: 'link-b-c' });
    return JSON.parse(JSON.stringify(wm));
  };
  const last = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  const pickNodeA = async () => {
    fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' });
    fireEvent.click(await screen.findByText('Node A'));
  };

  test('renaming a node renames it at every link end it is', async () => {
    const initial = saved();
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);
    await pickNodeA();
    fireEvent.change(container.querySelector('input[name="label"]')!, { target: { value: 'SW-CORE' } });

    const out = JSON.parse(JSON.stringify(last(spy))) as Weathermap;
    const ends = out.links.flatMap((l) => l.nodes.filter((n) => n.id === initial.nodes[0].id));
    // Node A is at an end of the first two links: A of one, Z of the other.
    expect(ends).toHaveLength(2);
    expect(ends.map((n) => n.label)).toEqual(['SW-CORE', 'SW-CORE']);
  });

  test('making a node a VIA marks it a VIA at its link ends', async () => {
    const initial = saved();
    const spy = jest.fn();
    render(<Harness initial={initial} onChangeSpy={spy} />);
    await pickNodeA();
    fireEvent.click(screen.getByText('Advanced'));
    let el: HTMLElement | null = screen.getByText('Use As Connection (BETA)');
    while (el && !el.querySelector('input')) {
      el = el.parentElement;
    }
    fireEvent.click(el!.querySelector('input')!);

    const out = last(spy);
    const ends = out.links.flatMap((l) => l.nodes.filter((n) => n.id === initial.nodes[0].id));
    expect(ends.map((n) => n.isConnection)).toEqual([true, true]);
  });

  // Control: a link that doesn't end at the edited node saves as it was.
  test('a link that does not end at the edited node is left as it was', async () => {
    const initial = saved();
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);
    await pickNodeA();
    fireEvent.change(container.querySelector('input[name="label"]')!, { target: { value: 'SW-CORE' } });

    const out = last(spy);
    const bc = (wm: Weathermap) => JSON.stringify(wm.links.find((l) => l.id === 'link-b-c'));
    expect(bc(out)).toBe(bc(initial));
  });

  // A map saved before this fix: another link holds a stale copy of Node B
  // (an old label and position). An edit to Node A, which that link doesn't
  // touch, refreshes it too, so the saved map is in step after any edit.
  test('an edit to one node refreshes a stale copy on a link it is not on', async () => {
    const initial = saved();
    const bc = initial.links.find((l) => l.id === 'link-b-c')!;
    bc.nodes[0] = { ...bc.nodes[0], label: 'OLD-B', position: [0, 0] };
    const nodeB = initial.nodes[1];
    const spy = jest.fn();
    const { container } = render(<Harness initial={initial} onChangeSpy={spy} />);
    await pickNodeA();
    fireEvent.change(container.querySelector('input[name="label"]')!, { target: { value: 'SW-CORE' } });

    const [b] = last(spy).links.find((l) => l.id === 'link-b-c')!.nodes;
    expect([b.id, b.label, b.position]).toEqual([nodeB.id, 'Node B', nodeB.position]);
  });
});

// Missing data shows as (#568): a node can override the panel's choice for its
// status. "Panel default" saves nothing and names what it resolves to.
test('a node overrides Missing Data Shows As, and Panel default clears it', async () => {
  const spy = jest.fn();
  const initial = getData(theme);
  initial.settings.missingData = 'unknown';
  render(<Harness initial={initial} onChangeSpy={spy} />);
  await openStatusSection();
  const pick = async (option: string | RegExp) => {
    fireEvent.keyDown(screen.getByLabelText('Node Missing Data Shows As'), { key: 'ArrowDown' });
    const menu = await screen.findByLabelText('Select options menu');
    fireEvent.click(within(menu).getByText(option));
  };
  const latest = (): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
  expect(screen.getByText('Panel default (Unknown)')).toBeInTheDocument();

  await pick('Down');
  expect(latest().nodes[0].missingData).toBe('down');
  expect(latest().settings.missingData).toBe('unknown');
  await pick(/^Panel default/);
  expect(latest().nodes[0]).not.toHaveProperty('missingData');
});

test('on a map saved before the option, a node’s default reads Down', async () => {
  render(<Harness initial={getData(theme)} onChangeSpy={jest.fn()} />);
  await openStatusSection();
  expect(screen.getByText('Panel default (Down)')).toBeInTheDocument();
});
