// Guards for plugin metadata that has broken real installs: files a bundle
// test never exercises, so they are checked as files.
import fs from 'fs';
import path from 'path';
import { parse } from 'yaml';
import pluginJson from './plugin.json';

const repoRoot = path.join(__dirname, '..');

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });

// #41: built-in node icons were loaded from public/plugins/knightss27-weathermap-panel/,
// the original plugin's id, so every built-in icon 404'd after the rename.
// Any asset path the code builds must use this plugin's id.
//
// Except where the old path is what the code looks for, never what it builds
// (#722): saved maps still hold the original plugin's icon paths, which
// legacyPluginPaths.ts points at this plugin, and the upgrade corpus checks it.
const RECOGNIZED = new Set([
  'src/legacyPluginPaths.ts: knightss27-weathermap-panel',
  'src/test/upgradeCorpusSuite.tsx: knightss27-weathermap-panel',
]);
test('asset paths use the plugin id from plugin.json (#41)', () => {
  const wrongIds: string[] = [];
  for (const file of sourceFiles(__dirname)) {
    for (const [, id] of fs.readFileSync(file, 'utf8').matchAll(/public\/plugins\/([\w-]+)\//g)) {
      if (id !== pluginJson.id && !RECOGNIZED.has(`${path.relative(repoRoot, file)}: ${id}`)) {
        wrongIds.push(`${path.relative(repoRoot, file)}: ${id}`);
      }
    }
  }
  expect(wrongIds).toEqual([]);
});

// grafanaDependency was once >=12.0.0 while the plugin supported 11, which
// hid it from every Grafana 11 install. The API compatibility workflow checks
// a list of Grafana versions; the oldest one checked must be exactly the
// minimum the plugin declares, so neither can drift without the other.
test('grafanaDependency matches the oldest Grafana version CI checks', () => {
  const declared = pluginJson.dependencies.grafanaDependency.match(/^>=(\d+\.\d+\.\d+)$/)?.[1];
  const workflow = fs.readFileSync(path.join(repoRoot, '.github/workflows/compatibility.yml'), 'utf8');
  const matrix = workflow.match(/grafana-version:\s*\[([^\]]+)\]/)?.[1];
  const checked = (matrix ?? '').split(',').map((v) => v.trim().replace(/['"]/g, ''));
  const byVersion = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

  expect(declared).toBeDefined();
  expect(checked.length).toBeGreaterThan(0);
  expect([...checked].sort(byVersion)[0]).toBe(declared);
});

// Grafana's plugin review (1.6.23) rejected a document-wide lookup: the SVG
// export called document.getElementById() to find the panel's map. A global
// query can match another panel's elements or Grafana's own, so plugin code
// reaches its elements through refs. Creating a detached element
// (document.createElement for text measuring) is not a query and is allowed.
test('plugin code does not query the global document', () => {
  const globalQuery =
    /\b(?:window\.)?document\s*\.\s*(?:getElementById|getElementsBy\w+|querySelector(?:All)?|body|head|documentElement|activeElement|forms|images|links)\b/;
  const offenders: string[] = [];
  const testHelpers = path.join(__dirname, 'test') + path.sep;
  for (const file of sourceFiles(__dirname)) {
    if (file.startsWith(testHelpers)) {
      continue;
    }
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        // Comments may mention the old pattern to explain why it is gone.
        const code = line.replace(/\/\/.*$/, '');
        if (!/^\s*\*/.test(code) && globalQuery.test(code)) {
          offenders.push(`${path.relative(repoRoot, file)}:${i + 1}: ${line.trim()}`);
        }
      });
  }
  expect(offenders).toEqual([]);
});

// Keep development tooling out of the declared runtime surface and production
// SBOM. The lockfile root must agree with the manifest used by npm ci.
test.each(['postcss', 'prettier'])('%s is development tooling only', (name) => {
  const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8'));
  for (const pkg of [manifest, lock.packages['']]) {
    expect(pkg.dependencies).not.toHaveProperty(name);
    expect(pkg.devDependencies[name]).toBe(manifest.devDependencies[name]);
    expect(pkg.devDependencies[name]).toBeDefined();
  }
});

test('only the docs deploy job can write Pages or request an identity token', () => {
  type Permissions = Record<string, string>;
  const workflow = parse(fs.readFileSync(path.join(repoRoot, '.github/workflows/docs.yml'), 'utf8')) as {
    permissions: Permissions;
    jobs: Record<string, { permissions?: Permissions }>;
  };
  expect(workflow.jobs.build).toBeDefined();
  for (const permission of ['pages', 'id-token']) {
    expect(workflow.permissions[permission]).not.toBe('write');
    for (const [name, job] of Object.entries(workflow.jobs)) {
      const effective = job.permissions ?? workflow.permissions;
      expect(effective[permission]).toBe(name === 'deploy' ? 'write' : undefined);
    }
  }
});
