// #215: every picker entry must resolve to a bundled SVG and every bundled
// SVG must be selectable — a rename or deletion on either side otherwise
// silently produces broken node icons.
import * as fs from 'fs';
import * as path from 'path';
import { colorManipulator, createTheme } from '@grafana/data';
import { CloudIcons, OpticalIcons, VendorIcons, VendorLogosOnLight } from './iconOptions';
import { PLUGIN_PATH } from '../legacyPluginPaths';
import { nodeIconHref } from '../vendorLogos';

const iconDir = (set: string) => path.join(__dirname, '..', 'icons', set);

const setMatchesDisk = (set: string, names: string[]) => {
  const files = fs
    .readdirSync(iconDir(set))
    .filter((f) => f.endsWith('.svg'))
    .map((f) => f.replace(/\.svg$/, ''))
    .sort();
  expect([...names].sort()).toEqual(files);
};

test('cloud picker entries match the bundled cloud icons (#215)', () => {
  setMatchesDisk('cloud', CloudIcons);
  expect(CloudIcons.length).toBeGreaterThan(0);
});

test('vendor picker entries match the bundled vendor icons (#190)', () => {
  setMatchesDisk('vendors', VendorIcons);
});

test('optical picker entries match the bundled optical icons (#467)', () => {
  setMatchesDisk('optical', OpticalIcons);
  expect(OpticalIcons.length).toBeGreaterThan(0);
});

