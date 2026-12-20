// #557: the icon picker in the node editor, with Grafana's real Select. A
// search that names a vendor lists the Vendors set first; each option shows a
// preview and a readable name, and is named for a screen reader by its name
// and its set; a preview is drawn only for a row that is on screen; what a
// node saves is the icon's set and file name, as before.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { NodeForm } from './NodeForm';
import { Node as MapNode, Weathermap } from 'types';
import { getData, theme } from '../testData';
import { deepFreeze } from '../test/deepFreeze';

// An IntersectionObserver the test drives: nothing is on screen until told.
type Entry = { target: Element; isIntersecting: boolean };
class Observer {
  static all: Observer[] = [];
  watched = new Set<Element>();
  constructor(
    private callback: (entries: Entry[]) => void,
    public options?: IntersectionObserverInit
  ) {
    Observer.all.push(this);
  }
  observe(el: Element) {
    this.watched.add(el);
  }
  unobserve(el: Element) {
    this.watched.delete(el);
  }
  disconnect() {
    this.watched.clear();
  }
  takeRecords() {
    return [];
  }
  static show(el: Element, isIntersecting: boolean) {
    const observers = Observer.all.filter((o) => o.watched.has(el));
    act(() => observers.forEach((o) => o.callback([{ target: el, isIntersecting }])));
    return observers.length;
  }
}
const realObserver = global.IntersectionObserver;
beforeEach(() => {
  Observer.all = [];
  global.IntersectionObserver = Observer as unknown as typeof IntersectionObserver;
});
afterEach(() => {
  global.IntersectionObserver = realObserver;
});

const Harness = ({ initial, spy }: { initial: Weathermap; spy: jest.Mock }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    // Frozen: an in-place write to the saved map throws (#233).
    value: deepFreeze(wm),
    onChange: (v: Weathermap) => {
      spy(v);
      setWm(v);
    },
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as StandardEditorProps<Weathermap, { placeholder: string }>;
  return <NodeForm {...props} />;
};

const ICONS = 'public/plugins/tamirsuliman-weathermap-panel/icons/';

