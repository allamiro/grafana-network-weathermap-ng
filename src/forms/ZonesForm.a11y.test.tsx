// Keyboard and screen reader use of the Zones editor (#530): every tab stop
// has a name, and deleting a zone leaves focus somewhere useful.
import React, { useState } from 'react';
import { act, fireEvent, getRoles, render, screen, waitFor, within } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { ZonesForm } from './ZonesForm';
import { Weathermap, Zone } from 'types';
import { generateBasicNode, handleVersionedStateUpdates } from 'utils';
import { getData, theme } from '../testData';
import { openSections } from '../test/editorSweep';

// The shared mock (.config/jest/mocks/react-inlinesvg.tsx) draws every icon
// as a bare <svg> and drops its props. react-inlinesvg passes them on to the
// <svg>, so here it does too: a Tooltip makes its icon a tab stop through
// those props, and the name it has (or lacks) is in them.
jest.mock('react-inlinesvg', () => {
  const ReactActual = jest.requireActual('react');
  return {
    __esModule: true,
    default: ({ src, innerRef, title, loader, ...rest }: Record<string, any>) =>
      ReactActual.createElement('svg', {
        ...rest,
        ref: innerRef,
        'data-testid': String(src).replace(/.*\/|\.svg$/g, ''),
      }),
  };
});

type Props = StandardEditorProps<Weathermap, { placeholder: string }>;

const baseMap = (zones: Zone[]): Weathermap => {
  const wm = handleVersionedStateUpdates(getData(theme), theme);
  wm.nodes[0].id = 'a';
  wm.nodes[1].id = 'b';
  wm.links = [];
  wm.nodes.push({ ...generateBasicNode('Node C', [300, 450], theme), id: 'c' });
  wm.zones = zones;
  return wm;
};

const Harness = ({ initial }: { initial: Weathermap }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: wm,
    onChange: setWm,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as Props;
  return <ZonesForm {...props} />;
};

const setup = (zones: Zone[]) => render(<Harness initial={baseMap(zones)} />);

const selectZone = async (label: string) => {
  fireEvent.keyDown(document.getElementById('nwm-zone-picker')!, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText(label, { selector: '[role="option"] *, [role="option"]' }));
};

// The elements Tab stops on.
const tabStops = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>('*')).filter(
    (el) =>
      (el.tabIndex >= 0 || el.getAttribute('tabindex') === '0') &&
      el.getAttribute('tabindex') !== '-1' &&
      !(el as HTMLButtonElement).disabled &&
      !(el instanceof HTMLInputElement && el.type === 'hidden')
  );

// Tab stops with no accessible name, as a screen reader would find them.
const unnamedTabStops = (root: HTMLElement) => {
  const named = new Set<Element>();
  Object.keys(getRoles(root)).forEach((role) =>
    within(root)
      .queryAllByRole(role, { name: /\S/ })
      .forEach((el) => named.add(el))
  );
  return tabStops(root)
    .filter((el) => !named.has(el))
    .map((el) => el.outerHTML.slice(0, 120));
};

describe('every tab stop in the Zones editor has a name', () => {
  test.each([
    ['a fit zone', { id: 'fit', label: 'Fit', nodes: ['a'] }, ['Style', 'Status', 'Link']],
    [
      'a fixed zone',
      { id: 'fixed', label: 'Fixed', nodes: [], area: { x: 0, y: 0, width: 50, height: 50 } },
      ['Style', 'Link'],
    ],
  ] as Array<[string, Zone, string[]]>)('%s, its ⓘ explanations included', async (_, zone, sections) => {
    const { container } = setup([zone]);
    await selectZone(zone.label);
    openSections(...sections);
    expect(unnamedTabStops(container)).toEqual([]);
  });

  test('an ⓘ explanation is read out as its tooltip text, and only once', async () => {
    setup([{ id: 'fit', label: 'Fit', nodes: ['a'] }]);
    await selectZone('Fit');
    const tip = 'The zone is drawn around these nodes. A node can be in more than one zone.';
    const icon = screen.getByRole('img', { name: tip });
    expect(icon).toHaveAttribute('tabindex', '0');
    act(() => icon.focus());
    // Focus shows the tooltip; the icon's name already says it, so it isn't
    // also its description.
    expect(await screen.findByRole('tooltip')).toHaveTextContent(tip);
    expect(icon).not.toHaveAttribute('aria-describedby');
  });

  // Each ⓘ was its 14 x 14 icon, too small to hit (#722, WCAG 2.5.8). jsdom
  // does no layout, so this checks the size the target declares.
  test('every ⓘ explanation is a 24 x 24 target, its icon read out once', async () => {
    const { container } = setup([{ id: 'fit', label: 'Fit', nodes: ['a'] }]);
    await selectZone('Fit');
    openSections('Style', 'Status', 'Link');
    const icon = '[data-testid="info-circle"]';
    const tips = screen.getAllByRole('img', { name: /\S/ }).filter((el) => el.matches(icon) || el.querySelector(icon));
    expect(tips.map((el) => el.getAttribute('aria-label'))).toEqual([
      'A set position and size, instead of a box around nodes.',
      'The zone is drawn around these nodes. A node can be in more than one zone.',
      'Space between the nodes and the outline, in px.',
      expect.stringMatching(/^The outline turns to the down color/),
    ]);
    for (const tip of tips) {
      expect([declared(tip, 'width'), declared(tip, 'height')]).toEqual([['24px'], ['24px']]);
      expect(tip).toHaveAttribute('tabindex', '0');
    }
    // The icons themselves are hidden: each is named once, by its target.
    expect(container.querySelectorAll(`${icon}:not([aria-hidden="true"])`)).toHaveLength(0);
  });
});