// The optical icons are generated (scripts/generate-optical-icons.js). Each one
// names itself for screen readers and stays self-contained: no scripts, event
// handlers, styles or references to anything outside the file.
test.each(OpticalIcons)('optical/%s.svg is a titled, self-contained SVG (#467)', (name) => {
  const svg = fs.readFileSync(path.join(iconDir('optical'), `${name}.svg`), 'utf8');
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  expect(doc.documentElement.nodeName).toBe('svg');
  expect(doc.documentElement.getAttribute('viewBox')).toMatch(/^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/);
  expect(doc.querySelector('svg > title')?.textContent?.trim()).toBeTruthy();
  // Check the parsed tree as well as the text: a text match alone misses
  // spacing variants such as `onload = "…"`.
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    expect(['script', 'style', 'foreignObject']).not.toContain(el.nodeName);
    for (const attr of Array.from(el.attributes)) {
      expect(attr.name).not.toMatch(/^on|^style$|href$/i);
      expect(attr.value).not.toMatch(/url\s*\(/i);
    }
  }
  expect(svg).not.toMatch(/<script|<style|<foreignObject|\son\w+\s*=|\sstyle\s*=|href\s*=|url\s*\(/i);
});

// #764: vendor logos come from Simple Icons, Wikimedia Commons and the vendors'
// own sites. Each plain logo keeps the Simple Icons layout: one fill on the
// root, a title, and shapes only, so a downloaded file cannot bring scripts,
// styles, event handlers or references into the plugin.
const vendorLogos = VendorIcons.filter((n) => !n.includes('-'));
const vendorDevices = VendorIcons.filter((n) => n.includes('-'));
const SHAPE_ATTRS: Record<string, string[]> = {
  path: ['d'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  polygon: ['points'],
  polyline: ['points'],
};

test.each(vendorLogos)('vendors/%s.svg is a titled, one-colour logo made of shapes only (#764)', (name) => {
  const svg = fs.readFileSync(path.join(iconDir('vendors'), `${name}.svg`), 'utf8');
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  const root = doc.documentElement;
  expect(root.nodeName).toBe('svg');
  expect(root.getAttribute('fill')).toMatch(/^#[0-9A-F]{6}$/i);
  expect(root.getAttribute('viewBox')).toBe('0 0 24 24');
  expect(Array.from(root.attributes, (a) => a.name).sort()).toEqual(['fill', 'role', 'viewBox', 'xmlns']);
  const [title, ...shapes] = Array.from(root.children);
  expect(title.nodeName).toBe('title');
  expect(title.textContent?.trim()).toBeTruthy();
  expect(shapes.length).toBeGreaterThan(0);
  for (const el of shapes) {
    expect(Object.keys(SHAPE_ATTRS)).toContain(el.nodeName);
    expect(el.children).toHaveLength(0);
    // geometry, a transform and a fill rule: never a colour of its own
    for (const attr of Array.from(el.attributes)) {
      expect([...SHAPE_ATTRS[el.nodeName], 'transform', 'fill-rule']).toContain(attr.name);
      expect(attr.value).toMatch(/^[-\w.,\s()]*$/);
    }
  }
});

// The device icons are composites made by scripts/generate-vendor-icons.js: a
// Networking shape with the vendor's logo as a corner badge (#190, #764).
const generator = require('../../scripts/generate-vendor-icons') as {
  COMPOSITES: Record<string, unknown>;
  renderComposite: (name: string) => string;
  renderOnLight: (name: string) => string | null;
};

test('every vendor device icon is drawn by scripts/generate-vendor-icons.js (#764)', () => {
  expect(Object.keys(generator.COMPOSITES).sort()).toEqual([...vendorDevices].sort());
});

test.each(vendorDevices)('vendors/%s.svg is what the generator draws (#764)', (name) => {
  const svg = fs.readFileSync(path.join(iconDir('vendors'), `${name}.svg`), 'utf8');
  expect(svg).toBe(generator.renderComposite(name));
});

// The device kind in a name picks the Networking shape, so an icon drawn with
// the wrong shape cannot be regenerated into the set unnoticed (#764).
const HYPERVISORS = ['proxmox', 'vmware'];
const shapeFor = (name: string): string | undefined => {
  if (name === 'cisco-aci') {
    // a switching fabric: the crossbar switch
    return 'atm-switch';
  }
  const [vendor, ...kind] = name.split('-');
  const shapes: Record<string, string> = {
    router: 'router',
    switch: 'switch',
    'load-balancer': 'switch',
    firewall: 'firewall',
    wireless: 'wireless-access-point',
    server: HYPERVISORS.includes(vendor) ? 'virtual-server' : 'server-2',
  };
  return shapes[kind.join('-')];
};

test.each(vendorDevices)('vendors/%s.svg draws the device its name says (#764)', (name) => {
  const shape = shapeFor(name);
  expect(shape).toBeDefined();
  const parse = (file: string) =>
    new DOMParser().parseFromString(fs.readFileSync(file, 'utf8'), 'image/svg+xml').documentElement;
  const device = parse(path.join(iconDir('vendors'), `${name}.svg`)).firstElementChild;
  const expected = parse(path.join(iconDir('networking'), `${shape}.svg`));
  expect(device?.nodeName).toBe('svg');
  expect(device?.getAttribute('viewBox')).toBe(expected.getAttribute('viewBox'));
  expect(device?.innerHTML).toBe(expected.innerHTML);
});

// #722: a plain logo is drawn straight on the map, in the file the panel picks
// for the map's background: its own file on a dark map, its darker variant on
// a light map when it has one. Either way it has to read there: at least 3:1
// against Grafana's dark panel colour, and against white and Grafana's light
// canvas.
const DARK_MAP = '#181B1F';
const LIGHT_MAPS = ['#FFFFFF', '#F4F5F5'];
const mapTheme = createTheme();
const parseSvg = (file: string) =>
  new DOMParser().parseFromString(fs.readFileSync(file, 'utf8'), 'image/svg+xml').documentElement;
const drawnOn = (name: string, background: string) =>
  path.join(
    __dirname,
    '..',
    nodeIconHref(`${PLUGIN_PATH}icons/vendors/${name}.svg`, background, mapTheme).slice(PLUGIN_PATH.length)
  );
const fillOf = (file: string) => parseSvg(file).getAttribute('fill') ?? '';

test.each(vendorLogos)('vendors/%s.svg reads on a dark map (#722)', (name) => {
  const file = drawnOn(name, DARK_MAP);
  expect(file).toBe(path.join(iconDir('vendors'), `${name}.svg`));
  expect(colorManipulator.getContrastRatio(fillOf(file), DARK_MAP)).toBeGreaterThanOrEqual(3);
});

test.each(vendorLogos)('vendors/%s.svg, as drawn on a light map, reads there (#722)', (name) => {
  const ratios = LIGHT_MAPS.map((background) =>
    colorManipulator.getContrastRatio(fillOf(drawnOn(name, background)), background)
  );
  expect(Math.min(...ratios)).toBeGreaterThanOrEqual(3);
});

// The variants are written by scripts/generate-vendor-icons.js, and the panel
// knows them by VendorLogosOnLight: the two must name the same logos.
const onLightDir = path.join(iconDir('vendors'), 'onlight');

test('vendors/onlight holds a variant for exactly the logos the generator darkens (#722)', () => {
  const files = fs
    .readdirSync(onLightDir)
    .filter((f) => f.endsWith('.svg'))
    .map((f) => f.replace(/\.svg$/, ''))
    .sort();
  expect([...VendorLogosOnLight].sort()).toEqual(files);
  expect(vendorLogos.filter((name) => generator.renderOnLight(name) !== null).sort()).toEqual(files);
});

const hsl = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s };
};

// The variant is the same logo, only darker: a brand colour keeps its hue
// (Cisco stays blue, NVIDIA green), a light neutral becomes a dark grey.
test.each(VendorLogosOnLight)('vendors/onlight/%s.svg is the same logo, darker, in its own hue (#722)', (name) => {
  const variant = fs.readFileSync(path.join(onLightDir, `${name}.svg`), 'utf8');
  expect(variant).toBe(generator.renderOnLight(name));
  const plain = fs.readFileSync(path.join(iconDir('vendors'), `${name}.svg`), 'utf8');
  const [plainFill, variantFill] = [plain, variant].map((svg) => /^<svg fill="(#[0-9A-F]{6})"/i.exec(svg)?.[1] ?? '');
  expect(variant.replace(variantFill, '')).toBe(plain.replace(plainFill, ''));
  expect(colorManipulator.getLuminance(variantFill)).toBeLessThan(colorManipulator.getLuminance(plainFill));
  const [from, to] = [hsl(plainFill), hsl(variantFill)];
  const hueShift = Math.min(Math.abs(from.h - to.h), 360 - Math.abs(from.h - to.h));
  expect(from.s < 0.05 ? to.s < 0.15 : hueShift < 3 && to.s > from.s - 0.05).toBe(true);
});

test('the vendors asked for in #764 are in the picker', () => {
  expect(VendorIcons).toEqual(
    expect.arrayContaining([
      'cisco',
      'cisco-aci',
      'cisco-firewall',
      'cisco-router',
      'cisco-switch',
      'dynfi',
      'dynfi-firewall',
      'extreme',
      'extreme-firewall',
      'extreme-router',
      'extreme-switch',
      'forcepoint',
      'forcepoint-firewall',
      'proxmox',
      'proxmox-server',
      'stormshield',
      'stormshield-firewall',
    ])
  );
});

// Logos that are not from Simple Icons each name their source in NOTICE.
test.each([
  'arista',
  'aruba',
  'cambium',
  'checkpoint',
  'dynfi',
  'extreme',
  'forcepoint',
  'meraki',
  'ruckus',
  'sophos',
  'stormshield',
  'watchguard',
  'zyxel',
])('NOTICE names the source of vendors/%s.svg (#764)', (name) => {
  const notice = fs.readFileSync(path.join(__dirname, '..', '..', 'NOTICE'), 'utf8');
  expect(notice).toContain(`src/icons/vendors/${name}.svg`);
});
