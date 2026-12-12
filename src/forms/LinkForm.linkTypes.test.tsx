// The link editor's link type settings (#268): Link Type, Type Name (custom),
// Line Style and Value Labels. Only what the user picks is saved: a type's
// defaults are never written into the link, and the "default" choices remove
// their key, so a link set back saves exactly as before. On a link through
// VIA points every segment takes the setting. Single Direction shows a
// one-way type's default until the link sets its own, and can go back to it.
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { LinkForm } from './LinkForm';
import { Link, Weathermap } from 'types';
import { getData2, theme } from '../testData';
import { addViaToLink, handleVersionedStateUpdates } from 'utils';
import { deepFreeze } from '../test/deepFreeze';
import { pickOption } from '../test/editorSweep';

const Harness = ({ initial, onChangeSpy }: { initial: Weathermap; onChangeSpy: jest.Mock }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    // Frozen: a handler that writes into props.value throws.
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      onChangeSpy(v);
      setWm(v);
    },
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <LinkForm {...props} />;
};

const twoLinks = (mutate?: (wm: Weathermap) => void) => {
  const wm = handleVersionedStateUpdates(getData2(theme), theme);
  mutate?.(wm);
  return wm;
};
const set =
  (fields: Record<string, unknown>, i = 0) =>
  (wm: Weathermap) =>
    Object.assign(wm.links[i] as unknown as Record<string, unknown>, fields);
const last = (spy: jest.Mock): Weathermap => spy.mock.calls[spy.mock.calls.length - 1][0];
const raw = (l: Link) => l as unknown as Record<string, unknown>;

// Opens the select with this input id and picks the option with this text.
const choose = async (inputId: string, option: string | RegExp) => {
  fireEvent.keyDown(document.getElementById(inputId)!, { key: 'ArrowDown' });
  // The open menu is drawn last; other selects may show the same text closed.
  const found = await screen.findAllByText(option);
  fireEvent.click(found[found.length - 1]);
};
// The text the closed select with this input id shows.
const shown = (inputId: string) => {
  let control: HTMLElement | null = document.getElementById(inputId);
  while (control && !control.className.includes('grafana-select-value-container')) {
    control = control.parentElement;
  }
  return control?.textContent ?? '';
};
const singleDirectionSwitch = () => {
  let field: HTMLElement | null = screen.getByText('Single Direction (A → Z)');
  while (field && !field.querySelector('input[type="checkbox"]')) {
    field = field.parentElement;
  }
  return field!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
};

// Opens the editor on the first link, or the one whose picker option matches.
const openEditor = async (initial: Weathermap, spy = jest.fn(), option?: RegExp) => {
  render(<Harness initial={initial} onChangeSpy={spy} />);
  if (option) {
    await pickOption('Select a link', option);
  } else {
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
    fireEvent.click((await screen.findAllByText(/Node A/))[0]);
  }
  return spy;
};

describe('Link Type (#268)', () => {
  test('a link without a type shows None, and Default choices that name a plain link', async () => {
    await openEditor(twoLinks());
    expect(shown('nwm-link-type-0')).toBe('None');
    expect(shown('nwm-link-line-style-0')).toBe('Default (Solid)');
    expect(shown('nwm-link-value-labels-0')).toBe('Default (Shown)');
    expect(screen.queryByText('Type Name')).toBeNull();
    // Each select is named by its label, for screen readers.
    expect(screen.getByLabelText('Link Type')).toBe(document.getElementById('nwm-link-type-0'));
    expect(screen.getByLabelText('Line Style')).toBe(document.getElementById('nwm-link-line-style-0'));
    expect(screen.getByLabelText('Value Labels')).toBe(document.getElementById('nwm-link-value-labels-0'));
  });

  test('picking a type saves only the type on that link, none of its defaults', async () => {
    const initial = twoLinks();
    const spy = await openEditor(initial);
    await choose('nwm-link-type-0', 'Power');
    const next = last(spy);
    expect(next).not.toBe(initial);
    expect(raw(next.links[0]).type).toBe('power');
    // The type's one-way default is not copied in; nor its line style.
    expect(next.links[0]).not.toHaveProperty('singleDirection');
    expect(next.links[0]).not.toHaveProperty('lineStyle');
    expect(next.links[0]).not.toHaveProperty('valueLabels');
    expect(next.links[1]).not.toHaveProperty('type');
    // The defaults now name the type's.
    expect(shown('nwm-link-type-0')).toBe('Power');
    expect(shown('nwm-link-line-style-0')).toBe('Type default (Solid)');
    expect(shown('nwm-link-value-labels-0')).toBe('Type default (Shown)');
  });

  test('each option says what the type lends', async () => {
    await openEditor(twoLinks());
    fireEvent.keyDown(document.getElementById('nwm-link-type-0')!, { key: 'ArrowDown' });
    for (const description of [
      'No type: drawn as before',
      'Dashed line',
      'Solid line, one way A → Z',
      'Solid line, value labels off',
      'Dash-dot line',
      'Dotted line',
      'Solid line, named by you',
    ]) {
      expect(await screen.findByText(description)).toBeInTheDocument();
    }
  });

  test('None removes the type, and a custom name with it', async () => {
    const spy = await openEditor(twoLinks(set({ type: 'custom', typeLabel: 'Serial' })));
    await choose('nwm-link-type-0', 'None');
    expect(last(spy).links[0]).not.toHaveProperty('type');
    expect(last(spy).links[0]).not.toHaveProperty('typeLabel');
  });

  test('leaving Custom drops its name; the link keeps its own overrides', async () => {
    const spy = await openEditor(twoLinks(set({ type: 'custom', typeLabel: 'Serial', lineStyle: 'dotted' })));
    await choose('nwm-link-type-0', 'Fiber');
    expect(raw(last(spy).links[0])).toMatchObject({ type: 'fiber', lineStyle: 'dotted' });
    expect(last(spy).links[0]).not.toHaveProperty('typeLabel');
  });

  test('Custom shows Type Name, which saves the name and removes it when blank', async () => {
    const spy = await openEditor(twoLinks());
    await choose('nwm-link-type-0', 'Custom');
    const input = () => document.getElementById('nwm-link-type-label-0') as HTMLInputElement;
    fireEvent.change(input(), { target: { value: 'Dark fiber' } });
    expect(raw(last(spy).links[0])).toMatchObject({ type: 'custom', typeLabel: 'Dark fiber' });
    fireEvent.change(input(), { target: { value: '   ' } });
    expect(last(spy).links[0]).not.toHaveProperty('typeLabel');
  });

  test('a saved type the editor does not know shows None', async () => {
    await openEditor(twoLinks(set({ type: 'bogus' })));
    expect(shown('nwm-link-type-0')).toBe('None');
  });
});

