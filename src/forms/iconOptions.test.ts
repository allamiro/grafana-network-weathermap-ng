// #215: every picker entry must resolve to a bundled SVG and every bundled
// SVG must be selectable — a rename or deletion on either side otherwise
// silently produces broken node icons.
import * as fs from 'fs';
import * as path from 'path';
import { CloudIcons, OpticalIcons, VendorIcons } from './iconOptions';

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
