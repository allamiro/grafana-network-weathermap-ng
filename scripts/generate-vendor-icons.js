#!/usr/bin/env node
/*
 * Draws the vendor device icons (src/icons/vendors/<vendor>-<device>.svg,
 * #190, #435, #764): a device shape from the bundled Networking set with the
 * vendor's logo (src/icons/vendors/<vendor>.svg) as a round badge in the
 * bottom-right corner. Every badge shares the size, position and backing set
 * here, so change them here and regenerate rather than editing an SVG:
 *   node scripts/generate-vendor-icons.js
 *
 * The plain logos are not drawn here. They are brand logos (Simple Icons,
 * Wikimedia Commons or the vendor's own site, see NOTICE) kept in the Simple
 * Icons layout: one fill on the root, a title, then shapes only. This script
 * does write their light-map variants (vendors/onlight/<vendor>.svg, #722):
 * see renderOnLight.
 */
const fs = require('fs');
const path = require('path');

const ICONS = path.join(__dirname, '..', 'src', 'icons');
const OUT = path.join(ICONS, 'vendors');

// The dark badge most logos sit on. A logo whose brand colour is too dark to
// read on it uses a light neutral fill instead (in its plain logo file).
const DARK = { fill: '#1A1E26', x: 63, y: 64, size: 28 };
// VMware's grey, wide wordmark is unreadable on the dark badge: it gets a
// light badge and a larger logo box (#435).
const LIGHT = { fill: '#ECEFF1', x: 59, y: 60, size: 36 };

// Device kind -> Networking shape.
const ROUTER = 'router';
const SWITCH = 'switch';
const FIREWALL = 'firewall';
const SERVER = 'server-2';
const VIRTUAL_SERVER = 'virtual-server';
const WIRELESS = 'wireless-access-point';
// A load balancer is drawn as a switch, as F5's always has been.
const LOAD_BALANCER = SWITCH;
// Cisco ACI is a switching fabric: the crossbar switch shape.
const FABRIC = 'atm-switch';

// name -> [vendor logo, Networking shape, badge]
const COMPOSITES = {
  'arista-router': ['arista', ROUTER],
  'arista-switch': ['arista', SWITCH],
  'aruba-switch': ['aruba', SWITCH],
  'aruba-wireless': ['aruba', WIRELESS],
  'cambium-wireless': ['cambium', WIRELESS],
  'checkpoint-firewall': ['checkpoint', FIREWALL],
  'cisco-aci': ['cisco', FABRIC],
  'cisco-firewall': ['cisco', FIREWALL],
  'cisco-router': ['cisco', ROUTER],
  'cisco-switch': ['cisco', SWITCH],
  'citrix-load-balancer': ['citrix', LOAD_BALANCER],
  'dell-server': ['dell', SERVER],
  'dell-switch': ['dell', SWITCH],
  'dynfi-firewall': ['dynfi', FIREWALL],
  'ericsson-router': ['ericsson', ROUTER],
  'extreme-firewall': ['extreme', FIREWALL],
  'extreme-router': ['extreme', ROUTER],
  'extreme-switch': ['extreme', SWITCH],
  'f5-load-balancer': ['f5', LOAD_BALANCER],
  'forcepoint-firewall': ['forcepoint', FIREWALL],
  'fortinet-firewall': ['fortinet', FIREWALL],
  'fortinet-switch': ['fortinet', SWITCH],
  'hp-server': ['hp', SERVER],
  'hp-switch': ['hp', SWITCH],
  'huawei-router': ['huawei', ROUTER],
  'huawei-server': ['huawei', SERVER],
  'huawei-switch': ['huawei', SWITCH],
  'juniper-firewall': ['juniper', FIREWALL],
  'juniper-router': ['juniper', ROUTER],
  'juniper-switch': ['juniper', SWITCH],
  'lenovo-server': ['lenovo', SERVER],
  'meraki-firewall': ['meraki', FIREWALL],
  'meraki-switch': ['meraki', SWITCH],
  'meraki-wireless': ['meraki', WIRELESS],
  'mikrotik-router': ['mikrotik', ROUTER],
  'mikrotik-switch': ['mikrotik', SWITCH],
  'mikrotik-wireless': ['mikrotik', WIRELESS],
  'netgear-switch': ['netgear', SWITCH],
  'nokia-router': ['nokia', ROUTER],
  'nutanix-server': ['nutanix', SERVER],
  'nvidia-server': ['nvidia', SERVER],
  'nvidia-switch': ['nvidia', SWITCH],
  'openwrt-router': ['openwrt', ROUTER],
  'opnsense-firewall': ['opnsense', FIREWALL],
  'paloalto-firewall': ['paloalto', FIREWALL],
  'pfsense-firewall': ['pfsense', FIREWALL],
  // Proxmox VE is a hypervisor, drawn like VMware's.
  'proxmox-server': ['proxmox', VIRTUAL_SERVER],
  'ruckus-switch': ['ruckus', SWITCH],
  'ruckus-wireless': ['ruckus', WIRELESS],
  'sonicwall-firewall': ['sonicwall', FIREWALL],
  'sophos-firewall': ['sophos', FIREWALL],
  'stormshield-firewall': ['stormshield', FIREWALL],
  'supermicro-server': ['supermicro', SERVER],
  'tplink-switch': ['tplink', SWITCH],
  'tplink-wireless': ['tplink', WIRELESS],
  'ubiquiti-switch': ['ubiquiti', SWITCH],
  'ubiquiti-wireless': ['ubiquiti', WIRELESS],
  'vmware-server': ['vmware', VIRTUAL_SERVER, LIGHT],
  'watchguard-firewall': ['watchguard', FIREWALL],
  'zyxel-firewall': ['zyxel', FIREWALL],
  'zyxel-switch': ['zyxel', SWITCH],
  'zyxel-wireless': ['zyxel', WIRELESS],
};