describe('Line Style and Value Labels (#268)', () => {
  test("a pick saves the link's own; the default choice removes the key", async () => {
    const spy = await openEditor(twoLinks(set({ type: 'fiber' })));
    expect(shown('nwm-link-line-style-0')).toBe('Type default (Dashed)');
    await choose('nwm-link-line-style-0', 'Solid');
    expect(raw(last(spy).links[0]).lineStyle).toBe('solid');
    await choose('nwm-link-line-style-0', 'Type default (Dashed)');
    expect(last(spy).links[0]).not.toHaveProperty('lineStyle');

    await choose('nwm-link-value-labels-0', 'Hidden');
    expect(raw(last(spy).links[0]).valueLabels).toBe(false);
    await choose('nwm-link-value-labels-0', 'Shown');
    expect(raw(last(spy).links[0]).valueLabels).toBe(true);
    await choose('nwm-link-value-labels-0', 'Type default (Shown)');
    expect(last(spy).links[0]).not.toHaveProperty('valueLabels');
  });

  test("management's default is Hidden", async () => {
    await openEditor(twoLinks(set({ type: 'management' })));
    expect(shown('nwm-link-value-labels-0')).toBe('Type default (Hidden)');
  });

  test('every segment of a VIA chain takes the type and its settings', async () => {
    const wm = addViaToLink(twoLinks(), twoLinks().links[0].id, theme);
    const spy = await openEditor(wm, jest.fn(), /^Node A <> C/);
    await choose('nwm-link-type-0', 'Logical');
    await choose('nwm-link-line-style-0', 'Dashed');
    const next = last(spy);
    const chain = next.links.filter((l) => l.nodes.some((n) => n.isConnection));
    expect(chain).toHaveLength(2);
    for (const seg of chain) {
      expect(raw(seg)).toMatchObject({ type: 'logical', lineStyle: 'dashed' });
    }
    // The other link is not part of the chain.
    expect(next.links.filter((l) => !chain.includes(l)).every((l) => !('type' in l))).toBe(true);
  });
});

describe('Single Direction and a one-way type (#268)', () => {
  test("shows the Power type's one way until the link sets its own, and says so", async () => {
    await openEditor(twoLinks(set({ type: 'power' })));
    expect(singleDirectionSwitch().checked).toBe(true);
    expect(screen.getByTestId('nwm-link-direction-from-type')).toHaveTextContent('One way from the Power type.');
  });

  test("turning it off saves the link's own two-way, and Use type default goes back", async () => {
    const spy = await openEditor(twoLinks(set({ type: 'power' })));
    fireEvent.click(singleDirectionSwitch());
    expect(raw(last(spy).links[0]).singleDirection).toBe(false);
    expect(singleDirectionSwitch().checked).toBe(false);
    expect(screen.getByTestId('nwm-link-direction-override')).toHaveTextContent('Two-way: overrides the Power type.');
    fireEvent.click(screen.getByRole('button', { name: 'Use type default' }));
    expect(last(spy).links[0]).not.toHaveProperty('singleDirection');
    expect(singleDirectionSwitch().checked).toBe(true);
  });

  test('a two-way type, or no type, shows no hint', async () => {
    await openEditor(twoLinks(set({ type: 'fiber', singleDirection: true })));
    expect(screen.queryByTestId('nwm-link-direction-from-type')).toBeNull();
    expect(screen.queryByTestId('nwm-link-direction-override')).toBeNull();
    expect(singleDirectionSwitch().checked).toBe(true);
  });
});