// Opens Node A's Icon section and returns the picker's search input.
const setup = async (change: (nodeA: MapNode) => void = () => {}, beforeIconSection: () => void = () => {}) => {
  const initial = getData(theme);
  const nodeA = initial.nodes.find((n) => n.label === 'Node A')!;
  change(nodeA);
  const spy = jest.fn();
  const { unmount } = render(<Harness initial={initial} spy={spy} />);
  fireEvent.keyDown(screen.getAllByRole('combobox')[0], { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Node A'));
  beforeIconSection();
  fireEvent.click(screen.getByText('Icon'));
  const input = document.getElementById(`nwm-node-icon-${nodeA.id}`) as HTMLInputElement;
  const savedIcon = () => (spy.mock.calls.at(-1)![0] as Weathermap).nodes.find((n) => n.id === nodeA.id)!.nodeIcon!;
  return { input, spy, savedIcon, unmount };
};

// Types a search, and waits until the listed rows have been handed to the
// observer: that happens once the list is painted.
const search = async (input: HTMLInputElement, typed: string) => {
  fireEvent.change(input, { target: { value: typed } });
  await screen.findByLabelText('Select options menu');
  await waitFor(() => {
    const boxes = within(menu()).queryAllByTestId('nwm-icon-preview');
    const seen = new Set(Observer.all.flatMap((o) => [...o.watched]));
    expect(boxes.filter((box) => !seen.has(box))).toHaveLength(0);
  });
};
const menu = () => screen.getByLabelText('Select options menu');
const options = () => within(menu()).queryAllByRole('option');
const names = () => options().map((o) => o.getAttribute('aria-label')!);
// The sets in the order the menu lists their options.
const setsInOrder = () => [...new Set(names().map((name) => name.slice(name.lastIndexOf(', ') + 2)))];
const previewBox = (option: HTMLElement) => within(option).getByTestId('nwm-icon-preview');
const images = () => Array.from(menu().querySelectorAll('img'));
// The row the keyboard is on.
const focused = () => options().filter((o) => o.className.includes('grafana-select-option-focused'));

describe('searching for a vendor lists the Vendors set first (#557)', () => {
  test('"cisco" lists the Cisco logo and devices of Vendors before the Cisco Icons set', async () => {
    const { input } = await setup();
    await search(input, 'cisco');

    expect(setsInOrder()).toEqual(['Vendors', 'Cisco Icons']);
    expect(names().slice(0, 6)).toEqual([
      'Cisco, Vendors',
      'Cisco ACI, Vendors',
      'Cisco firewall, Vendors',
      'Cisco router, Vendors',
      'Cisco switch, Vendors',
      '100BaseT hub, Cisco Icons',
    ]);
    // The whole Cisco Icons set is still listed, after them.
    expect(names()).toHaveLength(5 + 289);
    // The headings are in that order on the page too.
    const vendors = within(menu()).getByText('Vendors');
    const ciscoIcons = within(menu()).getByText('Cisco Icons');
    expect(vendors.compareDocumentPosition(ciscoIcons) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('"proxmox" lists its two Vendors entries', async () => {
    const { input } = await setup();
    await search(input, 'proxmox');
    expect(names()).toEqual(['Proxmox, Vendors', 'Proxmox server, Vendors']);
  });

  test('a search for a device keeps the usual order: the plain routers before the vendors', async () => {
    const { input } = await setup();
    await search(input, 'router');
    const sets = setsInOrder();
    expect(sets.slice(0, 2)).toEqual(['Cisco Icons', 'Networking Icons']);
    expect(sets.indexOf('Vendors')).toBeGreaterThan(sets.indexOf('Networking Icons'));
    expect(names()[0]).toBe('ATM router, Cisco Icons');
  });

  test('the order goes back when the search no longer names a vendor', async () => {
    const { input } = await setup();
    await search(input, 'ju');
    expect(setsInOrder()[0]).toBe('Vendors');
    expect(names()[0]).toBe('Juniper, Vendors');

    await search(input, 'jun');
    expect(setsInOrder()[0]).toBe('Vendors');
    await search(input, 'junction');
    expect(options()).toHaveLength(0);
    expect(within(menu()).getByText('No options found')).toBeInTheDocument();

    await search(input, 'amplifier');
    expect(setsInOrder()).toEqual(['Cisco Icons', 'Optical Icons']);
  });
});

describe('each option has a readable name and is named by it and its set (#557)', () => {
  test('the options show readable names, not file names', async () => {
    const { input } = await setup();
    await search(input, '100baset');

    const option = within(menu()).getByRole('option', { name: '100BaseT hub, Cisco Icons' });
    expect(option).toHaveTextContent(/^100BaseT hub$/);
    expect(within(menu()).queryByText('100baset-hub')).not.toBeInTheDocument();
    // No row is named "Select option", as Grafana 11.0 names every option.
    expect(within(menu()).queryByRole('option', { name: 'Select option' })).not.toBeInTheDocument();
  });

  test('a search by file name still finds the icon, and saves the same value as before', async () => {
    const { input, savedIcon } = await setup();
    await search(input, '7500ars7513');

    expect(names()).toEqual(['Cisco 7500 ARS 7513, Cisco Icons']);
    fireEvent.click(options()[0]);
    expect(savedIcon().name).toBe('cisco/7500ars7513');
    expect(savedIcon().src).toBe(`${ICONS}cisco/7500ars7513.svg`);
  });

  test('a flag is found by its country, and saves its code', async () => {
    const { input, savedIcon } = await setup();
    await search(input, 'germany');

    expect(names()).toEqual(['Germany (DE), Country Flags (circle)', 'Germany (DE), Country Flags (square)']);
    fireEvent.click(options()[1]);
    expect(savedIcon().name).toBe('flags_square/de');
    expect(savedIcon().src).toBe(`${ICONS}flags_square/de.svg`);
  });

  test('a saved icon shows its readable name in the closed field, and the map keeps its saved value', async () => {
    const { input, spy } = await setup((nodeA) => {
      nodeA.nodeIcon = {
        src: `${ICONS}cisco/7500ars7513.svg`,
        name: 'cisco/7500ars7513',
        size: { width: 40, height: 40 },
        padding: { vertical: 0, horizontal: 0 },
        drawInside: false,
      };
    });
    const field = input.closest('[class*="input-wrapper"]') as HTMLElement;
    expect(field).toHaveTextContent('Cisco 7500 ARS 7513');
    expect(field).not.toHaveTextContent('7500ars7513');
    // Opening the editor on a saved icon writes nothing.
    expect(spy).not.toHaveBeenCalled();
  });

  test('"Custom Icon" is offered last, under its own name, with no set', async () => {
    const { input, savedIcon } = await setup();
    await search(input, 'custom');

    expect(names()).toEqual(['Custom Icon']);
    expect(options()[0].querySelector('img')).toBeNull();
    fireEvent.click(options()[0]);
    expect(savedIcon()).toMatchObject({ name: 'custom_icon', src: '' });
  });

  test('the keyboard picks the first match: arrow keys move, Enter saves', async () => {
    const { input, savedIcon } = await setup();
    await search(input, 'cisco');

    expect(focused().map((o) => o.getAttribute('aria-label'))).toEqual(['Cisco, Vendors']);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(focused().map((o) => o.getAttribute('aria-label'))).toEqual(['Cisco firewall, Vendors']);
    // The search input points a screen reader at the focused option.
    expect(input.getAttribute('aria-activedescendant')).toBe(focused()[0].id);

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(savedIcon().name).toBe('vendors/cisco-firewall');
    expect(savedIcon().src).toBe(`${ICONS}vendors/cisco-firewall.svg`);
  });

  // The lists of these tests are short: "proxy" finds one icon of the Cisco
  // set, and "prox" names Proxmox too, so Vendors moves above it.
  test('the keyboard is on the first row when Vendors moves to the top', async () => {
    const { input, savedIcon } = await setup();
    const onRow = () => focused().map((o) => o.getAttribute('aria-label'));

    // No vendor named: the usual order, the keyboard on its first row.
    await search(input, 'proxy');
    expect(names()).toEqual(['SIP proxy server, Cisco Icons']);
    expect(onRow()).toEqual(['SIP proxy server, Cisco Icons']);

    // "prox" names Proxmox. The row the keyboard was on is still listed,
    // third: the keyboard goes to the first row, not with it.
    await search(input, 'prox');
    expect(names()).toEqual(['Proxmox, Vendors', 'Proxmox server, Vendors', 'SIP proxy server, Cisco Icons']);
    expect(onRow()).toEqual(['Proxmox, Vendors']);

    // While the order stays, the keyboard stays where the user put it.
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await search(input, 'proxm');
    await search(input, 'proxmo');
    expect(onRow()).toEqual(['Proxmox server, Vendors']);

    // Back to a search that names no vendor: the first row again.
    await search(input, 'prox');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(onRow()).toEqual(['SIP proxy server, Cisco Icons']);
    await search(input, 'pro');
    expect(setsInOrder()[0]).toBe('Vendors');
    expect(onRow()).toEqual(['SIP proxy server, Cisco Icons']);
    await search(input, 'proc');
    expect(setsInOrder()[0]).toBe('Cisco Icons');
    expect(onRow()).toEqual([names()[0]]);

    await search(input, 'prox');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(savedIcon().name).toBe('vendors/proxmox');
  });

  test('with an icon picked, a vendor search still starts at the first Vendors row', async () => {
    const { input } = await setup((nodeA) => {
      nodeA.nodeIcon = {
        src: `${ICONS}cisco/sip-proxy-server.svg`,
        name: 'cisco/sip-proxy-server',
        size: { width: 40, height: 40 },
        padding: { vertical: 0, horizontal: 0 },
        drawInside: false,
      };
    });
    await search(input, 'proxy');
    expect(focused().map((o) => o.getAttribute('aria-label'))).toEqual(['SIP proxy server, Cisco Icons']);

    await search(input, 'prox');
    expect(focused().map((o) => o.getAttribute('aria-label'))).toEqual(['Proxmox, Vendors']);
    // The picked icon is still marked, further down.
    expect(within(menu()).getByRole('option', { name: 'SIP proxy server, Cisco Icons' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  test('a list in a new order is shown from its top, and a list in the same order stays where it was scrolled', async () => {
    const { input } = await setup();
    // The elements between a row and the menu: one of them scrolls the list.
    const scrollers = () => {
      const found: HTMLElement[] = [];
      for (let el = options()[0].parentElement; el && menu().contains(el); el = el.parentElement) {
        found.push(el);
      }
      return found;
    };
    const scrollTo = (top: number) => scrollers().forEach((el) => (el.scrollTop = top));
    const scrolled = () => [...new Set(scrollers().map((el) => el.scrollTop))];

    await search(input, 'proxy');
    expect(scrollers().length).toBeGreaterThan(0);
    scrollTo(6560);
    // "prox" names Proxmox: Vendors moves first, with the keyboard on its first row.
    await search(input, 'prox');
    expect(focused().map((o) => o.getAttribute('aria-label'))).toEqual(['Proxmox, Vendors']);
    expect(scrolled()).toEqual([0]);

    // The same order: where the user scrolled is left alone.
    scrollTo(120);
    await search(input, 'pro');
    expect(setsInOrder()[0]).toBe('Vendors');
    expect(scrolled()).toEqual([120]);

    // The usual order again: from the top.
    await search(input, 'proxy');
    expect(scrolled()).toEqual([0]);
    scrollTo(120);
    await search(input, 'proxy s');
    expect(names()).toEqual(['SIP proxy server, Cisco Icons']);
    expect(scrolled()).toEqual([120]);
  });

  test('the pointer does not move the keyboard position, and a click picks the row under it', async () => {
    const { input, savedIcon } = await setup();
    await search(input, 'fort');
    expect(names()).toEqual(['Fortinet, Vendors', 'Fortinet firewall, Vendors', 'Fortinet switch, Vendors']);

    // As in Grafana's own option: the row under the pointer is highlighted by
    // CSS, and the list of up to 1,134 rows is not drawn again on a mouse move.
    const fortinetSwitch = within(menu()).getByRole('option', { name: 'Fortinet switch, Vendors' });
    fireEvent.mouseMove(fortinetSwitch);
    fireEvent.mouseOver(fortinetSwitch);
    expect(focused().map((o) => o.getAttribute('aria-label'))).toEqual(['Fortinet, Vendors']);

    fireEvent.click(fortinetSwitch);
    expect(savedIcon().name).toBe('vendors/fortinet-switch');
  });

  test('the selected icon is marked selected in the open list', async () => {
    const { input } = await setup((nodeA) => {
      nodeA.nodeIcon = {
        src: `${ICONS}optical/roadm.svg`,
        name: 'optical/roadm',
        size: { width: 40, height: 40 },
        padding: { vertical: 0, horizontal: 0 },
        drawInside: false,
      };
    });
    await search(input, 'oadm');
    expect(within(menu()).getByRole('option', { name: 'ROADM, Optical Icons' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(within(menu()).getByRole('option', { name: 'OADM, Optical Icons' })).toHaveAttribute(
      'aria-selected',
      'false'
    );
  });
});

describe('a preview is drawn only for an option on screen (#557)', () => {
  test('a search that lists 294 icons loads no image until a row is on screen', async () => {
    const { input } = await setup();
    await search(input, 'cisco');

    expect(options()).toHaveLength(294);
    // Every row keeps room for its preview, so names line up and do not move.
    expect(within(menu()).getAllByTestId('nwm-icon-preview')).toHaveLength(294);
    expect(images()).toHaveLength(0);

    // The first eight rows come on screen.
    const shown = options().slice(0, 8);
    shown.forEach((option) => expect(Observer.show(previewBox(option), true)).toBe(1));
    expect(images()).toHaveLength(8);
    expect(images().map((img) => img.getAttribute('src'))).toEqual([
      `${ICONS}vendors/cisco.svg`,
      `${ICONS}vendors/cisco-aci.svg`,
      `${ICONS}vendors/cisco-firewall.svg`,
      `${ICONS}vendors/cisco-router.svg`,
      `${ICONS}vendors/cisco-switch.svg`,
      `${ICONS}cisco/100baset-hub.svg`,
      `${ICONS}cisco/10700.svg`,
      `${ICONS}cisco/10ge-fcoe.svg`,
    ]);
    // The image is decoration beside the name: no text of its own.
    images().forEach((img) => {
      expect(img).toHaveAttribute('alt', '');
      expect(img).toHaveAttribute('loading', 'lazy');
    });

    // Told again that a row is on screen, the picker keeps the image it has.
    const drawn = shown[1].querySelector('img');
    Observer.show(previewBox(shown[1]), true);
    expect(shown[1].querySelector('img')).toBe(drawn);

    // Scrolled away, a row gives its image up again.
    Observer.show(previewBox(shown[0]), false);
    expect(images()).toHaveLength(7);
    expect(shown[0].querySelector('img')).toBeNull();
    expect(shown[1].querySelector('img')).not.toBeNull();
  });

  test('all the options of a picker share one observer, which stops with the picker', async () => {
    const { input, unmount } = await setup();
    await search(input, 'fort');

    const watching = Observer.all.filter((o) => [...o.watched].some((el) => menu().contains(el)));
    const previews = watching.filter((o) => o.watched.has(previewBox(options()[0])));
    expect(previews).toHaveLength(1);
    expect(previews[0].watched.size).toBe(3);

    // A narrower search stops watching the rows that left.
    await search(input, 'fortinet-s');
    expect(names()).toEqual(['Fortinet switch, Vendors']);
    await waitFor(() => expect(previews[0].watched.size).toBe(1));

    // Closing the menu watches nothing.
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(previews[0].watched.size).toBe(0));

    // The editor closed with the list open: the observer is stopped at once.
    await search(input, 'fort');
    expect(previews[0].watched.size).toBe(3);
    unmount();
    expect(previews[0].watched.size).toBe(0);
  });

  test('an icon on screen keeps its preview while the search narrows around it', async () => {
    const { input } = await setup();
    await search(input, 'fort');
    const fortinetSwitch = within(menu()).getByRole('option', { name: 'Fortinet switch, Vendors' });
    Observer.show(previewBox(fortinetSwitch), true);
    expect(images().map((img) => img.getAttribute('src'))).toEqual([`${ICONS}vendors/fortinet-switch.svg`]);

    await search(input, 'fortinet-s');
    expect(names()).toEqual(['Fortinet switch, Vendors']);
    expect(images().map((img) => img.getAttribute('src'))).toEqual([`${ICONS}vendors/fortinet-switch.svg`]);
  });

  // react-select keeps a row by its place in the sets it is given: the 29th
  // icon of the first set. With Vendors first that is F5; in the usual order
  // it is the 29th icon of the Cisco set. The row must not keep F5's image.
  test('a row that is handed another icon does not keep the old preview', async () => {
    const { input } = await setup();
    await search(input, 'f5');
    const f5 = within(menu()).getByRole('option', { name: 'F5, Vendors' });
    Observer.show(previewBox(f5), true);
    expect(f5.querySelector('img')).toHaveAttribute('src', `${ICONS}vendors/f5.svg`);

    await search(input, 'broadcast-router');
    expect(names()).toEqual(['Broadcast router, Cisco Icons']);
    expect(previewBox(options()[0])).toHaveAttribute('data-nwm-icon', `${ICONS}cisco/broadcast-router.svg`);
    // Not on screen yet as far as the observer has said: no image, and not F5's.
    expect(images()).toHaveLength(0);

    Observer.show(previewBox(options()[0]), true);
    expect(images().map((img) => img.getAttribute('src'))).toEqual([`${ICONS}cisco/broadcast-router.svg`]);
  });

  test('a browser with no IntersectionObserver leaves it to lazy images', async () => {
    // Grafana's own menu needs the observer, so it is only away while the
    // picker is created.
    const { input } = await setup(undefined, () => {
      // @ts-expect-error a browser without it
      delete global.IntersectionObserver;
    });
    global.IntersectionObserver = Observer as unknown as typeof IntersectionObserver;
    fireEvent.change(input, { target: { value: 'proxmox' } });
    await screen.findByLabelText('Select options menu');
    expect(images().map((img) => [img.getAttribute('src'), img.getAttribute('loading')])).toEqual([
      [`${ICONS}vendors/proxmox.svg`, 'lazy'],
      [`${ICONS}vendors/proxmox-server.svg`, 'lazy'],
    ]);
  });
});

describe('the port grid generator uses the same picker, without "Custom Icon" (#557)', () => {
  test('its icon field lists readable names, Vendors first for a vendor, and no custom icon', async () => {
    render(<Harness initial={getData(theme)} spy={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate Port Grid' }));
    const input = document.getElementById('nwm-port-grid-icon') as HTMLInputElement;

    await search(input, 'cisco');
    expect(names().slice(0, 2)).toEqual(['Cisco, Vendors', 'Cisco ACI, Vendors']);
    await search(input, 'custom');
    expect(options()).toHaveLength(0);

    await search(input, 'rj45');
    expect(names()).toEqual(['RJ45 port, Rack Parts']);
    fireEvent.click(options()[0]);
    const field = input.closest('[class*="input-wrapper"]') as HTMLElement;
    expect(field).toHaveTextContent('RJ45 port');
  });
});
