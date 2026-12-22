// node --test (type stripping, Node >= 22.18). Excluded from the app's tsc program.
//
// The version the image is built as (docs/chino, settings 16.C8): the image
// workflow names it, the Dockerfile hands it to the build. The workflow's own
// step is run here, as a runner runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const workflow = read('.github/workflows/image.yml');

/** What the step "Tags" writes for a push of `ref`. */
function tagsStep(type: 'tag' | 'branch', name: string): Record<string, string> {
  const script = workflow
    .match(/- name: Tags\n[\s\S]*?\n {8}run: \|\n((?: {10}.*\n)+)/)![1]
    .replace(/^ {10}/gm, '');
  const dir = mkdtempSync(join(tmpdir(), 'tags-'));
  const output = join(dir, 'output');
  writeFileSync(output, '');
  execFileSync('bash', ['-e', '-c', script], {
    env: {
      PATH: process.env.PATH,
      IMAGE: 'registry.example/app',
      GITHUB_REF_TYPE: type,
      GITHUB_REF_NAME: name,
      GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567',
      GITHUB_OUTPUT: output,
    },
  });
  const lines = readFileSync(output, 'utf8').trim().split('\n');
  rmSync(dir, { recursive: true });
  return Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
}

test("a release's image is built as the release's number, any other as its commit", () => {
  assert.equal(tagsStep('tag', 'v1.2.3').version, '1.2.3');
  assert.equal(tagsStep('tag', 'v1.2.3-rc.1').version, '1.2.3-rc.1');
  assert.equal(tagsStep('branch', 'main').version, '0123456');
});

test('the version reaches the build', () => {
  assert.match(workflow, /build-args: VITE_APP_VERSION=\$\{\{ steps\.tags\.outputs\.version \}\}/);
  assert.match(read('Dockerfile'), /^ARG VITE_APP_VERSION\n(?:#.*\n)*RUN npm run build$/m);
});
