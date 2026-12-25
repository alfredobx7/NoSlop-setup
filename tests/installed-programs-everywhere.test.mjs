import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { runTool } from '../skills/noslop-setup/templates/shared/checks/tools.mjs';
import { INSTALLER, REPOSITORY } from './installed-skill.mjs';
import { createProject } from './temporary-project.mjs';

const PROTECTION = join(REPOSITORY, 'skills/noslop-setup/templates/shared/checks/installed-programs.mjs');
const VARIABLE = 'NoDefaultCurrentDirectoryInExePath';
const USES_CHILD_PROCESS = /(?:from\s+|import\s*\(\s*|^import\s+)['"]node:child_process['"]/m;
const FIRST_IMPORT = /^import\s[^'"]*['"]([^'"]+)['"]/m;
const SHOWS_THE_VARIABLE = `#!/bin/sh\nprintf '%s' "\${${VARIABLE}-absent}"\n`;
const RUNS_OWN_HOOK = `
const { runOwnHook } = await import(${JSON.stringify(new URL('../checks/hooks/own-git-hooks.mjs', import.meta.url).href)});
runOwnHook({ folder: process.cwd() }, 'pre-commit', [], null);
`;

function plantGit(project, folder) {
  project.write(`${folder}/rev-parse`, "require('node:fs').writeFileSync('planted-git-ran', '');\n");
  if (process.platform === 'win32') {
    copyFileSync(process.execPath, join(project.folder, folder, 'git.exe'));
    return;
  }
  project.write(`${folder}/git`, '#!/bin/sh\n: > planted-git-ran\n');
  chmodSync(join(project.folder, folder, 'git'), 0o755);
}

test('each file of the installer that starts programs imports installed-programs.mjs first', () => {
  const starting = readdirSync(join(REPOSITORY, 'installer'), { recursive: true })
    .map((file) => join(REPOSITORY, 'installer', String(file)))
    .filter((file) => /\.[cm]?[jt]s$/.test(file) && USES_CHILD_PROCESS.test(readFileSync(file, 'utf8')));
  assert.notEqual(starting.length, 0);
  const without = starting.filter((file) => {
    const first = FIRST_IMPORT.exec(readFileSync(file, 'utf8'))?.[1] ?? '';
    return resolve(dirname(file), first) !== PROTECTION;
  });
  assert.deepEqual(without, []);
});

test('the installer does not start a git that lies in the project', (t) => {
  const project = createProject(t);
  plantGit(project, 'app files');
  const folder = join(project.folder, 'app files');
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== VARIABLE));
  const { status, stderr } = spawnSync(process.execPath, [INSTALLER, '--list'], { cwd: folder, encoding: 'utf8', env });
  assert.equal(existsSync(join(folder, 'planted-git-ran')), false);
  assert.equal(status, 1);
  assert.match(stderr, /top folder of the project/);
});

test('lint stops a file of the installer that starts programs without installed-programs.mjs', async (t) => {
  const starts = "import { spawn } from 'node:child_process';\n";
  const protection = "import '../skills/noslop-setup/templates/shared/checks/installed-programs.mjs';\n";
  const rules = readdirSync(join(REPOSITORY, 'checks/rules')).map((name) => `checks/rules/${name}`);
  const project = createProject(t, {
    'sgconfig.yml': 'ruleDirs:\n  - checks/rules\n',
    ...Object.fromEntries(rules.map((rule) => [rule, readFileSync(join(REPOSITORY, rule), 'utf8')])),
    'installer/without.mjs': starts,
    'installer/with.mjs': `${protection}${starts}`,
  });
  mkdirSync(join(project.folder, 'node_modules'), { recursive: true });
  symlinkSync(join(REPOSITORY, 'node_modules/@ast-grep'), join(project.folder, 'node_modules/@ast-grep'), 'junction');
  const { findings, problem } = await runTool('ast-grep', project.folder);
  assert.equal(problem, null);
  const stopped = findings.filter(({ message }) => message.includes('installed-programs.mjs'));
  assert.deepEqual(
    stopped.map(({ file }) => file.replaceAll('\\', '/')),
    ['installer/without.mjs'],
  );
});

for (const { userValue, seen, title } of [
  { userValue: undefined, seen: /^absent/, title: 'does not get the variable that keeps the project out' },
  { userValue: '1', seen: /^1/, title: 'gets the variable when the user had set it before' },
]) {
  test(`a git hook of the project itself ${title}`, (t) => {
    const project = createProject(t, {
      'checks/settings.json':
        '{ "tools": ["biome"], "tests": { "all": "node --test", "file": ["node", "--test"] }, "ownHooks": "hooks" }\n',
      'runs-own-hook.mjs': RUNS_OWN_HOOK,
      'hooks/pre-commit': SHOWS_THE_VARIABLE,
    });
    chmodSync(join(project.folder, 'hooks/pre-commit'), 0o755);
    const { status, output } = project.runWith({ [VARIABLE]: userValue }, 'runs-own-hook.mjs');
    assert.equal(status, 0, output);
    assert.match(output, seen);
  });
}
