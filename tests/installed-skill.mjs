import { existsSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProject } from './temporary-project.mjs';

export const REPOSITORY = fileURLToPath(new URL('..', import.meta.url));
export const INSTALLER = join(REPOSITORY, 'installer/install.mjs');
export const CLAUDE = '.claude/skills/noslop-setup';
export const CODEX = '.agents/skills/noslop-setup';
export const LIST = `${CLAUDE}/noslop-files.txt`;
export const GUIDE = `${CLAUDE}/SKILL.md`;
export const UPDATE = `${CLAUDE}/references/update.md`;

export const isThere = (project, file) => existsSync(join(project.folder, file));
export const install = (project, ...args) => project.runFile(INSTALLER, ...args);

export function createInstalled(t) {
  const project = createProject(t);
  const { status, output } = install(project, '--agents', 'claude');
  assert.equal(status, 0, output);
  return project;
}

export function pretendOlder(project, file) {
  const old = 'an older version\n';
  const list = project.read(LIST);
  project.write(file, old);
  const name = file.slice(CLAUDE.length + 1);
  project.write(
    LIST,
    list.replace(new RegExp(`^[0-9a-f]{64}  ${name}$`, 'm'), `${project.fingerprintOf(old)}  ${name}`),
  );
}

export const copies = (project) =>
  isThere(project, '.checks/updates')
    ? readdirSync(join(project.folder, '.checks/updates'), { recursive: true }).map((file) =>
        file.replaceAll('\\', '/'),
      )
    : [];
