// Upgrade corpus harness (#559): loads one saved panel from
// src/test/upgrade-corpus/maps the way Grafana does, and records what a user
// upgrading to this build gets:
//
// - render: the panel drawn with the same data and time range every time, in
//   the dark and light themes, with and without data, scrubbed back on the
//   timeline when the map has one, the tooltips of the first link and of the
//   first node with tooltip metrics, and (for maps that save a null) as
//   Grafana 12 loads it; each reduced to a stable digest (normalized markup
//   hash, element counts, text);
// - load: what the panel writes back on load (onOptionsChange);
// - feedback: whether those writes settle once Grafana passes each back in,
//   viewed and with the panel editor open;
// - editMode: what the panel writes with the panel editor open;
// - mutated: whether the saved options object was changed in place;
// - editor: what the editor (WeathermapBuilder) writes when it is opened, the
//   first node and link are picked and their sections opened, and it is
//   closed again without a change;
// - export: whether Export JSON gives back the saved map field for field;
// - roundTrip: after whatever the load wrote (viewed, or else in the panel
//   editor) is saved and loaded again, the panel must draw the same and write
//   nothing more.
//
// It only uses the panel's public surface (the panel, the editor, the export
// form and the saved options), so scripts/upgrade-corpus-record.sh can run it
// against a release tag and store that release's output as the baseline.
import React, { useRef, useState } from 'react';
import crypto from 'crypto';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import {
  createTheme,
  DataFrame,
  dateTime,
  FieldType,
  LoadingState,
  PanelProps,
  ThemeContext,
  toDataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { WeathermapPanel } from '../WeathermapPanel';
import { WeathermapBuilder } from '../forms/WeathermapBuilder';
import { ExportForm } from '../forms/ExportForm';
import { corpusOptions, corpusSeries, replaceVariables } from './upgradeCorpusData';

type Json = any;

export interface CorpusEntry {
  id: string;
  file: string;
  category: string;
  schemaVersion: number | string | null;
  savedBy: string;
  notes?: string;
}

// The link tooltip's chart is Grafana's time series panel, drawn by Grafana's
// panel renderer (#450), which exists only in a running Grafana: outside one
// it writes a sentence saying so. The corpus puts an empty element in its
// place, so a tooltip's digest covers what the plugin writes around the chart
// and does not change with Grafana's wording.
jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  PanelRenderer: () => jest.requireActual('react').createElement('div', { 'data-corpus-chart': '' }),
}));

export interface RenderDigest {
  error?: string;
  sha: string;
  bytes: number;
  counts: Record<string, number>;
  text?: string;
}

export interface WriteDigest {
  calls: number;
  // canonical hash of each write, and what it changed in the saved map
  writes: Array<{ sha: string; changes: string[] }>;
}

export interface RenderSet {
  view: RenderDigest;
  linkTooltip: RenderDigest | null;
  nodeTooltip: RenderDigest | null;
  light: RenderDigest;
  noData: RenderDigest;
  scrubbed: RenderDigest | null;
  // maps that save a null property, drawn as Grafana 12 loads them
  nullsDropped: RenderDigest | null;
}

export interface CorpusResult {
  render: RenderSet;
  load: WriteDigest;
  feedback: { calls: number; edit: number };
  mutated: boolean;
  editMode: WriteDigest & { render: RenderDigest };
  editor: WriteDigest & { error?: string };
  export: { equal: boolean; changes: string[]; error?: string };
  roundTrip: { secondLoad: WriteDigest; sameRender: boolean } | null;
}

// Writes Grafana keeps feeding back in before the harness calls it a loop.
export const FEEDBACK_CAP = 25;

// ------------------------------------------------------------ JSON helpers

export const canonical = (v: Json): string => {
  if (Array.isArray(v)) {
    return '[' + v.map(canonical).join(',') + ']';
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  }
  return v === undefined ? 'null' : JSON.stringify(v);
};
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
// Grafana stores panel options as JSON: undefined drops out, the rest stays.
const asSaved = (v: Json): Json => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// Grafana 12 drops every property whose value is null when it loads a
// dashboard (null entries in arrays stay); Grafana 11.0 hands the options to
// the panel exactly as saved, nulls included. The harness loads them as 11.0
// does, and draws maps that save a null once more as Grafana 12 loads them.
const withoutNulls = (v: Json): Json =>
  JSON.parse(JSON.stringify(v ?? {}), function (this: Json, _key: string, value: Json) {
    return value === null && !Array.isArray(this) ? undefined : value;
  });
const short = (v: Json) => {
  const s = JSON.stringify(v) ?? 'undefined';
  return s.length > 60 ? s.slice(0, 57) + '...' : s;
};

