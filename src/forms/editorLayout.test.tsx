// The options column's layout (#722). jsdom does no layout, so these check
// the style each fix declares; the before and after captures measured the
// result in Grafana 12.4 and 11.0.
//
// - Background had an empty "Background:" row, with "- Color:" and "- Image:"
//   indented 12 px under it and Image Source and Upload Image 24 px: four
//   insets in one column. Image Source, beside its label, was 126 px wide.
// - Fields were 293 px wide beside 297 px headings and buttons: Grafana gives
//   each InlineField and InlineLabel a 4 px right margin.
// - Section headings sat 5 px in from the column.
// - A slider with a long label kept 34 to 48 px of track beside it.
// - The small buttons left 8 px beside their labels.
import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import { PanelOptionsEditorBuilder, StandardEditorProps } from '@grafana/data';
import { plugin } from '../module';
import { SimpleOptions, Weathermap } from 'types';
import { pickOption, openSections, richMap } from '../test/editorSweep';

type EditorProps = StandardEditorProps<Weathermap, { placeholder: string }>;

// The editor as Grafana mounts it, wrapped by fitOptionsPane.
const MountedEditor = (() => {
  const builder = new PanelOptionsEditorBuilder<SimpleOptions>();
  plugin.getPanelOptionsSupplier()(builder, { data: [] });
  return builder.getItems().find((item) => item.id === 'weathermapEditor')!.editor as React.ComponentType<EditorProps>;
})();

const Host = ({ initial }: { initial: Weathermap }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: wm,
    onChange: setWm,
    context: { data: [] },
    item: { id: 'weathermapEditor', name: 'Edit Weathermap', settings: { placeholder: '' } },
  } as unknown as EditorProps;
  return <MountedEditor {...props} />;
};

// A map that shows the background image fields and both "saved before this
// option" hints.
const busyMap = () => {
  const wm = richMap();
  wm.settings.panel.backgroundImage = { url: 'https://example.com/bg.png', fit: 'contain' };
  delete wm.settings.missingData;
  delete (wm.settings.fontSizing as { minOnScreen?: number }).minOnScreen;
  return wm;
};

const matches = (el: Element, selector: string) => {
  try {
    return el.matches(selector);
  } catch {
    return false;
  }
};
// The values the page's style rules declare for an element (jsdom applies
// rules in source order, not by specificity, so the computed style can't be
// trusted here).
const declared = (el: Element, property: string) =>
  Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .filter((rule): rule is CSSStyleRule => 'selectorText' in rule && matches(el, (rule as CSSStyleRule).selectorText))
    .map((rule) => rule.style.getPropertyValue(property))
    .filter(Boolean);

// The first label with this text: the Panel section's "Background Color:"
// comes before the Tooltip section's.
const labelEl = (text: string) => screen.getAllByText(text)[0].closest('label')!;
const controlBox = (text: string) => labelEl(text).nextElementSibling as HTMLElement;
const isZero = (v: string) => /^0(px)?$/.test(v);

