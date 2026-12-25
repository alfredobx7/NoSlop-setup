import assert from 'node:assert/strict';
import { chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { runOwnCheck } from '../skills/noslop-setup/templates/shared/checks/own-checks.mjs';
import { createProject } from './temporary-project.mjs';

const needsShell = { skip: process.platform === 'win32' ? 'The stand-in for the program is a shell script' : false };
const FAKE = `#!/bin/sh
case "$1" in
  info) echo linux ;;
  run) printf '%s\\n' "$@" >> "$0.log"; echo ready; cat > /dev/null ;;
  exec) if [ "$2" = --interactive ]; then cat > /dev/null; fi ;;
esac
`;

test('a container of the checks is labelled with the main folder, also from a worktree', needsShell, async (t) => {
  const project = createProject(t, { 'one.txt': 'one' });
  const tools = createProject(t, { program: FAKE });
  const program = join(tools.folder, 'program');
  chmodSync(program, 0o755);
  project.git('init', '--quiet');
  project.commit('start');
  const worktree = join(tools.folder, 'worktree');
  project.git('worktree', 'add', '--quiet', '-b', 'side', worktree);
  const settings = { sandbox: { program, image: 'node:22-slim' }, mostSeconds: 60, alsoCopy: [] };
  const repository = new Repository(worktree);
  await runOwnCheck({ repository, settings, folder: worktree }, { name: 'Own', command: 'true' });
  const labels = readFileSync(`${program}.log`, 'utf8').split('\n');
  assert.ok(labels.includes(`--label=noslop-project=${new Repository(project.folder).folder}`), labels.join(' '));
});