// What changed between two JSON values, as "+path=value", "-path" and
// "~path: old -> new" entries. Arrays compare by index, so a field dropped
// from a link's copy of its nodes shows up too.
export const jsonChanges = (before: Json, after: Json, limit = 40): string[] => {
  const out: string[] = [];
  const walk = (a: Json, b: Json, p: string) => {
    if (out.length >= limit) {
      return;
    }
    const ao = a !== null && typeof a === 'object';
    const bo = b !== null && typeof b === 'object';
    if (ao && bo && Array.isArray(a) === Array.isArray(b)) {
      new Set([...Object.keys(a), ...Object.keys(b)]).forEach((k) => {
        const kp = Array.isArray(a) ? `${p}[${k}]` : `${p}.${k}`;
        if (out.length >= limit) {
          return;
        }
        if (a[k] === undefined) {
          if (b[k] !== undefined) {
            out.push(`+${kp}=${short(b[k])}`);
          }
        } else if (b[k] === undefined) {
          out.push(`-${kp}`);
        } else {
          walk(a[k], b[k], kp);
        }
      });
      return;
    }
    if (canonical(a) !== canonical(b)) {
      out.push(`~${p}: ${short(a)} -> ${short(b)}`);
    }
  };
  walk(before, after, '$');
  return out;
};

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
// uuids numbered in order of appearance: a new map's ids differ every run.
const stableIds = (s: string) => {
  const ids = new Map<string, string>();
  return s.replace(UUID, (id) => {
    const key = id.toLowerCase();
    if (!ids.has(key)) {
      ids.set(key, `<id-${ids.size + 1}>`);
    }
    return ids.get(key)!;
  });
};

// ------------------------------------------------------------------- data

export const TIME_RANGE = { from: dateTime(1000), to: dateTime(2000), raw: { from: 'now-1h', to: 'now' } };

// One Prometheus-style frame per bound series (see upgradeCorpusData.ts).
export const corpusFrames = (wm: Json): DataFrame[] =>
  corpusSeries(wm).map(({ name, values }) =>
    toDataFrame({
      name,
      refId: 'A',
      fields: [
        { name: 'Time', type: FieldType.time, values: [1000, 1500, 2000] },
        { name: 'Value', type: FieldType.number, values, config: { displayNameFromDS: name } },
      ],
    })
  );

// ------------------------------------------------------------- normalizing

const EMOTION_CLASS = /^css-[a-z0-9]+$/;
const LABELLED_EMOTION_CLASS = /^css-[a-z0-9]+-([A-Za-z0-9_-]+)$/;
const VENDOR_PREFIXED = /^-(webkit|moz|ms|khtml|o)-/;

// Every emotion class in the document -> the CSS it applies.
const emotionRules = (): Map<string, string[]> => {
  const rules = new Map<string, string[]>();
  const add = (rule: CSSRule, media?: string) => {
    if (rule instanceof CSSMediaRule) {
      Array.from(rule.cssRules).forEach((r) => add(r, rule.media.mediaText));
      return;
    }
    if (!(rule instanceof CSSStyleRule)) {
      return;
    }
    const body = Array.from({ length: rule.style.length }, (_, i) => rule.style[i])
      .filter((name) => !VENDOR_PREFIXED.test(name))
      .map((name) => `${name}: ${rule.style.getPropertyValue(name)};`)
      .join(' ');
    if (body === '') {
      return;
    }
    new Set(rule.selectorText.match(/\.css-[a-z0-9]+/g) ?? []).forEach((cls) => {
      const selector = rule.selectorText.split(cls).join('&');
      let text = selector === '&' ? body : `${selector} { ${body} }`;
      if (media) {
        text = `@media ${media} { ${text} }`;
      }
      rules.set(cls.slice(1), [...(rules.get(cls.slice(1)) ?? []), text]);
    });
  };
  Array.from(document.styleSheets).forEach((sheet) => Array.from(sheet.cssRules).forEach((r) => add(r)));
  return rules;
};