describe('one column, one inset', () => {
  test('Background is two rows at the column inset, with no empty row and no dashes', () => {
    render(<Host initial={busyMap()} />);
    expect(labelEl('Background Color:').querySelector('button')).toHaveAccessibleName(/color$/);
    expect(labelEl('Background Image')).toBeInTheDocument();
    expect(screen.queryByText('Background:')).toBeNull();
    expect(screen.queryByText(/^- (Color|Image):/)).toBeNull();
    for (const text of ['Background Color:', 'Background Image', 'Image Source', 'Upload Image']) {
      const row = text === 'Background Color:' ? labelEl(text) : labelEl(text).parentElement!;
      expect(row.style.marginLeft).toBe('');
    }
  });

  // Every row from Background Color down to the next field, found by walking
  // the column rather than listed, so a row added to the group is held to the
  // one inset too. Image Fit and Move With Map kept 24 px after the rows
  // above them lost theirs.
  test('no row in the Background group sets an inset of its own', () => {
    render(<Host initial={busyMap()} />);
    const first = labelEl('Background Color:');
    const end = labelEl('Viewbox Width (px)').parentElement!;
    expect(end.parentElement).toBe(first.parentElement);
    const rows: HTMLElement[] = [];
    for (let el: Element | null = first; el && el !== end; el = el.nextElementSibling) {
      rows.push(el as HTMLElement);
    }
    const name = (row: HTMLElement) => (row.querySelector('label') ?? row).textContent!.trim();
    expect(rows.map(name)).toEqual([
      'Background Color:',
      'Background Image',
      'Image Source',
      'Upload Image',
      'Image Fit',
      'Move With Map',
    ]);
    const insets = rows.flatMap((row) =>
      [row, ...Array.from(row.querySelectorAll<HTMLElement>('[style]'))]
        .flatMap((el) => [el.style.marginLeft, el.style.paddingLeft])
        .concat(declared(row, 'margin-left'))
        .filter((v) => v && !isZero(v))
        .map((v) => `${name(row)}: ${v}`)
    );
    expect(insets).toEqual([]);
  });

  test('Image Source goes under its label at full width', () => {
    render(<Host initial={busyMap()} />);
    expect(declared(controlBox('Image Source'), 'flex-basis')).toContain('100%');
  });

  test.each(['Viewbox Width (px)', 'Display Timestamp', 'Value Display Mode', 'Node Font Size'])(
    'the %s field runs to the column edge',
    (text) => {
      render(<Host initial={busyMap()} />);
      expect(declared(labelEl(text).parentElement!, 'margin-right').some(isZero)).toBe(true);
    }
  );

  test.each(['Background Color:', 'Base Color:', 'Label Font Color:'])('the %s row runs to the column edge', (text) => {
    render(<Host initial={busyMap()} />);
    expect(declared(labelEl(text), 'margin-right').some(isZero)).toBe(true);
  });

  test('every section heading starts at the column inset', async () => {
    render(<Host initial={busyMap()} />);
    await pickOption('Select a node', 'Node A');
    const headings = Array.from(document.querySelectorAll('h6'));
    expect(headings.length).toBeGreaterThan(15);
    expect(headings.filter((h) => h.style.paddingLeft !== '0px').map((h) => h.textContent)).toEqual([]);
  });
});

describe('sliders and small buttons have room', () => {
  test('a slider moves under its label when 128 px of it would not fit beside it', () => {
    render(<Host initial={busyMap()} />);
    for (const text of ['Minimum Label Size (px)', 'Node Font Size', 'Hide Labels When Zoomed Out']) {
      expect(declared(controlBox(text), 'flex-basis')).toContain('128px');
      expect(declared(controlBox(text), 'flex-grow')).toContain('1');
    }
  });

  test('the "saved before this option" buttons have 12 px each side, under their note', () => {
    render(<Host initial={busyMap()} />);
    for (const name of [/^Use Unknown$/, /^Use 9 px$/]) {
      const button = screen.getByRole('button', { name });
      expect(declared(button, 'padding-left')).toContain('12px');
      expect(declared(button, 'padding-right')).toContain('12px');
      const note = button.previousElementSibling!;
      expect([...declared(note, 'flex-basis'), ...declared(note, 'flex')].join(' ')).toMatch(/100%/);
    }
  });

  test('Add Mapping, Add Value Mapping and Remove Metric have 12 px each side', async () => {
    const wm = busyMap();
    wm.nodes[0].tooltipMetrics = [{ label: 'CPU', query: undefined }];
    render(<Host initial={wm} />);
    await pickOption('Select a node', 'Node A');
    openSections('Status', 'Tooltip');
    for (const name of [/^Add Mapping$/, /^Remove Metric 1$/, /^Add value mapping to/]) {
      const button = screen.getByRole('button', { name });
      expect([button.style.paddingLeft, button.style.paddingRight]).toEqual(['12px', '12px']);
    }
  });

  test("a node's Duplicate and Add Metric have 12 px each side", async () => {
    render(<Host initial={busyMap()} />);
    await pickOption('Select a node', 'Node A');
    openSections('Tooltip');
    for (const name of [/^Duplicate$/, /^Add Metric$/]) {
      const button = screen.getByRole('button', { name });
      expect([button.style.paddingLeft, button.style.paddingRight]).toEqual(['12px', '12px']);
    }
  });

  test("a link's Add Metric has 12 px each side", async () => {
    render(<Host initial={busyMap()} />);
    await pickOption('Select a link', /Node A <> Node B/);
    const button = screen.getByRole('button', { name: /^Add Metric$/ });
    expect([button.style.paddingLeft, button.style.paddingRight]).toEqual(['12px', '12px']);
  });
});
