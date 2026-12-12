#!/usr/bin/env node
/* eslint-disable no-console */
// Browser measurements of the weathermap panel on large maps (#561), for
// website/docs/performance.md. Drives a production build in a real Grafana
// with Playwright's Chromium and reads Chrome's own metrics over CDP
// (Performance.getMetrics: main-thread task time, JS heap, DOM nodes).
//
//   node scripts/perf/measure.js setup                # TestData source + the perf dashboards
//   node scripts/perf/measure.js load wm-perf-500     # first render, heap, DOM
//   node scripts/perf/measure.js refresh wm-perf-500  # 5 s refresh: CPU, longest task per refresh
//   node scripts/perf/measure.js hover wm-perf-500    # tooltip latency on enter and on move
//   node scripts/perf/measure.js drag wm-perf-500     # edit mode: frames per second while dragging a node
//   node scripts/perf/measure.js idle wm-perf-500-anim
//   node scripts/perf/measure.js scrub wm-perf-500-30d
//   node scripts/perf/measure.js soak <minutes> <uid>[@<refresh>],...   # heap, DOM and CPU every minute
//
// GRAFANA_URL (default http://localhost:3000) picks the Grafana; it must have
// the plugin's production build and anonymous Admin access, as the testing/
// stack has. Each result is one JSON line on stdout. Numbers depend on the
// machine: compare runs on the same one.

const { chromium } = require('@playwright/test');
const { largeMapDashboard } = require('./large-map');

const BASE = process.env.GRAFANA_URL || 'http://localhost:3000';
const VIEWPORT = { width: 1600, height: 1000 };

// The dashboards `setup` writes: uid -> generator options.
const DASHBOARDS = {
  'wm-perf-100': { nodes: 100, links: 200 },
  'wm-perf-500': { nodes: 500, links: 1000 },
  'wm-perf-1000': { nodes: 1000, links: 2000 },
  'wm-perf-1000-wide': { nodes: 1000, links: 2000, wide: true },
  'wm-perf-500-anim': { nodes: 500, links: 1000, animation: true },
  'wm-perf-500-zones': { nodes: 500, links: 1000, zones: true },
  'wm-perf-500-30d': { nodes: 500, links: 1000, timeline: true, range: '30d', maxDataPoints: 1000 },
  'wm-perf-1000-30d': { nodes: 1000, links: 2000, timeline: true, range: '30d', maxDataPoints: 1000 },
};

const out = (o) => console.log(JSON.stringify(o));
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};
const p95 = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)] : NaN;
};

async function setup() {
  const post = async (path, body) => {
    const res = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (![200, 409].includes(res.status)) {
      throw new Error(`${path}: ${res.status} ${await res.text()}`);
    }
  };
  await post('/api/datasources', {
    name: 'WM Perf TestData',
    type: 'grafana-testdata-datasource',
    uid: 'wm-perf-testdata',
    access: 'proxy',
  });
  for (const [uid, opts] of Object.entries(DASHBOARDS)) {
    await post('/api/dashboards/db', { dashboard: largeMapDashboard({ ...opts, uid }), overwrite: true });
    out({ setup: uid });
  }
}

// Every page records its long tasks (main-thread tasks over 50 ms).
const INIT = () => {
  window.__longTasks = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      window.__longTasks.push({ start: e.startTime, duration: e.duration });
    }
  }).observe({ type: 'longtask', buffered: true });
};

async function open(uid, query = '') {
  const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] });
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();
  await page.addInitScript(INIT);
  // Background images of the demo dashboards come from the demo exporter;
  // a measurement must not depend on (or load) another stack's.
  await page.route(/:8080\//, (r) => r.abort());
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const metrics = async () => {
    const { metrics: m } = await cdp.send('Performance.getMetrics');
    return Object.fromEntries(m.map((x) => [x.name, x.value]));
  };
  const heapAfterGc = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return (await metrics()).JSHeapUsedSize;
  };
  const expected = DASHBOARDS[uid]?.links;
  const t0 = Date.now();
  await page.goto(`${BASE}/d/${uid}?orgId=1&kiosk${query}`, { waitUntil: 'domcontentloaded' });
  // Drawn: every link, and value labels that hold numbers (the query is in).
  await page.waitForFunction(
    (n) => {
      const links = document.querySelectorAll('[data-testid="link"]').length;
      const label = document.querySelector('[data-testid="link-value-label"]');
      return (n ? links >= n : links > 0) && !!label && /\d/.test(label.textContent || '');
    },
    expected,
    { timeout: 180_000, polling: 100 }
  );
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const firstRenderMs = Date.now() - t0;
  return { browser, context, page, cdp, metrics, heapAfterGc, firstRenderMs };
}

const longTasks = (page) => page.evaluate(() => window.__longTasks.splice(0));
const settle = (page, ms) => page.waitForTimeout(ms);

