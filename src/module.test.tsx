import React from 'react';
import { render, screen } from '@testing-library/react';
import { PanelOptionsEditorBuilder, PanelPlugin } from '@grafana/data';
import { plugin } from './module';
import { SimpleOptions } from './types';
import { handleVersionedStateUpdates } from './utils';
import { getData, theme } from './testData';

// Just a stub test
describe('Network Weathermap', () => {
  it('Should be instance of PanelPlugin', () => {
    expect(plugin).toBeInstanceOf(PanelPlugin);
  });
});

// Grafana runs the setPanelOptions callback again whenever it rebuilds the
// options pane. A new editor component on each run makes React remount the
// whole editor after every edit, dropping the selected node and link and the
// open sections, so the editor must be the same component every time.
test('the weathermap editor is the same component each time the options are built', () => {
  const editorOf = () => {
    const builder = new PanelOptionsEditorBuilder<SimpleOptions>();
    plugin.getPanelOptionsSupplier()(builder, { data: [] });
    return builder.getItems().find((item) => item.id === 'weathermapEditor')!.editor;
  };
  expect(editorOf()).toBe(editorOf());
});

// UX review: Grafana's InlineField keeps its control at the control's natural
// width beside a label that never shrinks, so with a long label the control
// ran up to 70 px past the options pane (22 controls at 1440 and 1728 px
// wide). The editor Grafana mounts now lets inputs and selects shrink, and
// moves a slider under its label when it does not fit.
describe('the weathermap editor fits the options pane', () => {
  const renderEditor = () => {
    const builder = new PanelOptionsEditorBuilder<SimpleOptions>();
    plugin.getPanelOptionsSupplier()(builder, { data: [] });
    const Editor = builder.getItems().find((item) => item.id === 'weathermapEditor')!.editor;
    render(
      <Editor
        value={handleVersionedStateUpdates(getData(theme), theme)}
        onChange={jest.fn()}
        context={{ data: [] }}
        item={{ id: 'weathermapEditor', name: 'Edit Weathermap', settings: {} } as never}
      />
    );
  };
  // An InlineField is its label followed by the box that holds its control.
  const controlBox = (label: string) => screen.getByText(label).closest('label')!.nextElementSibling as HTMLElement;
  // The values the page's style rules declare for an element. jsdom applies
  // rules in source order rather than by specificity, so its computed style
  // would let Grafana's own InlineField rule win here; a browser does not.
  const matches = (el: Element, selector: string) => {
    try {
      return el.matches(selector);
    } catch {
      return false; // a selector jsdom cannot parse, such as ::-moz-placeholder
    }
  };
  const declared = (el: Element, property: string) =>
    Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .filter(
        (rule): rule is CSSStyleRule => 'selectorText' in rule && matches(el, (rule as CSSStyleRule).selectorText)
      )
      .map((rule) => rule.style.getPropertyValue(property))
      .filter(Boolean);

  test.each([
    'Viewbox Width (px)',
    'Default Link Units',
    'Value Display Mode',
    'Link Spacing Horizontal',
    'Show Node Labels',
  ])('%s can move under its label instead of running past the pane', (label) => {
    renderEditor();
    const box = controlBox(label);
    expect(declared(box.parentElement!, 'flex-wrap')).toContain('wrap');
    expect(declared(box, 'flex-shrink')).toContain('1');
    expect(declared(box, 'min-width')).toEqual(expect.arrayContaining([expect.stringMatching(/^0(px)?$/)]));
  });

  // A text or number input reads fine at 140 px, so it stays beside its
  // label down to that width.
  test.each(['Viewbox Width (px)', 'Default Link Units', 'Max Animated Links'])(
    '%s stays beside its label down to 140 px',
    (label) => {
      renderEditor();
      expect(declared(controlBox(label), 'flex-basis')).toContain('140px');
    }
  );

  // A select or slider keeps its full width, so its value is never cut to
  // fit beside the label: it moves under the label instead. A switch is
  // small and stays where it is.
  test.each(['Value Display Mode', 'Link Spacing Horizontal', 'Show Node Labels'])(
    '%s keeps its natural width',
    (label) => {
      renderEditor();
      expect(declared(controlBox(label), 'flex-basis')).not.toContain('140px');
    }
  );
});