// The rendered panel as stable markup: emotion classes become the CSS they
// apply, uuids are numbered in order of appearance, React useId values and
// the per-panel SVG id prefix built from one are dropped (they count every
// useId call made before, so they depend on what rendered earlier), and
// Grafana's own timeline slider is left out (its markup is Grafana's).
export const normalizedMarkup = (root: Element): string => {
  const rules = emotionRules();
  const ids = new Map<string, string>();
  const clone = root.cloneNode(true) as Element;
  clone.querySelectorAll('[data-testid="weathermap-timeline"] > div').forEach((el) => el.remove());
  [clone, ...Array.from(clone.querySelectorAll('*'))].forEach((el) => {
    Array.from(el.attributes).forEach((attr) => {
      let v = attr.value
        .replace(/wm-\d+-[A-Za-z0-9_]+-(?=(grad-[az]-|smallGrid\b|[a-z]))/g, 'wm-')
        .replace(/[:«]r[0-9a-z]+[:»]/g, '<useId>');
      if (['points', 'd', 'transform'].includes(attr.name)) {
        v = v.replace(/\s+/g, ' ').trim();
      }
      v = v.replace(UUID, (id) => {
        const key = id.toLowerCase();
        if (!ids.has(key)) {
          ids.set(key, `<id-${ids.size + 1}>`);
        }
        return ids.get(key)!;
      });
      el.setAttribute(attr.name, v);
    });
    const cls = el.getAttribute('class');
    if (cls === null) {
      return;
    }
    const tokens = cls.split(/\s+/).filter(Boolean);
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
  // `<` and `>` in an attribute (the numbered ids) as they are: parse5 8
  // escapes them where the baselines were recorded without. The same as
  // markupOf in renderSnapshot.ts, which release tags do not have.
  return clone.outerHTML.replace(/="[^"]*"/g, (attr) => attr.replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
};

const TESTIDS = [
  'link',
  'link-value-label',
  'scale-item',
  'color-scale',
  'status-legend',
  'link-down-marker',
  'node-down-badge',
  'link-anim-dot',
  'animation-legend',
  'weathermap-data-notice',
  'weathermap-timeline',
];
const TAGS = ['svg', 'polyline', 'polygon', 'rect', 'text', 'image', 'path', 'circle', 'g'];

// `text` keeps the first characters of the visible text, for a readable diff.
export const digest = (root: Element | null, text = 0): RenderDigest => {
  if (!root) {
    return { sha: 'empty', bytes: 0, counts: {} };
  }
  const markup = normalizedMarkup(root);
  const counts: Record<string, number> = {};
  TESTIDS.forEach((t) => {
    const n = root.querySelectorAll(`[data-testid="${t}"]`).length;
    if (n > 0) {
      counts[t] = n;
    }
  });
  TAGS.forEach((tag) => {
    const n = root.querySelectorAll(tag).length;
    if (n > 0) {
      counts[`<${tag}>`] = n;
    }
  });
  const out: RenderDigest = { sha: sha(markup), bytes: markup.length, counts };
  if (text > 0) {
    const t = (root.textContent ?? '').replace(/\s+/g, ' ').trim();
    out.text = t.length > text ? t.slice(0, text) + '…' : t;
  }
  return out;
};

// ---------------------------------------------------------------- running

const flush = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

const firstLine = (e: unknown) => String((e as Error)?.message ?? e).split('\n')[0];
const errorDigest = (e: unknown): RenderDigest => ({ error: firstLine(e), sha: 'error', bytes: 0, counts: {} });

const writesOf = (mock: jest.Mock, saved: Json, pick: (arg: Json) => Json): WriteDigest => ({
  calls: mock.mock.calls.length,
  writes: mock.mock.calls.map((c) => {
    const written = asSaved(pick(c[0]));
    return { sha: sha(stableIds(canonical(written))), changes: jsonChanges(saved, written).map(stableIds) };
  }),
});

const panelProps = (options: Json, onOptionsChange: (o: Json) => void, frames: DataFrame[]) =>
  ({
    id: 1,
    data: { state: LoadingState.Done, series: frames, timeRange: TIME_RANGE },
    timeRange: TIME_RANGE,
    timeZone: 'utc',
    options,
    fieldConfig: { defaults: {}, overrides: [] },
    width: 1000,
    height: 700,
    title: 'corpus',
    transparent: false,
    renderCounter: 0,
    replaceVariables,
    onOptionsChange,
    onFieldConfigChange: jest.fn(),
    onChangeTimeRange: jest.fn(),
    eventBus: { publish: jest.fn(), subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })), getStream: jest.fn() },
  }) as unknown as PanelProps<Json>;

const LIGHT = createTheme({ colors: { mode: 'light' } });
const DARK = createTheme({ colors: { mode: 'dark' } });

type Dump = (name: string, markup: string) => void;

// The tooltip shown while hovering `target`, or null when none shows.
const hoverDigest = (target: Element | null | undefined, testId: string, dump?: Dump): RenderDigest | null => {
  if (!target) {
    return null;
  }
  try {
    fireEvent.mouseMove(target, { clientX: 200, clientY: 150 });
    const tip = document.querySelector(`[data-testid="${testId}"]`);
    const d = tip ? digest(tip, 300) : null;
    if (tip && dump) {
      dump(testId, normalizedMarkup(tip));
    }
    fireEvent.mouseOut(target);
    fireEvent.mouseLeave(target);
    return d;
  } catch (e) {
    return errorDigest(e);
  }
};

