#!/usr/bin/env node
'use strict';

// The weathermap testing data exporter: simulated network telemetry for the
// demo dashboards, served on :8080 in the Prometheus text format, plus the
// background pictures some demos load. Plain Node, no dependencies.
//
// Every 2 seconds it runs one update ("step") of every simulation. The values
// are a function of the step count and the wall clock: Perlin noise moves
// with the step, and the scripted events (flaps, cuts, brownouts, rain fades)
// follow the minute of the hour.
//
// Test hooks:
//   EXPORTER_NOW=<Unix ms>  run the simulated clock from this instant, 2 s per
//                           step, instead of the wall clock;
//   EXPORTER_STEPS=<n>      with EXPORTER_NOW, run steps 0 to n at once and
//                           then serve that state without further updates;
//   EXPORTER_PORT=<port>    listen on another port than 8080.

const http = require('node:http');
const zlib = require('node:zlib');

const { Perlin } = require('./lib/perlin');
const { Registry } = require('./lib/registry');
const { pictures } = require('./svg');

const updateDelay = 2000;

// createExporter registers every simulation's metrics and returns the update
// and exposition functions.
function createExporter() {
  const reg = new Registry();
  // perlin.NewPerlin(2, 1, 3, 0) in the Go exporter: alpha 2, beta 1,
  // 3 octaves, math/rand seed 0.
  const p = new Perlin(2, 1, 3);

  const wan = require('./sim/wan').register(reg);
  const bgp = require('./sim/bgp').register(reg);
  const pon = require('./sim/pon').register(reg);
  const dwdm = require('./sim/dwdm').register(reg);
  const sfp = require('./sim/sfp').register(reg);
  const microwave = require('./sim/microwave').register(reg);
  const leafSpine = require('./sim/leafspine').register(reg);
  const sdwan = require('./sim/sdwan').register(reg);
  const mpls = require('./sim/mpls').register(reg);
  const ix = require('./sim/ix').register(reg);
  const cloud = require('./sim/cloud').register(reg);

  // The scrape handler's own metrics, as Go's promhttp.Handler() exports them.
  const inFlight = reg.gaugeVec(
    'promhttp_metric_handler_requests_in_flight',
    'Current number of scrapes being served.',
    []
  );
  const requests = reg.counterVec(
    'promhttp_metric_handler_requests_total',
    'Total number of scrapes by HTTP status code.',
    ['code']
  );
  inFlight.set([], 0);
  for (const code of ['200', '500', '503']) {
    requests.set([code], 0);
  }

  function tick(step, nowMs) {
    // Legacy series for the DEV migration-fixture dashboard.
    wan.simulateLegacy(p, step);
    wan.simulate(p, step, nowMs);
    wan.simulatePorts(nowMs);
    bgp(step, nowMs);
    pon(p, step, nowMs);
    dwdm(p, step, nowMs);
    sfp(p, step, nowMs);
    microwave(p, step, nowMs);
    leafSpine(p, step, nowMs);
    sdwan(p, step, nowMs);
    mpls(p, step, nowMs);
    ix(p, step, nowMs);
    cloud(p, step, nowMs);
  }

  // scrape renders the exposition the way promhttp does: the in-flight gauge
  // counts this scrape, the request counter only the ones before it.
  function scrape() {
    inFlight.set([], inFlight.get([]) + 1);
    try {
      return reg.render();
    } finally {
      inFlight.set([], inFlight.get([]) - 1);
      requests.set(['200'], requests.get(['200']) + 1);
    }
  }

  return { tick, render: () => reg.render(), scrape };
}

// The text format's content type, negotiated from the Accept header as
// prometheus/common's expfmt.Negotiate does for the text format, including
// the name-escaping scheme a scraper asks for. (Go also offered protobuf to a
// scraper that asks for it; nothing in this stack does.)
const textFormat = 'text/plain; version=0.0.4; charset=utf-8';
const escapingSchemes = new Set(['allow-utf-8', 'underscores', 'dots', 'values']);