// The values the page's style rules declare for an element (jsdom applies
// rules in source order, not by specificity, so the computed style can't be
// trusted here).
const matches = (el: Element, selector: string) => {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
};
const declared = (el: Element, property: string) =>
  Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .filter((rule): rule is CSSStyleRule => 'selectorText' in rule && matches(el, (rule as CSSStyleRule).selectorText))
    .map((rule) => rule.style.getPropertyValue(property))
    .filter(Boolean);

// Deletes the open zone the way a keyboard user does: Delete Zone, then
// Delete in Grafana's confirm dialog.
const deleteOpenZone = async () => {
  const button = screen.getByRole('button', { name: 'Delete Zone' });
  act(() => button.focus());
  fireEvent.click(button);
  const dialog = await screen.findByRole('dialog');
  const confirm = within(dialog).getByRole('button', { name: 'Delete' });
  act(() => confirm.focus());
  fireEvent.click(confirm);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // The dialog hands focus back to its opener a frame after it closes, when
  // the opener is still there and focus was lost; wait for that frame.
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
};

test('Delete Zone opens the zone that takes its place and focuses the zone picker; with none left, Add Zone', async () => {
  setup([
    { id: 'z1', label: 'One', nodes: ['a'] },
    { id: 'z2', label: 'Two', nodes: ['b'] },
    { id: 'z3', label: 'Three', nodes: ['c'] },
  ]);
  await selectZone('Two');
  await deleteOpenZone();
  // The next zone opens, and focus is on the picker that names it.
  expect(screen.getByLabelText('Zone label')).toHaveValue('Three');
  expect(document.getElementById('nwm-zone-picker')).toHaveFocus();

  // The last zone in the list: the one before it opens.
  await deleteOpenZone();
  expect(screen.getByLabelText('Zone label')).toHaveValue('One');
  expect(document.getElementById('nwm-zone-picker')).toHaveFocus();

  // No zones left: focus goes to Add Zone.
  await deleteOpenZone();
  expect(document.getElementById('nwm-zone-picker')).toBeNull();
  expect(screen.getByRole('button', { name: 'Add Zone' })).toHaveFocus();
});

// Grafana 12.4's dialog leaves focus on the page after Escape or Cancel, so
// the editor puts it back on Delete Zone itself.
test.each([
  ['Escape', (dialog: HTMLElement) => fireEvent.keyDown(dialog, { key: 'Escape' })],
  ['Cancel', (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))],
])('%s in the Delete Zone dialog keeps the zone and gives focus back to Delete Zone', async (_, close) => {
  setup([{ id: 'z1', label: 'One', nodes: ['a'] }]);
  await selectZone('One');
  const button = screen.getByRole('button', { name: 'Delete Zone' });
  act(() => button.focus());
  fireEvent.click(button);
  const dialog = await screen.findByRole('dialog');
  // As Grafana 12.4 leaves it: focus on the page, not on the dialog's opener.
  act(() => (document.activeElement as HTMLElement | null)?.blur());
  close(dialog);
  // At once, as the dialog closes: not left to the dialog, whose own attempt
  // comes a frame later, and only in some Grafana versions.
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Delete Zone' })).toHaveFocus();
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  expect(screen.getByLabelText('Zone label')).toHaveValue('One');
  expect(screen.getByRole('button', { name: 'Delete Zone' })).toHaveFocus();
});
