// Every slider in the weathermap editor shows its whole value (#543).
//
// Grafana's Slider gives its number box a fixed 60 px, but the box is a flex
// item beside a track that claims the whole row, so it shrinks with the
// track. In the options pane it lost up to 40 px: Scale Height 220 read
// "22(", 1000 read "10(", and two-digit values such as 40 and -50 were cut
// too. jsdom does no layout, so this checks the style rule that keeps the box
// at least as wide as its longest value; the E2E spec tests/sliders.spec.ts
// measures the boxes in a real Grafana.
//
// Every slider handle is also named after its field. Grafana's Slider names a
// handle only when it is given ariaLabelForHandle: Grafana 12.4 otherwise
// calls every handle "Use arrow keys to change the value" and older versions
// leave it unnamed, so a screen reader could not tell the 19 sliders of the
// Panel options apart.
import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import { StandardEditorProps } from '@grafana/data';
import { Weathermap } from 'types';
import { NodeForm } from './NodeForm';
import { LinkForm } from './LinkForm';
import { PanelForm } from './PanelForm';
import { openSections, pickOption, richMap } from '../test/editorSweep';

type EditorProps = StandardEditorProps<Weathermap, { placeholder: string }>;

const Harness = ({ Form, initial }: { Form: React.ComponentType<EditorProps>; initial: Weathermap }) => {
  const [wm, setWm] = useState(initial);
  const props = {
    value: wm,
    onChange: setWm,
    context: { data: [] },
    item: { settings: { placeholder: '' } },
  } as unknown as EditorProps;
  return <Form {...props} />;
};

// The values the page's style rules declare for an element. jsdom applies
// rules in source order rather than by specificity, and cannot compute a
// calc() with ch, so read the declarations rather than the computed style.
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
    .filter((rule): rule is CSSStyleRule => 'selectorText' in rule && matches(el, (rule as CSSStyleRule).selectorText))
    .map((rule) => rule.style.getPropertyValue(property))
    .filter(Boolean);

// Characters in the longest value a slider can show: either end of its range
// (a minus sign and decimals count, as in -50 and 0.5) or its current value.
const longestValue = (handle: Element, box: Element) =>
  Math.max(
    ...['aria-valuemin', 'aria-valuemax', 'aria-valuenow'].map((a) => (handle.getAttribute(a) ?? '').length),
    box.querySelector('input')!.value.length
  );

// Grafana's input: 8 px of padding on each side and a 1 px border, plus at
// least 3 px of headroom for digits wider than 0 and the caret.
const INPUT_CHROME_PX = 2 * 8 + 2 * 1 + 3;

type Slider = { label: string; min: string; max: string; box: HTMLElement; handle: HTMLElement };

const sliders = (container: HTMLElement): Slider[] =>
  Array.from(container.querySelectorAll<HTMLElement>('.rc-slider')).map((track) => {
    const handle = track.querySelector<HTMLElement>('[role="slider"]')!;
    // The InlineField's label is the sibling of the box that holds the slider.
    const field = track.closest('label + div')?.previousElementSibling;
    return {
      label: field?.textContent?.trim() ?? '?',
      min: handle.getAttribute('aria-valuemin')!,
      max: handle.getAttribute('aria-valuemax')!,
      // Grafana's number box is the element right after the track.
      box: track.nextElementSibling as HTMLElement,
      handle,
    };
  });

// Each form with every section that holds a slider on screen.
const forms: Array<{
  name: string;
  Form: React.ComponentType<EditorProps>;
  initial: () => Weathermap;
  setup?: () => Promise<void>;
  count: number;
}> = [
  {
    name: 'NodeForm',
    Form: NodeForm,
    initial: richMap,
    setup: async () => {
      await pickOption('Select a node', 'Node A');
      openSections('Icon', 'Padding');
    },
    // Icon padding, node padding: two each.
    count: 4,
  },
  {
    name: 'LinkForm',
    Form: LinkForm,
    // richMap's link has a waypoint, so Corner Radius is shown.
    initial: richMap,
    setup: async () => {
      await pickOption('Select a link', /Node A <> Node B/);
      openSections('Stroke and Arrow');
    },
    // Per side: label offset, port label offset and distance. Then corner
    // radius, arrow meeting point, stroke width and the three arrow sizes.
    count: 12,
  },
  {
    name: 'PanelForm',
    Form: PanelForm,
    initial: () => {
      const wm = richMap();
      const { settings } = wm;
      settings.panel.grid = { ...settings.panel.grid, enabled: true };
      settings.link.flowAnimation = { enabled: true, speed: 2 };
      settings.link.dynamicStroke = { enabled: true, minWidth: 1, maxWidth: 10 };
      settings.statusLegend = { enabled: true, position: { x: 1, y: 1 }, items: [] };
      return wm;
    },
    // 19 with Minimum Label Size (#545).
    count: 19,
  },
];

describe.each(forms)(
  '$name: every slider shows its whole value (#543) and is named after its field',
  ({ Form, initial, setup, count }) => {
    const renderForm = async () => {
      const { container } = render(<Harness Form={Form} initial={initial()} />);
      await setup?.();
      const found = sliders(container);
      // Pinned, so a fixture that stops showing a section cannot pass vacuously
      // and a new slider is checked too.
      expect(found).toHaveLength(count);
      return found;
    };

    test('the number box is at least as wide as its longest value', async () => {
      const short = (await renderForm())
        .map(({ label, min, max, box, handle }) => {
          const need = longestValue(handle, box);
          // calc(<n>ch + <padding and border>px), measured in the input's own
          // font size so one ch is one of its digits.
          const rule = declared(box, 'min-width').find((v) => /ch\b/.test(v)) ?? '';
          const ch = Number(/([\d.]+)ch/.exec(rule)?.[1] ?? 0);
          const px = Number(/([\d.]+)px/.exec(rule)?.[1] ?? 0);
          const input = box.querySelector('input')!;
          const sameFont = declared(box, 'font-size').some((size) => declared(input, 'font-size').includes(size));
          const ok = ch >= need && px >= INPUT_CHROME_PX && sameFont;
          return ok ? undefined : `${label} [${min}..${max}] needs ${need}ch, declares "${rule}"`;
        })
        .filter(Boolean);
      expect(short).toEqual([]);
    });

    test('the handle is named after its field, and no two handles share a name', async () => {
      const unnamed = (await renderForm())
        .map(({ label, handle }) => {
          const name = handle.getAttribute('aria-label') ?? '';
          // The name holds the visible label, so speech input that says the
          // label reaches it. It may add the section ("Icon Padding
          // Horizontal") where the label alone repeats.
          if (!name.includes(label)) {
            return `${label}: named "${name}"`;
          }
          // getByRole throws when two handles share the name.
          expect(screen.getByRole('slider', { name })).toBe(handle);
          return undefined;
        })
        .filter(Boolean);
      expect(unnamed).toEqual([]);
    });
  }
);
