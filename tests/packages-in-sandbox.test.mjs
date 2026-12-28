import assert from 'node:assert/strict';
import test from 'node:test';
import { sandboxSettings } from '../skills/noslop-setup/scripts/sandbox-choice.mjs';
import { createProject } from './temporary-project.mjs';

const PACKAGES = '{ "private": true }\n';
const PNPM = 'pnpm install --frozen-lockfile';
const CASES = [
  { name: 'only package.json, as in a new project', files: { 'package.json': PACKAGES }, install: PNPM },
  { name: 'the lock file of npm', files: { 'package.json': PACKAGES, 'package-lock.json': '{}' }, install: 'npm ci' },
  { name: 'the lock file of Yarn', files: { 'package.json': PACKAGES, 'yarn.lock': '' }, install: /^yarn install/ },
  { name: 'the lock file of Bun', files: { 'package.json': PACKAGES, 'bun.lock': '' }, install: undefined },
  { name: 'no packages at all', files: { 'index.html': '' }, install: undefined },
];

for (const { name, files, install } of CASES) {
  test(`the sandbox installs the packages that the project gets: ${name}`, (t) => {
    const chosen = sandboxSettings(createProject(t, files).folder, 'docker').install;
    if (install instanceof RegExp) {
      assert.match(chosen, install);
    } else {
      assert.equal(chosen, install);
    }
  });
}