interface RenderOptions {
  editMode?: boolean;
  theme?: 'dark' | 'light';
  // also hover, and scrub the timeline
  interact?: boolean;
  dump?: Dump;
}

interface Rendered {
  digest: RenderDigest;
  markup: string;
  onOptionsChange: jest.Mock;
  linkTooltip: RenderDigest | null;
  nodeTooltip: RenderDigest | null;
  scrubbed: RenderDigest | null;
}

const renderPanel = async (options: Json, frames: DataFrame[], opts: RenderOptions = {}): Promise<Rendered> => {
  const onOptionsChange = jest.fn();
  const spy = opts.editMode
    ? jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'))
    : null;
  const result: Rendered = {
    digest: errorDigest('not rendered'),
    markup: '',
    onOptionsChange,
    linkTooltip: null,
    nodeTooltip: null,
    scrubbed: null,
  };
  try {
    const { container } = render(
      <ThemeContext.Provider value={opts.theme === 'light' ? LIGHT : DARK}>
        <WeathermapPanel {...panelProps(options, onOptionsChange, frames)} />
      </ThemeContext.Provider>
    );
    await flush();
    const root = container.firstElementChild;
    result.digest = digest(root, opts.interact ? 300 : 0);
    result.markup = root ? normalizedMarkup(root) : '';
    if (opts.interact && root) {
      result.linkTooltip = hoverDigest(
        container.querySelector('[data-testid="link"] polyline'),
        'weathermap-link-tooltip',
        opts.dump
      );
      // Only nodes with tooltip metrics show one: hover the first that does,
      // through its label (the hover handler sits on the label's group).
      const nodes = Array.isArray(options?.weathermap?.nodes) ? options.weathermap.nodes : [];
      for (const n of nodes.filter((n: Json) => n?.label && n.tooltipMetrics?.length > 0)) {
        const label = replaceVariables(n.label);
        const text = Array.from(container.querySelectorAll('svg text')).find((t) => t.textContent === label);
        result.nodeTooltip = hoverDigest(text?.closest('g'), 'weathermap-node-tooltip', opts.dump);
        if (result.nodeTooltip) {
          break;
        }
      }
      // The timeline, when the map has one: scrub to the start of the range.
      const slider = container.querySelector('[role="slider"]');
      if (slider) {
        fireEvent.keyDown(slider, { key: 'Home', keyCode: 36 });
        await flush();
        result.scrubbed = digest(container.firstElementChild, 300);
        opts.dump?.('scrubbed', normalizedMarkup(container.firstElementChild!));
      }
    }
  } catch (e) {
    result.digest = errorDigest(e);
  } finally {
    cleanup();
    spy?.mockRestore();
  }
  return result;
};

// Grafana passes every write back in as the panel's new options. A write that
// does not settle keeps firing: count the calls, up to FEEDBACK_CAP.
const renderWithFeedback = async (options: Json, frames: DataFrame[], editMode = false) => {
  let calls = 0;
  const spy = editMode
    ? jest.spyOn(locationService, 'getSearch').mockReturnValue(new URLSearchParams('editPanel=1'))
    : undefined;
  const Host = () => {
    const [current, setCurrent] = useState(options);
    const count = useRef(0);
    const onOptionsChange = (next: Json) => {
      count.current++;
      calls = count.current;
      if (count.current < FEEDBACK_CAP) {
        setCurrent(asSaved({ ...current, ...next }));
      }
    };
    return <WeathermapPanel {...panelProps(current, onOptionsChange, frames)} />;
  };
  try {
    render(<Host />);
    for (let i = 0; i < 5; i++) {
      await flush();
    }
  } catch {
    // a crash is recorded by the plain render
  } finally {
    cleanup();
    spy?.mockRestore();
  }
  return calls;
};