function parseAccept(header) {
  const out = [];
  for (const part of (header || '').split(',')) {
    const pieces = part.trim().split(';');
    const range = pieces[0].split('/');
    const type = range[0].trim();
    let subType;
    if (range.length === 1 && type === '*') {
      subType = '*';
    } else if (range.length === 2) {
      subType = range[1].trim();
    } else {
      continue;
    }
    const a = { type, subType, q: 1, params: {}, index: out.length };
    for (const param of pieces.slice(1)) {
      const eq = param.indexOf('=');
      if (eq < 0) {
        continue;
      }
      const key = param.slice(0, eq).trim();
      if (key === 'q') {
        a.q = parseFloat(param.slice(eq + 1)) || 0;
      } else {
        a.params[key] = param.slice(eq + 1).trim();
      }
    }
    out.push(a);
  }
  const specificity = (a) => (a.type === '*' ? 0 : a.subType === '*' ? 1 : 2);
  return out.sort((a, b) => b.q - a.q || specificity(b) - specificity(a) || a.index - b.index);
}

function negotiateContentType(accept) {
  let escaping = 'underscores';
  for (const ac of parseAccept(accept)) {
    if (escapingSchemes.has(ac.params.escaping)) {
      escaping = ac.params.escaping;
    }
    const typeOk = ac.type === '*' || ac.type === 'text';
    const subOk = ac.subType === '*' || ac.subType === 'plain';
    let version = ac.params.version ?? '';
    if (version === '' && ac.type === 'text' && ac.subType === 'plain') {
      version = '0.0.4';
    }
    if (typeOk && subOk && version === '0.0.4') {
      break;
    }
  }
  return `${textFormat}; escaping=${escaping}`;
}

// gzip if the scraper asks for it, as promhttp (via gddo's
// NegotiateContentEncoding over identity and gzip) decides.
function wantsGzip(acceptEncoding) {
  const specs = [];
  for (const part of (acceptEncoding || '').split(',')) {
    const [value, ...params] = part.split(';').map((s) => s.trim());
    if (!value) {
      continue;
    }
    let q = 1;
    for (const param of params) {
      const [k, v] = param.split('=').map((s) => s.trim());
      if (k === 'q') {
        q = parseFloat(v) || 0;
      }
    }
    specs.push({ value: value.toLowerCase(), q });
  }
  let best = 'identity';
  let bestQ = -1;
  for (const offer of ['identity', 'gzip']) {
    for (const spec of specs) {
      if (spec.q > bestQ && (spec.value === '*' || spec.value === offer)) {
        bestQ = spec.q;
        best = offer;
      }
    }
  }
  return bestQ !== 0 && best === 'gzip';
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
  res.end('404 page not found\n');
}

function createServer(exporter) {
  return http.createServer((req, res) => {
    const q = req.url.indexOf('?');
    const pathname = q < 0 ? req.url : req.url.slice(0, q);
    // Only the exact routes below are served. Go's ServeMux redirected an
    // unclean path (/./metrics) to the clean one; that redirect is left out,
    // because a Location built from the request path can send a browser to
    // another site (/./\host becomes /\host, which browsers read as //host).
    // Nothing in the stack requests an unclean path.
    if (pathname === '/metrics') {
      const body = Buffer.from(exporter.scrape());
      res.setHeader('Content-Type', negotiateContentType(req.headers.accept));
      res.setHeader('Vary', ['Accept', 'Accept-Encoding']);
      if (wantsGzip(req.headers['accept-encoding'])) {
        res.setHeader('Content-Encoding', 'gzip');
        res.writeHead(200);
        res.end(zlib.gzipSync(body));
      } else {
        res.writeHead(200);
        res.end(body);
      }
      return;
    }
    const picture = Object.hasOwn(pictures, pathname) ? pictures[pathname] : null;
    if (picture) {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=3600' });
      res.end(picture);
      return;
    }
    notFound(res);
  });
}

function main() {
  console.log('Starting weathermap testing data exporter');
  const exporter = createExporter();
  const port = Number(process.env.EXPORTER_PORT || 8080);
  const fixedNow = process.env.EXPORTER_NOW;
  const startMs = fixedNow ? Number(fixedNow) : null;
  const clock = (step) => (startMs === null ? Date.now() : startMs + step * updateDelay);

  if (startMs !== null && process.env.EXPORTER_STEPS !== undefined) {
    const steps = Number(process.env.EXPORTER_STEPS);
    for (let i = 0; i <= steps; i++) {
      exporter.tick(i, clock(i));
    }
  } else {
    let i = 0;
    const loop = () => {
      exporter.tick(i, clock(i));
      i++;
      setTimeout(loop, updateDelay);
    };
    loop();
  }

  const server = createServer(exporter);
  server.listen(port, () => console.log(`Starting exporter: http://:${port}/metrics`));
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (require.main === module) {
  main();
}

module.exports = { createExporter, createServer, negotiateContentType, wantsGzip };