async function load(uid) {
  const s = await open(uid);
  const tasks = await longTasks(s.page);
  await settle(s.page, 2000);
  const m = await s.metrics();
  out({
    scenario: 'load',
    uid,
    firstRenderMs: s.firstRenderMs,
    longestTaskMs: round(Math.max(0, ...tasks.map((t) => t.duration))),
    longTaskTotalMs: round(tasks.reduce((a, t) => a + t.duration, 0)),
    heapMB: round((await s.heapAfterGc()) / 2 ** 20),
    domNodes: m.Nodes,
  });
  await s.browser.close();
}

// A window of `seconds` on an open page: main-thread busy share and frames.
async function window_(s, seconds) {
  const before = await s.metrics();
  await longTasks(s.page);
  const frames = s.page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        let n = 0;
        const end = performance.now() + ms;
        const tick = (t) => (t >= end ? resolve(n) : (n++, requestAnimationFrame(tick)));
        requestAnimationFrame(tick);
      }),
    seconds * 1000
  );
  await settle(s.page, seconds * 1000);
  const fps = (await frames) / seconds;
  const after = await s.metrics();
  return {
    cpuPct: round((100 * (after.TaskDuration - before.TaskDuration)) / seconds),
    scriptPct: round((100 * (after.ScriptDuration - before.ScriptDuration)) / seconds),
    fps: round(fps),
    tasks: await longTasks(s.page),
    after,
  };
}

async function refresh(uid, interval = '5s', seconds = 40) {
  const s = await open(uid, `&refresh=${interval}`);
  await settle(s.page, 6000);
  const w = await window_(s, seconds);
  const durations = w.tasks.map((t) => t.duration);
  out({
    scenario: 'refresh',
    uid,
    interval,
    seconds,
    cpuPct: w.cpuPct,
    scriptPct: w.scriptPct,
    longTasks: durations.length,
    longestTaskMs: round(Math.max(0, ...durations)),
    medianLongTaskMs: round(median(durations)),
    heapMB: round((await s.heapAfterGc()) / 2 ** 20),
    domNodes: w.after.Nodes,
  });
  await s.browser.close();
}

async function idle(uid, seconds = 20) {
  const s = await open(uid);
  await settle(s.page, 4000);
  const w = await window_(s, seconds);
  out({
    scenario: 'idle',
    uid,
    seconds,
    cpuPct: w.cpuPct,
    scriptPct: w.scriptPct,
    fps: w.fps,
    longTasks: w.tasks.length,
    heapMB: round((await s.heapAfterGc()) / 2 ** 20),
  });
  await s.browser.close();
}

// Points along evenly spread links, about 40% of the way from A: clear of
// the value labels (27.5% from each end) and the arrow junction (50%).
async function linkPoints(page, count) {
  return page.evaluate((n) => {
    const links = Array.from(document.querySelectorAll('[data-testid="link"]'));
    const picks = [];
    for (let i = 0; i < n; i++) {
      const g = links[Math.floor(((i + 0.5) * links.length) / n)];
      // The A half: from the A node to the arrow junction.
      const path = g.querySelector('polyline, path');
      const len = path.getTotalLength();
      const p = path.getPointAtLength(len * 0.8);
      const ctm = path.getScreenCTM();
      picks.push({ x: p.x * ctm.a + p.y * ctm.c + ctm.e, y: p.x * ctm.b + p.y * ctm.d + ctm.f });
    }
    return picks;
  }, count);
}

// From a mouse move to the first frame after the tooltip changed: the
// panel's render plus a paint, as the viewer sees it.
const STAMP = () => {
  window.addEventListener('mousemove', () => (window.__moveAt = performance.now()), { capture: true });
};
const untilTooltip = (page, changedFrom) =>
  page.evaluate(
    (prev) =>
      new Promise((resolve) => {
        const start = performance.now();
        const check = (t) => {
          const tip = document.querySelector('[data-testid="weathermap-link-tooltip"]');
          const now = tip && getComputedStyle(tip).visibility !== 'hidden' ? `${tip.style.left},${tip.style.top}` : '';
          if (now && now !== prev) {
            resolve({ ms: t - window.__moveAt, key: now });
          } else if (t - start > 5000) {
            resolve({ ms: NaN, key: now });
          } else {
            requestAnimationFrame(check);
          }
        };
        requestAnimationFrame(check);
      }),
    changedFrom
  );

async function hover(uid, count = 12) {
  const s = await open(uid);
  await s.page.evaluate(STAMP);
  await settle(s.page, 2000);
  const points = await linkPoints(s.page, count);
  const enter = [];
  const move = [];
  for (const p of points) {
    await s.page.mouse.move(5, 5);
    await settle(s.page, 300);
    await s.page.mouse.move(p.x, p.y);
    const first = await untilTooltip(s.page, '');
    enter.push(first.ms);
    await s.page.mouse.move(p.x + 2, p.y);
    const second = await untilTooltip(s.page, first.key);
    move.push(second.ms);
  }
  out({
    scenario: 'hover',
    uid,
    hovers: count,
    enterMedianMs: round(median(enter)),
    enterP95Ms: round(p95(enter)),
    moveMedianMs: round(median(move)),
    moveP95Ms: round(p95(move)),
  });
  await s.browser.close();
}

