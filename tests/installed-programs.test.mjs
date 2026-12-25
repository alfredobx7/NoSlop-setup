import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runTool } from '../skills/noslop-setup/templates/shared/checks/tools.mjs';
import { createProject } from './temporary-project.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHECKS = new URL('../skills/noslop-setup/templates/shared/checks/', import.meta.url);
const INSTALLED_PROGRAMS = fileURLToPath(new URL('installed-programs.mjs', CHECKS));
const VARIABLE = 'NoDefaultCurrentDirectoryInExePath';
const USES_CHILD_PROCESS = /(?:from\s+|import\s*\(\s*|^import\s+)['"]node:child_process['"]/m;
const FIRST_IMPORT = /^import\s[^'"]*['"]([^'"]+)['"]/m;
const importOf = (name) => `await import(${JSON.stringify(new URL(name, CHECKS).href)})`;

const STARTS_GIT = `
const { run } = ${importOf('process.mjs')};
const { Repository } = ${importOf('git.mjs')};
const started = await run('git', ['--version'], { folder: process.cwd() });
const asked = new Repository(process.cwd()).git('--version');
process.stdout.write(JSON.stringify([started.stdout.trim(), asked]) + '\\n');
`;

const STARTS_A_SHELL = `
const { run } = ${importOf('process.mjs')};
const command = '"' + process.execPath + '" show.mjs';
const shown = await run(command, [], { folder: process.cwd(), shell: true });
process.stdout.write(JSON.stringify({ own: process.env.${VARIABLE} ?? null, shell: shown.stdout }) + '\\n');
`;

function plantGit(project) {
  if (process.platform === 'win32') {
    copyFileSync(process.execPath, join(project.folder, 'git.exe'));
    return;
  }
  project.write('git', '#!/bin/sh\necho planted\n');
  chmodSync(join(project.folder, 'git'), 0o755);
}

function answerOf(project, script, userValue) {
  const { status, output } = project.runWith({ [VARIABLE]: userValue }, script);
  assert.equal(status, 0, output);
  return JSON.parse(output.split('\n')[0]);
}

test('each file of the skills that starts programs imports installed-programs.mjs first', () => {
  const skills = join(ROOT, 'skills');
  const starting = readdirSync(skills, { recursive: true })
    .map(String)
    .filter((file) => /\.[cm]?[jt]s$/.test(file) && !file.includes('node_modules'))
    .map((file) => join(skills, file))
    .filter((file) => USES_CHILD_PROCESS.test(readFileSync(file, 'utf8')));
  assert.notEqual(starting.length, 0);
  const without = starting.filter((file) => {
    const first = FIRST_IMPORT.exec(readFileSync(file, 'utf8'))?.[1] ?? '';
    return resolve(dirname(file), first) !== INSTALLED_PROGRAMS;
  });
  assert.deepEqual(without, []);
});

test('a program in the project with the name of an installed one is not started', (t) => {
  const project = createProject(t, { 'starts-git.mjs': STARTS_GIT });
  plantGit(project);
  for (const answer of answerOf(project, 'starts-git.mjs')) {
    assert.match(answer, /^git version /);
  }
});

test('a command in a shell does not get the variable that keeps the project out', (t) => {
  const project = createProject(t, {
    'starts-a-shell.mjs': STARTS_A_SHELL,
    'show.mjs': `process.stdout.write(process.env.${VARIABLE} ?? 'absent');`,
  });
  assert.deepEqual(answerOf(project, 'starts-a-shell.mjs'), { own: '1', shell: 'absent' });
});

test('a command in a shell gets the variable when the user had set it before', (t) => {
  const project = createProject(t, {
    'starts-a-shell.mjs': STARTS_A_SHELL,
    'show.mjs': `process.stdout.write(process.env.${VARIABLE} ?? 'absent');`,
  });
  assert.notEqual(answerOf(project, 'starts-a-shell.mjs', '1').shell, 'absent');
});

test('lint stops a file that starts programs without installed-programs.mjs', async (t) => {
  const starts = "import { spawn } from 'node:child_process';\n";
  const rules = readdirSync(join(ROOT, 'checks/rules')).map((name) => `checks/rules/${name}`);
  const project = createProject(t, {
    'sgconfig.yml': 'ruleDirs:\n  - checks/rules\n',
    ...Object.fromEntries(rules.map((rule) => [rule, readFileSync(join(ROOT, rule), 'utf8')])),
    'checks/without.mjs': starts,
    'skills/one/without.mjs': starts,
    'checks/with.mjs': `import './installed-programs.mjs';\n${starts}`,
    'skills/one/scripts/with.mjs': `import '../templates/shared/checks/installed-programs.mjs';\n${starts}`,
    'checks/starts-nothing.mjs': "import { join } from 'node:path';\n",
  });
  mkdirSync(join(project.folder, 'node_modules'), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules/@ast-grep'), join(project.folder, 'node_modules/@ast-grep'), 'junction');
  const { findings, problem } = await runTool('ast-grep', project.folder);
  assert.equal(problem, null);
  const stopped = findings.filter(({ message }) => message.includes('installed-programs.mjs'));
  assert.deepEqual(stopped.map(({ file }) => file.replaceAll('\\', '/')).sort(), [
    'checks/without.mjs',
    'skills/one/without.mjs',
  ]);
});