// The editor opened and closed without a change: the first node and the
// first link picked (their forms mount) and their collapsed sections opened.
const SECTIONS = new Set([
  'Icon',
  'Padding',
  'Status',
  'Tooltip',
  'Advanced',
  'Colors',
  'Stroke and Arrow',
  'Link',
  'Style',
]);
const openAndCloseEditor = async (savedWm: Json, saved: Json, frames: DataFrame[]) => {
  const onChange = jest.fn();
  let error: string | undefined;
  try {
    const props = {
      value: asSaved(savedWm),
      onChange,
      context: { data: frames, options: asSaved(saved) },
      item: { id: 'weathermapEditor', settings: { placeholder: '' } },
    };
    const { container } = render(<WeathermapBuilder {...(props as Json)} />);
    await flush();
    for (const picker of ['nwm-node-picker', 'nwm-link-picker']) {
      const box = document.getElementById(picker);
      if (box) {
        fireEvent.keyDown(box, { key: 'ArrowDown', keyCode: 40 });
        await flush();
        fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });
        await flush();
      }
    }
    // Grafana's Collapse headers carry no aria state: open them by label.
    Array.from(container.querySelectorAll('button'))
      .filter((b) => SECTIONS.has((b.textContent ?? '').trim()))
      .forEach((b) => fireEvent.click(b));
    await flush();
  } catch (e) {
    error = firstLine(e);
  } finally {
    cleanup();
  }
  return { ...writesOf(onChange, savedWm, (o) => o), ...(error ? { error } : {}) };
};

const exportJson = async (savedWm: Json): Promise<CorpusResult['export']> => {
  // A panel with no map has nothing to export.
  if (savedWm === undefined) {
    return { equal: true, changes: [] };
  }
  // Export JSON downloads by clicking an anchor: one in the form's own markup
  // up to v1.7.3, one never put in the document since #649. Read the href of
  // the anchor it clicks, so both builds are read the same way.
  const hrefs: string[] = [];
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    hrefs.push(this.getAttribute('href') ?? '');
  });
  try {
    const { container } = render(<ExportForm {...({ value: asSaved(savedWm), onChange: jest.fn() } as Json)} />);
    const button = Array.from(container.querySelectorAll('button')).find((b) =>
      /Export JSON/.test(b.textContent ?? '')
    );
    fireEvent.click(button!);
    await flush();
    const json = JSON.parse(decodeURIComponent(hrefs[0].replace(/^data:text\/json;charset=utf-8,/, '')));
    return { equal: canonical(json) === canonical(asSaved(savedWm)), changes: jsonChanges(asSaved(savedWm), json) };
  } catch (e) {
    return { equal: false, changes: [], error: firstLine(e) };
  } finally {
    click.mockRestore();
    cleanup();
  }
};

export const runCorpusMap = async (panel: Json, dump?: Dump): Promise<CorpusResult> => {
  const saved = asSaved(corpusOptions(panel)) ?? {};
  const savedWm = saved.weathermap;
  const frames = corpusFrames(savedWm);
  const before = canonical(saved);

  const view = await renderPanel(saved, frames, { interact: true, dump });
  dump?.('view', view.markup);
  const mutated = canonical(saved) !== before;
  const light = await renderPanel(asSaved(saved), frames, { theme: 'light' });
  const noData = await renderPanel(asSaved(saved), [], {});
  const dropped = withoutNulls(saved);
  const nullsDropped = canonical(dropped) === canonical(saved) ? null : (await renderPanel(dropped, frames, {})).digest;
  const feedback = {
    calls: await renderWithFeedback(asSaved(saved), frames),
    edit: await renderWithFeedback(asSaved(saved), frames, true),
  };
  const edit = await renderPanel(asSaved(saved), frames, { editMode: true });
  dump?.('edit', edit.markup);
  const editor = await openAndCloseEditor(savedWm, saved, frames);
  const exported = await exportJson(savedWm);

  // Save -> reload: whatever the load wrote is saved, then loaded again. A
  // panel that writes only in the panel editor is saved from there.
  let roundTrip: CorpusResult['roundTrip'] = null;
  const lastWrite = (view.onOptionsChange.mock.calls.at(-1) ?? edit.onOptionsChange.mock.calls.at(-1))?.[0];
  if (lastWrite) {
    const reloaded = asSaved({ ...saved, ...lastWrite });
    const again = await renderPanel(reloaded, corpusFrames(reloaded.weathermap), { interact: true });
    dump?.('reload', again.markup);
    roundTrip = {
      secondLoad: writesOf(again.onOptionsChange, reloaded.weathermap, (o) => o?.weathermap),
      sameRender: again.markup === view.markup,
    };
  }

  return {
    render: {
      view: view.digest,
      linkTooltip: view.linkTooltip,
      nodeTooltip: view.nodeTooltip,
      light: light.digest,
      noData: noData.digest,
      scrubbed: view.scrubbed,
      nullsDropped,
    },
    load: writesOf(view.onOptionsChange, savedWm, (o) => o?.weathermap),
    feedback,
    mutated,
    editMode: { ...writesOf(edit.onOptionsChange, savedWm, (o) => o?.weathermap), render: edit.digest },
    editor,
    export: exported,
    roundTrip,
  };
};
