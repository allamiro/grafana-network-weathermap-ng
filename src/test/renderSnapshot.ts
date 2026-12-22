// Helpers for the render control (#469, #470): turn a rendered panel into a
// stable, readable snapshot, and pull out the facts a color scale decides.
//
// Emotion class names (css-1m5ju8) are hashes of their styles, so they are
// stable but unreadable, and the legend keeps its swatch colors and band
// heights in them. normalizeRender replaces each one with the declarations it
// stands for, so a snapshot diff reads "background: #222222" rather than a
// changed hash.
//
// Vendor-prefixed declarations (-webkit-, -moz-, -ms-, -khtml-, -o-) are
// left out: emotion's autoprefixer and Grafana's own styles add and drop them
// between releases, and they say nothing about how a map is drawn.

import { stripMapA11y } from '../a11y';

const EMOTION_CLASS = /^css-[a-z0-9]+$/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const VENDOR_PREFIXED = /^-(webkit|moz|ms|khtml|o)-/;
// A Grafana component's emotion class, e.g. css-1xqw7wn-button: its styles
// are Grafana's, so only the label is kept.
const LABELLED_EMOTION_CLASS = /^css-[a-z0-9]+-([A-Za-z0-9_-]+)$/;
// Attributes that hold coordinates: the arrow polygons carry the JSX
// indentation in `points`, the nodes in `transform`. Every other attribute
// keeps its whitespace as is, so a label like "489  kb/s" can't hide a
// changed space.
const COORDINATE_ATTRIBUTES = new Set(['points', 'd', 'transform']);

// A style rule's own declarations, vendor-prefixed ones left out, in the
// order the rule lists them.
const ruleBody = (rule: CSSStyleRule) =>
  Array.from({ length: rule.style.length }, (_, i) => rule.style[i])
    .filter((name) => !VENDOR_PREFIXED.test(name))
    .map((name) => {
      const priority = rule.style.getPropertyPriority(name);
      return `${name}: ${rule.style.getPropertyValue(name)}${priority ? ` !${priority}` : ''};`;
    })
    .join(' ');

// Every emotion class in the document -> the CSS it applies. Rules for the
// class itself are bare declarations; nested selectors and media queries keep
// their selector, with the class written as "&".
const emotionRules = (): Map<string, string[]> => {
  const rules = new Map<string, string[]>();
  const add = (rule: CSSRule, media?: string) => {
    if (rule instanceof CSSMediaRule) {
      Array.from(rule.cssRules).forEach((r) => add(r, rule.conditionText ?? rule.media.mediaText));
      return;
    }
    if (!(rule instanceof CSSStyleRule)) {
      return;
    }
    const classes = rule.selectorText.match(/\.css-[a-z0-9]+/g) ?? [];
    const body = ruleBody(rule);
    if (body === '') {
      return;
    }
    new Set(classes).forEach((cls) => {
      const name = cls.slice(1);
      const selector = rule.selectorText.split(cls).join('&');
      let text = selector === '&' ? body : `${selector} { ${body} }`;
      if (media) {
        text = `@media ${media} { ${text} }`;
      }
      rules.set(name, [...(rules.get(name) ?? []), text]);
    });
  };
  Array.from(document.styleSheets).forEach((sheet) => Array.from(sheet.cssRules).forEach((r) => add(r)));
  return rules;
};

// The panel prefixes its SVG paint-server ids (gradients, grid pattern) with a
// per-instance id, e.g. wm-1-r3-grad-a-<link>, so repeated panels keep their
// own. The useId part depends on render order, so it never goes into a
// snapshot or an expectation: strip it back to grad-a-<link> / smallGrid.
export const stripSvgIdPrefix = (s: string) => s.replace(/wm-[\w-]+?-(grad-[az]-|smallGrid\b)/g, '$1');

