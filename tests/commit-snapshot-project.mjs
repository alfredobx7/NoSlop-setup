import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProject } from './temporary-project.mjs';

const HOOK = fileURLToPath(
  new URL('../skills/noslop-setup/templates/shared/checks/hooks/git-hook.mjs', import.meta.url),
);
const INSTALLED = fileURLToPath(new URL('../node_modules', import.meta.url));

export const CLEAN = 'export const value = 1;\n';
export const DEBUGGER = 'export function value() {\n  debugger;\n}\n';
export const SECRET = 'export const value = "STAGED_TEST_MARKER";\n';
export const BANNED_CALL = 'export const value = banned();\n';
export const GITLEAKS_RULES = '[[rules]]\nid="staged-marker"\ndescription="test marker"\nregex="STAGED_TEST_MARKER"\n';
export const BANNED_RULE =
  'id: no-banned-call\nlanguage: javascript\nseverity: error\nmessage: banned\nrule:\n  pattern: banned()\n';

const DEBUGGER_ALLOWED = { linter: { rules: { suspicious: { noDebugger: 'off' } } } };
export const LOOSE_BIOME = JSON.stringify(DEBUGGER_ALLOWED);
export const NESTED_BIOME = JSON.stringify({ root: false, extends: '//' });
export const LOOSE_NESTED_BIOME = JSON.stringify({ root: false, extends: '//', ...DEBUGGER_ALLOWED });

export const settings = (changes = {}) =>
  JSON.stringify({
    hooks: ['check-commit'],
    tools: ['biome', 'ast-grep', 'gitleaks'],
    base: 'main',
    tests: { all: 'node --test', file: ['node', '--test'] },
    ...changes,
  });

const RULES = {
  '.gitignore': 'node_modules\n',
  'package.json': '{}',
  'checks/settings.json': settings(),
  'checks/rules/no-banned-call.yml': BANNED_RULE,
  'sgconfig.yml': 'ruleDirs:\n  - checks/rules\n',
  'gitleaks.toml': GITLEAKS_RULES,
  'biome.json': '{}',
};

export function linkFolder(target, path) {
  mkdirSync(join(path, '..'), { recursive: true });
  symlinkSync(target, path, 'junction');
}

export function installPackages(folder) {
  for (const scope of ['@biomejs', '@ast-grep']) {
    linkFolder(join(INSTALLED, scope), join(folder, 'node_modules', scope));
  }
}

function installHooks(folder) {
  const quoted = (path) => `"${path.replaceAll('\\', '/')}"`;
  for (const name of ['pre-commit', 'pre-merge-commit']) {
    const path = join(folder, '.git', 'hooks', name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, `#!/bin/sh\nexec ${quoted(process.execPath)} ${quoted(HOOK)} ${name} "$@"\n`);
    chmodSync(path, 0o755);
  }
}

export function snapshotProject(t, { files = {}, without = [], hasStart = true } = {}) {
  const all = Object.entries({ ...RULES, 'src/value.js': CLEAN, ...files });
  const project = createProject(t, Object.fromEntries(all.filter(([file]) => !without.includes(file))));
  installPackages(project.folder);
  if (hasStart) {
    project.commit('Start');
    project.git('switch', '--quiet', '-c', 'topic');
  }
  installHooks(project.folder);
  const head = () => project.tryGit(['rev-parse', '--quiet', '--verify', 'HEAD']).output;
  const stage = (file, text) => {
    project.write(file, text);
    project.git('add', '--force', '--', file);
  };
  const attempt = (args = ['commit', '--quiet', '-m', 'Change']) => {
    const before = head();
    const result = project.tryGit(args);
    return { ...result, isCommitted: head() !== before };
  };
  const hook = (variables = {}) => project.runCheck('hooks/git-hook.mjs', variables, 'pre-commit');
  const exists = (file) => existsSync(join(project.folder, file));
  const state = () => ({
    status: project.git('status', '--porcelain', '--untracked-files=all', '--ignored=matching', '--', '.', ':!.checks'),
    index: project.git('ls-files', '--stage'),
    changes: project.git('diff'),
  });
  return { ...project, stage, attempt, hook, exists, state };
}

export function assertStopped(result, found) {
  assert.equal(result.status, 1, result.output);
  assert.equal(result.isCommitted ?? false, false, result.output);
  assert.match(result.output, found);
}

export function assertCommitted(result) {
  assert.equal(result.status, 0, result.output);
  assert.equal(result.isCommitted, true, result.output);
}

export const ONLY_POSIX = process.platform === 'win32' && 'the stand-in for gitleaks is a shell script';

export function duringSecretSearch(t, project, command) {
  const real = execFileSync('sh', ['-c', 'command -v gitleaks'], { encoding: 'utf8' }).trim();
  const folder = mkdtempSync(join(tmpdir(), 'noslop-during-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(
    join(folder, 'gitleaks'),
    `#!/bin/sh\n(cd '${project.folder}' && ${command}) >&2\nexec '${real}' "$@"\n`,
  );
  chmodSync(join(folder, 'gitleaks'), 0o755);
  return { PATH: `${folder}${delimiter}${process.env.PATH}` };
}
