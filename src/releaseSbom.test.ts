// Release policy is checked without credentials or a tag: manual previews must
// never reach signing, and generated SBOMs must come from the locked packages.
import fs from 'fs';
import path from 'path';
import { parse } from 'yaml';

type Step = {
  id?: string;
  name?: string;
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  run?: string;
  if?: string;
  'continue-on-error'?: boolean;
};
const workflow = parse(fs.readFileSync(path.join(__dirname, '..', '.github/workflows/release.yml'), 'utf8')) as {
  on: Record<string, unknown>;
  permissions: Record<string, string>;
  jobs: Record<string, { if?: string; permissions?: Record<string, string>; steps: Step[] }>;
};
const release = workflow.jobs.release;

const sbomStep = (steps: Step[]) => steps.find((step) => step.uses?.startsWith('anchore/sbom-action@'));

test('release generates a CycloneDX SBOM from the lockfile with a SHA-pinned action', () => {
  const step = sbomStep(release.steps);
  expect(step).toBeDefined();
  expect(step?.uses).toMatch(/^anchore\/sbom-action@[0-9a-f]{40}$/);
  expect(step?.with).toMatchObject({
    file: './package-lock.json',
    format: 'cyclonedx-json',
    'upload-release-assets': false,
  });
  expect(step?.with?.['output-file']).toBeTruthy();
});

test('SBOM attachment targets the existing tag release after the signed build', () => {
  const generate = sbomStep(release.steps);
  const attach = release.steps.find((step) => step.run?.includes('gh release upload "$TAG" "$SBOM"'));
  expect(attach).toBeDefined();
  expect(attach?.env?.SBOM).toBe(generate?.with?.['output-file']);
  expect(attach?.env?.TAG).toBe('${{ github.ref_name }}');
  const build = release.steps.findIndex((step) => step.id === 'build');
  expect(build).toBeGreaterThan(-1);
  expect(release.steps.indexOf(generate!)).toBeGreaterThan(build);
  expect(release.steps.indexOf(attach!)).toBeGreaterThan(release.steps.indexOf(generate!));
});

test('a failed SBOM cannot cut the release short', () => {
  // The SBOM is optional. Every step that makes the draft usable (signature
  // check, SHA-256, CHANGELOG notes) runs before it, and the SBOM steps can't
  // fail the job, so a flaky Syft download leaves a complete draft.
  const generate = sbomStep(release.steps)!;
  const attach = release.steps.find((step) => step.run?.includes('gh release upload "$TAG" "$SBOM"'))!;
  const essential = release.steps.filter((step) => step !== generate && step !== attach);
  const lastEssential = Math.max(...essential.map((step) => release.steps.indexOf(step)));
  expect(release.steps.indexOf(generate)).toBeGreaterThan(lastEssential);
  expect(generate['continue-on-error']).toBe(true);
  expect(attach['continue-on-error']).toBe(true);
  expect(attach.if).toBe(`steps.${generate.id}.outcome == 'success'`);
});

test('manual SBOM previews cannot sign or publish a release', () => {
  expect(workflow.on).toHaveProperty('workflow_dispatch');
  expect(release.if).toBe("github.event_name == 'push' && startsWith(github.ref, 'refs/tags/')");
  const preview = workflow.jobs['sbom-preview'];
  expect(preview?.if).toBe("github.event_name == 'workflow_dispatch'");
  expect(preview?.permissions ?? workflow.permissions).toEqual({ contents: 'read' });
  const step = sbomStep(preview?.steps ?? []);
  expect(step?.uses).toBe(sbomStep(release.steps)?.uses);
  expect(step?.with).toMatchObject({
    file: './package-lock.json',
    format: 'cyclonedx-json',
    'upload-release-assets': false,
  });
  expect(
    (preview?.steps ?? []).some((step) => step.uses?.includes('build-plugin') || step.run?.includes('gh release'))
  ).toBe(false);
});
