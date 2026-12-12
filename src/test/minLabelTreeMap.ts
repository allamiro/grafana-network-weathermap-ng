// The map in the Minimum Label Size screenshots (#545): a small tree, a core
// router over two distribution switches over three access switches, on a
// 600 x 600 Viewbox, every link with port labels at both ends and a value on
// each side. In a default 12 x 8 dashboard panel (about 680 x 238 for the
// map) it is drawn at 0.397, its 7 px link labels at 2.8 px on screen.
import { DataFrame, toDataFrame } from '@grafana/data';

type Json = any;

const NODES: Array<[string, [number, number]]> = [
  ['core-rtr-01', [300, 110]],
  ['dist-sw-01', [150, 290]],
  ['dist-sw-02', [450, 290]],
  ['access-01', [80, 480]],
  ['access-02', [260, 480]],
  ['access-03', [500, 480]],
];
const LINKS: Array<[number, number, string, string]> = [
  [0, 1, 'Te0/0/1', 'Te1/1'],
  [0, 2, 'Te0/0/2', 'Te1/1'],
  [1, 3, 'Gi1/0/1', 'Gi0/1'],
  [1, 4, 'Gi1/0/2', 'Gi0/1'],
  [2, 5, 'Gi1/0/1', 'Gi0/1'],
];
// Each link's out reading, in bits per second; its in reading is 0.55 of it.
const VALUES = [320e6, 610e6, 150e6, 870e6, 45e6];

/** The 12 x 8 panel's map area in the screenshots. */
export const TREE_PANEL_12X8 = { width: 680, height: 238 };

const node = (i: number, label: string, position: [number, number], links: number): Json => ({
  id: `n${i}`,
  position,
  label,
  anchors: {
    0: { numLinks: links, numFilledLinks: 0 },
    1: { numLinks: 0, numFilledLinks: 0 },
    2: { numLinks: 0, numFilledLinks: 0 },
    3: { numLinks: 0, numFilledLinks: 0 },
    4: { numLinks: 0, numFilledLinks: 0 },
  },
  useConstantSpacing: false,
  compactVerticalLinks: false,
  padding: { vertical: 4, horizontal: 10 },
  colors: { font: '#ccccdc', background: '#22252b', border: '#5794F2', statusDown: '#ff0000' },
  nodeIcon: {
    src: '',
    name: '',
    size: { width: 40, height: 40 },
    padding: { vertical: 0, horizontal: 0 },
    drawInside: false,
  },
  isConnection: false,
});

/** The map, with settings.fontSizing.minOnScreen set to `minOnScreen` unless it is undefined. */
export const treeDemoMap = (minOnScreen?: number): Json => {
  const counts = NODES.map((_, i) => LINKS.filter(([a, z]) => a === i || z === i).length);
  const nodes = NODES.map(([label, pos], i) => node(i, label, pos, counts[i]));
  return {
    version: 14,
    id: 'wm545-tree',
    nodes,
    links: LINKS.map(([a, z, pa, pz], k) => ({
      id: `l${k}`,
      nodes: [JSON.parse(JSON.stringify(nodes[a])), JSON.parse(JSON.stringify(nodes[z]))],
      sides: {
        A: { bandwidth: 1e9, query: `link${k} out`, labelOffset: 55, anchor: 0, dashboardLink: '', portLabel: pa },
        Z: { bandwidth: 1e9, query: `link${k} in`, labelOffset: 55, anchor: 0, dashboardLink: '', portLabel: pz },
      },
      units: 'bps',
      arrows: { width: 8, height: 10, offset: 2 },
      stroke: 5,
      showThroughputPercentage: false,
    })),
    scale: [
      { percent: 0, color: '#73BF69' },
      { percent: 40, color: '#FADE2A' },
      { percent: 60, color: '#FF9830' },
      { percent: 80, color: '#F2495C' },
      { percent: 95, color: '#C4162A' },
    ],
    settings: {
      link: {
        spacing: { horizontal: 10, vertical: 5 },
        stroke: { color: '#8e8e8e' },
        label: { background: '#22252b', border: '#5a5f69', font: '#ccccdc' },
        showAllWithPercentage: false,
      },
      fontSizing: { node: 10, link: 7, ...(minOnScreen === undefined ? {} : { minOnScreen }) },
      panel: {
        backgroundColor: '#181b1f',
        showTimestamp: true,
        panelSize: { width: 600, height: 600 },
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
        textColor: '#ccccdc',
      },
      scale: {
        position: { x: 0, y: 0 },
        size: { width: 30, height: 120 },
        title: 'Traffic Load',
        fontSizing: { title: 14, threshold: 12 },
      },
    },
  };
};

/** Its readings: "link<k> out" and "link<k> in", as the screenshots' test data queries. */
export const treeDemoFrames = (): DataFrame[] =>
  VALUES.flatMap((v, k) =>
    (
      [
        ['out', 1],
        ['in', 0.55],
      ] as const
    ).map(([dir, f]) =>
      toDataFrame({
        name: `link${k} ${dir}`,
        fields: [
          { name: 'Time', values: [1000, 2000] },
          { name: 'Value', values: [v * f * 0.9, v * f], config: { displayNameFromDS: `link${k} ${dir}` } },
        ],
      })
    )
  );
