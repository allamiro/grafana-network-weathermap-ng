// Upgrade corpus (#559): the data side, shared by the jest harness
// (upgradeCorpusHarness.tsx) and the E2E spec (tests/upgradeCorpus.spec.ts).
// Plain TypeScript, no Grafana or React imports, so Playwright can load it.
//
// Every map is drawn with the same data: one series per query the map binds,
// named exactly as bound (after template interpolation), with values that are
// a fixed function of the name.

type Json = any;

export interface CorpusSeries {
  // the display name the map binds
  name: string;
  // the field that binds it: query, bandwidthQuery, statusQuery, ...
  key: string;
  // samples at the start, middle and end of the time range
  values: [number, number, number];
}

// Template variables resolve to "<name>-1": $host, ${host}, ${host:fmt} and
// [[host]] all become host-1.
export const replaceVariables = (s: string): string =>
  typeof s === 'string'
    ? s.replace(/\$\{(\w+)(?::[^}]*)?\}|\[\[(\w+)(?::[^\]]*)?\]\]|\$(\w+)/g, (_m, a, b, c) => `${a ?? b ?? c}-1`)
    : s;

const fnv = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
};

// Every string bound to a query anywhere in the map: link sides, bandwidth,
// status, tooltip metrics, and any query field a later release adds.
const queryRefs = (wm: Json): Array<{ key: string; name: string }> => {
  const out: Array<{ key: string; name: string }> = [];
  const walk = (o: Json, key: string) => {
    if (typeof o === 'string') {
      if (/query/i.test(key) && o.trim() !== '') {
        out.push({ key, name: o });
      }
      return;
    }
    if (o && typeof o === 'object') {
      Object.keys(o).forEach((k) => walk(o[k], Array.isArray(o) ? key : k));
    }
  };
  walk(wm, '');
  return out;
};

export const corpusSeries = (wm: Json): CorpusSeries[] => {
  const signed = !!wm?.settings?.link?.signedValues;
  const seen = new Map<string, string>();
  queryRefs(wm).forEach(({ key, name }) => {
    const resolved = replaceVariables(name);
    if (!seen.has(resolved)) {
      seen.set(resolved, key);
    }
  });
  return Array.from(seen.entries()).map(([name, key]) => {
    const h = fnv(name);
    let values: [number, number, number];
    if (/status/i.test(key)) {
      values = [1, 1, h % 4 === 0 ? 0 : 1];
    } else if (/bandwidth/i.test(key)) {
      values = [1e9, 1e9, 1e10];
    } else if (signed) {
      values = [-(h % 300) / 10 - 1, -(h % 200) / 10 - 2, -(h % 350) / 10];
    } else {
      values = [(h % 1000) * 1e5, (h % 500) * 1e6, (h % 997) * 1e6];
    }
    return { name, key, values };
  });
};

// A huge map is stored as {generate: {nodes, links, seed}} so the repo stays
// small; it expands to the same map every time.
export const expandGenerated = (wm: Json): Json => {
  if (!wm || !wm.generate) {
    return wm;
  }
  const { nodes: nn, links: ln, seed } = wm.generate;
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const cols = Math.ceil(Math.sqrt(nn));
  const anchor = () => ({ numLinks: 0, numFilledLinks: 0 });
  const nodes = Array.from({ length: nn }, (_, i) => ({
    id: `gen-node-${i}`,
    position: [40 + (i % cols) * 90, 30 + Math.floor(i / cols) * 60],
    label: `n${i}`,
    anchors: { 0: anchor(), 1: anchor(), 2: anchor(), 3: anchor(), 4: anchor() },
    useConstantSpacing: false,
    compactVerticalLinks: false,
    padding: { vertical: 4, horizontal: 10 },
    colors: { font: '#ccccdc', background: '#22252b', border: '#5794F2', statusDown: '#ff0000' },
    nodeIcon: {
      src: '',
      name: '',
      size: { width: 0, height: 0 },
      padding: { vertical: 0, horizontal: 0 },
      drawInside: false,
    },
    isConnection: false,
  }));
  const links = Array.from({ length: ln }, (_, i) => {
    const a = Math.floor(rnd() * nn);
    const right = (a % cols) + 1 < cols && a + 1 < nn;
    const b = right && rnd() < 0.6 ? a + 1 : Math.min(nn - 1, a + cols);
    const z = b === a ? (a + 1) % nn : b;
    const side = (end: string) => ({
      bandwidth: 1e9,
      query: `gen ${i} ${end}`,
      labelOffset: 55,
      anchor: 0,
      dashboardLink: '',
    });
    return {
      id: `gen-link-${i}`,
      nodes: [nodes[a], nodes[z]],
      sides: { A: side('a'), Z: side('z') },
      units: 'bps',
      arrows: { width: 6, height: 8, offset: 2 },
      stroke: 4,
      showThroughputPercentage: false,
    };
  });
  return {
    version: wm.version,
    id: 'generated',
    nodes,
    links,
    scale: [
      { percent: 0, color: '#37872D' },
      { percent: 50, color: '#FADE2A' },
      { percent: 80, color: '#C4162A' },
    ],
    settings: {
      link: {
        spacing: { horizontal: 10, vertical: 5 },
        stroke: { color: '#555555' },
        label: { background: '#222222', border: '#444444', font: '#eeeeee' },
        showAllWithPercentage: false,
      },
      fontSizing: { node: 8, link: 6 },
      panel: {
        backgroundColor: '#111217',
        showTimestamp: true,
        panelSize: { width: cols * 90 + 40, height: Math.ceil(nn / cols) * 60 + 40 },
        zoomScale: 0,
        offset: { x: 0, y: 0 },
        grid: { enabled: false, size: 10, guidesEnabled: false },
      },
      tooltip: {
        fontSize: 9,
        backgroundColor: '#111217',
        inboundColor: '#00cf00',
        outboundColor: '#fade2a',
        scaleToBandwidth: false,
      },
      scale: {
        position: { x: 0, y: 0 },
        size: { width: 40, height: 160 },
        title: 'Load',
        fontSizing: { title: 12, threshold: 10 },
      },
    },
  };
};

// The panel options a corpus file saves, generated maps expanded.
export const corpusOptions = (panel: Json): Json => {
  const options = panel.options ?? {};
  if (options.weathermap && options.weathermap.generate) {
    return { ...options, weathermap: expandGenerated(options.weathermap) };
  }
  return options;
};