// A detached copy of `root` for toMatchSnapshot: emotion classes become a
// `css` attribute holding their declarations, whitespace inside coordinate
// attributes is collapsed, Grafana's labelled classes keep only their label,
// and generated ids are numbered in order of appearance.
// Elements matching `omit` are dropped (e.g. the container of Grafana's
// timeline slider, whose markup is Grafana's, not ours).
export const normalizeRender = (root: Element, { omit = [] as string[] } = {}): Element => {
  const rules = emotionRules();
  const ids = new Map<string, string>();
  const clone = root.cloneNode(true) as Element;
  omit.forEach((selector) => clone.querySelectorAll(selector).forEach((el) => el.remove()));
  // Keyboard and screen-reader markup draws nothing, and has its own tests
  // (WeathermapPanel.a11y.test.tsx). Left out the same way Export SVG leaves
  // it out, so the snapshot stays a record of how the map is drawn.
  stripMapA11y(clone);
  const elements = [clone, ...Array.from(clone.querySelectorAll('*'))];
  elements.forEach((el) => {
    Array.from(el.attributes).forEach((attr) => {
      const raw = stripSvgIdPrefix(attr.value);
      const spaced = COORDINATE_ATTRIBUTES.has(attr.name) ? raw.replace(/\s+/g, ' ').trim() : raw;
      const value = spaced.replace(UUID, (id) => {
        if (!ids.has(id)) {
          ids.set(id, `<id-${ids.size + 1}>`);
        }
        return ids.get(id)!;
      });
      el.setAttribute(attr.name, value);
    });
    const classAttr = el.getAttribute('class');
    if (classAttr === null) {
      return;
    }
    const tokens = classAttr.split(/\s+/).filter(Boolean);
    const css = tokens.filter((t) => EMOTION_CLASS.test(t) && rules.has(t)).flatMap((t) => rules.get(t)!);
    const rest = tokens
      .filter((t) => !(EMOTION_CLASS.test(t) && rules.has(t)))
      .map((t) => t.replace(LABELLED_EMOTION_CLASS, 'css-<grafana>-$1'));
    el.removeAttribute('class');
    if (rest.length > 0) {
      el.setAttribute('class', rest.join(' '));
    }
    if (css.length > 0) {
      el.setAttribute('css', css.join(' '));
    }
  });
  return clone;
};

// Every rule an element gets from its emotion classes, as the snapshots
// write them: plain declarations, or `selector { declarations }` with `&`
// for the element.
export const emotionRuleTexts = (el: Element): string[] => {
  const rules = emotionRules();
  return Array.from(el.classList)
    .filter((t) => EMOTION_CLASS.test(t))
    .flatMap((t) => rules.get(t) ?? []);
};

// The plain declarations an element gets from its emotion classes, by
// property, e.g. { background: '#222222', height: '100px' }.
export const emotionStyle = (el: Element): Record<string, string> => {
  const rules = emotionRules();
  const style: Record<string, string> = {};
  Array.from(el.classList)
    .filter((t) => EMOTION_CLASS.test(t))
    .flatMap((t) => rules.get(t) ?? [])
    .filter((text) => !text.includes('{'))
    .forEach((text) =>
      text
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .forEach((d) => {
          const colon = d.indexOf(':');
          style[d.slice(0, colon).trim()] = d.slice(colon + 1).trim();
        })
    );
  return style;
};

// What a color scale decides on a rendered panel, link by link: the stroke
// and arrow fill of each half (A first), the value labels (A group first),
// the legend rows as [label, swatch color], and the animation dot colors.
export const scaleFacts = (container: Element) => {
  const q = (testId: string) => Array.from(container.querySelectorAll(`[data-testid="${testId}"]`));
  const legend = container.querySelector('[data-testid="color-scale"]');
  return {
    links: q('link').map((g) => ({
      strokes: Array.from(g.querySelectorAll('polyline')).map((p) => stripSvgIdPrefix(p.getAttribute('stroke') ?? '')),
      arrows: Array.from(g.querySelectorAll('polygon')).map((p) => stripSvgIdPrefix(p.getAttribute('fill') ?? '')),
    })),
    labels: q('link-value-label').map((g) => g.querySelector('text')!.textContent),
    legend: legend && {
      title: legend.firstElementChild!.textContent,
      rows: q('scale-item').map((row) => [
        row.lastElementChild!.textContent,
        emotionStyle(row.firstElementChild!).background,
      ]),
    },
    dots: q('link-anim-dot').map((c) => c.getAttribute('fill')),
    downMarkers: q('link-down-marker').length,
  };
};

// An element's markup, for a hash of it: with `<` and `>` in an attribute
// written as they are, as jsdom wrote them before parse5 8 (which escapes
// them, as the HTML standard now says to). So a hash recorded with one
// parse5 holds with another: it is of what is drawn, not of how it is
// written out.
export const markupOf = (el: Element): string =>
  el.outerHTML.replace(/="[^"]*"/g, (attr) => attr.replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