async function drag(uid, moves = 60) {
  const s = await open(uid, '&editPanel=1');
  await settle(s.page, 3000);
  const label = s.page.getByText(DASHBOARDS[uid] ? 'R0012' : 'CORE-A', { exact: true }).first();
  const box = await label.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await s.page.mouse.move(x, y);
  await s.page.mouse.down();
  const before = await s.metrics();
  const t0 = Date.now();
  const perMove = [];
  for (let i = 1; i <= moves; i++) {
    const t = Date.now();
    await s.page.mouse.move(x + i * 2, y + (i % 2));
    await s.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
    perMove.push(Date.now() - t);
  }
  const seconds = (Date.now() - t0) / 1000;
  const after = await s.metrics();
  await s.page.mouse.up();
  out({
    scenario: 'drag',
    uid,
    moves,
    fps: round(moves / seconds),
    medianMoveMs: median(perMove),
    p95MoveMs: p95(perMove),
    cpuPct: round((100 * (after.TaskDuration - before.TaskDuration)) / seconds),
  });
  await s.browser.close();
}

// Timeline scrubbing: arrow keys on the slider handle, each step until the
// first value label shows a different number.
async function scrub(uid, steps = 20) {
  const s = await open(uid);
  await settle(s.page, 2000);
  const handle = s.page.locator('[data-testid="weathermap-timeline"] [role="slider"]');
  await handle.focus();
  const perStep = [];
  for (let i = 0; i < steps; i++) {
    const before = await s.page.locator('[data-testid="link-value-label"]').first().textContent();
    const t = Date.now();
    await handle.press(i === 0 ? 'Home' : 'ArrowRight');
    await s.page
      .waitForFunction((b) => document.querySelector('[data-testid="link-value-label"]')?.textContent !== b, before, {
        timeout: 10_000,
        polling: 'raf',
      })
      .catch(() => undefined);
    perStep.push(Date.now() - t);
  }
  out({
    scenario: 'scrub',
    uid,
    steps,
    medianStepMs: median(perStep),
    p95StepMs: p95(perStep),
    heapMB: round((await s.heapAfterGc()) / 2 ** 20),
  });
  await s.browser.close();
}

// One page per dashboard, kiosk, each refreshing at its own interval
// (`uid@5s`; 1s when not given); every minute, for each page: JS heap after
// a GC, DOM nodes, event listeners, and the share of the minute the main
// thread was busy.
async function soak(minutes, specs) {
  const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] });
  const pages = [];
  for (const spec of specs) {
    const [uid, interval = '1s'] = spec.split('@');
    const context = await browser.newContext({ viewport: VIEWPORT });
    const page = await context.newPage();
    await page.route(/:8080\//, (r) => r.abort());
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    await page.goto(`${BASE}/d/${uid}?orgId=1&kiosk&refresh=${interval}`, { waitUntil: 'domcontentloaded' });
    pages.push({ uid: spec, page, cdp, last: null });
  }
  await new Promise((r) => setTimeout(r, 30_000));
  const start = Date.now();
  for (let minute = 0; minute <= minutes; minute++) {
    for (const p of pages) {
      await p.cdp.send('HeapProfiler.collectGarbage');
      const { metrics: m } = await p.cdp.send('Performance.getMetrics');
      const v = Object.fromEntries(m.map((x) => [x.name, x.value]));
      const cpuPct = p.last
        ? round((100 * (v.TaskDuration - p.last.TaskDuration)) / (v.Timestamp - p.last.Timestamp || 1))
        : null;
      p.last = v;
      out({
        scenario: 'soak',
        uid: p.uid,
        minute,
        heapMB: round(v.JSHeapUsedSize / 2 ** 20, 2),
        domNodes: v.Nodes,
        listeners: v.JSEventListeners,
        documents: v.Documents,
        cpuPct,
      });
    }
    const next = start + (minute + 1) * 60_000;
    await new Promise((r) => setTimeout(r, Math.max(0, next - Date.now())));
  }
  await browser.close();
}

const [cmd, ...args] = process.argv.slice(2);
const run = {
  setup,
  load: () => load(args[0]),
  refresh: () => refresh(args[0], args[1], Number(args[2] ?? 40)),
  idle: () => idle(args[0]),
  hover: () => hover(args[0]),
  drag: () => drag(args[0]),
  scrub: () => scrub(args[0]),
  soak: () => soak(Number(args[0]), args[1].split(',')),
}[cmd];
if (!run) {
  console.error(
    'usage: measure.js setup | load|refresh|idle|hover|drag|scrub <uid> | soak <minutes> <uid[@refresh],...>'
  );
  process.exit(2);
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
