// The demo dashboards are generated, and testing/README.md lists the
// commands that regenerate them, in order (#630). Run each listed command as
// written, from the root of a copy of testing/: every one must succeed, and
// together they must rewrite every generated dashboard exactly as committed.
import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const repo = path.join(__dirname, '..');
const dashboards = path.join('testing', 'grafana', 'dashboards');

// Saved by hand, not generated: the legacy pre-v14 options fixture.
const HAND_MADE = ['all_dashboards.json'];

// The fenced block after "edit and re-run:", one command per line, each with
// a trailing comment.
const readme = fs.readFileSync(path.join(repo, 'testing', 'README.md'), 'utf8');
const commands = (/edit and re-run:\s*```bash\n([\s\S]*?)\n```/.exec(readme)?.[1] ?? '')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));

describe('the README regenerates every demo dashboard', () => {
  let root: string;
  const results: Array<[string, string | undefined]> = [];

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'wm-generators-'));
    fs.cpSync(path.join(repo, 'testing'), path.join(root, 'testing'), { recursive: true });
    // Older than any write, so every rewritten file shows.
    const old = new Date(0);
    for (const f of fs.readdirSync(path.join(root, dashboards))) {
      fs.utimesSync(path.join(root, dashboards, f), old, old);
    }
    const env = { ...process.env };
    // The committed dashboards use the default exporter URL.
    delete env.WM_EXPORTER_URL;
    for (const command of commands) {
      try {
        execSync(command, { cwd: root, env, shell: '/bin/bash', stdio: 'pipe' });
        results.push([command, undefined]);
      } catch (e: any) {
        results.push([
          command,
          String(e.stderr || e.message)
            .trim()
            .split('\n')
            .slice(-1)[0],
        ]);
      }
    }
  }, 120000);

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('the README lists the generators', () => {
    expect(commands.length).toBeGreaterThanOrEqual(15);
  });

  test('every command succeeds from the repo root', () => {
    expect(results.filter(([, error]) => error)).toEqual([]);
  });

  test('every dashboard is generated, and comes out as committed', () => {
    const files = fs.readdirSync(path.join(repo, dashboards)).filter((f) => f.endsWith('.json'));
    const problems = files.flatMap((f) => {
      const copy = path.join(root, dashboards, f);
      if (HAND_MADE.includes(f)) {
        return [];
      }
      if (fs.statSync(copy).mtimeMs === 0) {
        return [`${f}: no command in the README writes it`];
      }
      if (fs.readFileSync(copy, 'utf8') !== fs.readFileSync(path.join(repo, dashboards, f), 'utf8')) {
        return [`${f}: regenerated, it differs from the committed file`];
      }
      return [];
    });
    expect(problems).toEqual([]);
  });
});

// Without it the demos' labels are drawn at 4 to 6 px in a 900 px browser
// (#722).
test('every demo map has Minimum Label Size on, at the 9 px of a new map', () => {
  const sizes = fs
    .readdirSync(path.join(repo, dashboards))
    .filter((f) => f.endsWith('.json') && !HAND_MADE.includes(f))
    .flatMap((f) => {
      const { panels } = JSON.parse(fs.readFileSync(path.join(repo, dashboards, f), 'utf8'));
      return panels
        .filter((p: any) => p.type === 'tamirsuliman-weathermap-panel')
        .map((p: any) => [f, p.options.weathermap.settings.fontSizing.minOnScreen]);
    });
  expect(sizes.length).toBeGreaterThan(100);
  expect(sizes.filter(([, size]: any) => size !== 9)).toEqual([]);
});