const read = (file) => fs.readFileSync(file, 'utf8');

// A plain logo: <svg fill="#hex" role="img" viewBox="..." xmlns="..."><title>..</title>shapes</svg>
const LOGO =
  /^<svg fill="(#[0-9A-Fa-f]{6})" role="img" viewBox="([^"]+)" xmlns="http:\/\/www\.w3\.org\/2000\/svg"><title>[^<]*<\/title>(.*)<\/svg>\n?$/s;

const logo = (vendor) => {
  const m = read(path.join(OUT, `${vendor}.svg`)).match(LOGO);
  if (!m) {
    throw new Error(`vendors/${vendor}.svg is not in the plain logo layout`);
  }
  const [, fill, viewBox, shapes] = m;
  // A single path takes the fill itself; several share it from a group.
  const one = shapes.match(/^<path (d="[^"]*")\/>$/);
  const body = one ? `<path fill="${fill}" ${one[1]}/>` : `<g fill="${fill}">${shapes}</g>`;
  return { viewBox, body };
};

const renderComposite = (name) => {
  const spec = COMPOSITES[name];
  if (!spec) {
    throw new Error(`no vendor device icon called ${name}`);
  }
  const [vendor, shape, badge = DARK] = spec;
  const device = read(path.join(ICONS, 'networking', `${shape}.svg`))
    .trim()
    .replace(/^<svg /, '<svg x="0" y="0" width="100" height="100" ');
  const { viewBox, body } = logo(vendor);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">\n' +
    `${device}\n` +
    `<circle cx="77" cy="78" r="21" fill="${badge.fill}" stroke="#3A4152" stroke-width="1.5"/>\n` +
    `<svg x="${badge.x}" y="${badge.y}" width="${badge.size}" height="${badge.size}" viewBox="${viewBox}">${body}</svg>\n` +
    '</svg>\n'
  );
};

// Light maps (#722). A plain logo is drawn straight on the map, so a fill that
// fades into a light map (under 3:1 on white or on Grafana's light canvas)
// gets a variant the panel draws there instead: a brand colour darkened in its
// own hue and saturation until it reaches 4.5:1 on white, a light neutral as
// a dark grey. Dark maps keep drawing the logo's own file.
const ONLIGHT = path.join(OUT, 'onlight');
const WHITE = '#FFFFFF';
const LIGHT_CANVAS = '#F4F5F5';
const ON_LIGHT_GREY = '#646A73';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const toHsl = (hex) => {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) {
    return [0, 0, l];
  }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
const fromHsl = (h, s, l) => {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const hex = (v) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`.toUpperCase();
};
const readsOnLight = (fill) => contrast(fill, WHITE) >= 3 && contrast(fill, LIGHT_CANVAS) >= 3;

const onLightFill = (fill) => {
  const [h, s, l] = toHsl(fill);
  if (s === 0) {
    return ON_LIGHT_GREY;
  }
  for (let step = 0; step <= 200; step++) {
    const darker = fromHsl(h, s, l - step * 0.005);
    if (contrast(darker, WHITE) >= 4.5 && contrast(darker, LIGHT_CANVAS) >= 3) {
      return darker;
    }
  }
  throw new Error(`no light-map colour for ${fill}`);
};

// The light-map variant of a plain logo, or null when its own fill reads on a
// light map. Only the fill changes.
const renderOnLight = (vendor) => {
  const svg = read(path.join(OUT, `${vendor}.svg`));
  const m = svg.match(LOGO);
  if (!m) {
    throw new Error(`vendors/${vendor}.svg is not in the plain logo layout`);
  }
  const fill = m[1].toUpperCase();
  return readsOnLight(fill) ? null : svg.replace(/^<svg fill="#[0-9A-Fa-f]{6}"/, `<svg fill="${onLightFill(fill)}"`);
};

if (require.main === module) {
  for (const name of Object.keys(COMPOSITES)) {
    fs.writeFileSync(path.join(OUT, `${name}.svg`), renderComposite(name));
  }
  console.log(`wrote ${Object.keys(COMPOSITES).length} icons to ${path.relative(process.cwd(), OUT)}`);

  fs.mkdirSync(ONLIGHT, { recursive: true });
  for (const file of fs.readdirSync(ONLIGHT).filter((f) => f.endsWith('.svg'))) {
    fs.unlinkSync(path.join(ONLIGHT, file));
  }
  const logos = fs
    .readdirSync(OUT)
    .filter((f) => /^[a-z0-9]+\.svg$/.test(f))
    .map((f) => f.replace(/\.svg$/, ''));
  const variants = logos.filter((vendor) => {
    const svg = renderOnLight(vendor);
    if (svg !== null) {
      fs.writeFileSync(path.join(ONLIGHT, `${vendor}.svg`), svg);
    }
    return svg !== null;
  });
  console.log(`wrote ${variants.length} light-map variants to ${path.relative(process.cwd(), ONLIGHT)}`);
}

module.exports = { COMPOSITES, renderComposite, renderOnLight };
