import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { ask } from '../installer/ask.mjs';
import {
  CODEX,
  GUIDE,
  INSTALLER,
  LIST,
  REPOSITORY,
  UPDATE,
  copies,
  createInstalled,
  install,
  isThere,
  pretendOlder,
} from './installed-skill.mjs';
import { createProject } from './temporary-project.mjs';

test('downloads the skill for the agent that the user chose, and nothing else', (t) => {
  const project = createProject(t);
  const { status, output } = install(project, '--agents', 'codex');
  assert.equal(status, 0, output);
  assert.match(output, /\$noslop-setup/);
  assert.ok(isThere(project, `${CODEX}/SKILL.md`));
  assert.ok(isThere(project, `${CODEX}/noslop-files.txt`));
  assert.deepEqual(project.git('status', '--porcelain'), '?? .agents/');
});

test('changes nothing when nobody can answer and no agent is named', (t) => {
  const project = createProject(t);
  const { status, output } = install(project);
  assert.equal(status, 1);
  assert.match(output, /--agents/);
  assert.equal(project.git('status', '--porcelain'), '');
});

test('says that everything is up to date, and changes nothing', (t) => {
  const project = createInstalled(t);
  const { status, output } = install(project);
  assert.equal(status, 0);
  assert.match(output, /up to date/);
});

test('overwrites nothing without a yes, also when the user has changed nothing', (t) => {
  const project = createInstalled(t);
  pretendOlder(project, UPDATE);
  const { status, output } = install(project);
  assert.equal(status, 1);
  assert.match(output, /references\/update\.md/);
  assert.match(output, /--keep/);
  assert.equal(project.read(UPDATE), 'an older version\n');
});

test('keeps what the user changed and updates everything around it', (t) => {
  const project = createInstalled(t);
  pretendOlder(project, UPDATE);
  project.write(GUIDE, 'my own guide\n');
  const { status, output } = install(project, '--keep');
  assert.equal(status, 0, output);
  assert.equal(project.read(GUIDE), 'my own guide\n');
  assert.notEqual(project.read(UPDATE), 'an older version\n');
  const again = install(project, '--list').output;
  assert.match(again, /you changed[\s\S]*SKILL\.md/);
});

test('asks again about a file that the user keeps only when there is something new in it', (t) => {
  const project = createInstalled(t);
  project.write(GUIDE, 'my own guide\n');
  assert.equal(install(project).status, 1);
  install(project, '--keep');
  const { status, output } = install(project);
  assert.equal(status, 0);
  assert.match(output, /up to date.*1 file/);
  project.write(
    LIST,
    project.read(LIST).replace(/^[0-9a-f]{64} {2}SKILL\.md$/gm, `${project.fingerprintOf('older')}  SKILL.md`),
  );
  assert.equal(install(project).status, 1);
  assert.equal(install(project, '--replace').status, 0);
  assert.notEqual(project.read(GUIDE), 'my own guide\n');
});

test('saves our new version next to a file that the user keeps, when there is something new in it', (t) => {
  const project = createInstalled(t);
  pretendOlder(project, GUIDE);
  project.write(GUIDE, 'my own guide\n');
  install(project, '--keep');
  assert.ok(copies(project).some((file) => file.endsWith(`new/${GUIDE}`)));
  assert.equal(project.git('status', '--porcelain'), '?? .claude/');
});

test('replaces everything after a yes, and saves a copy of what the user changed', (t) => {
  const project = createInstalled(t);
  const ours = project.read(GUIDE);
  project.write(GUIDE, 'my own guide\n');
  const { output } = install(project, '--replace');
  assert.equal(project.read(GUIDE), ours);
  const copy = copies(project).find((file) => file.endsWith(`yours/${GUIDE}`));
  assert.equal(project.read(`.checks/updates/${copy}`), 'my own guide\n');
  assert.match(output, /\.checks\/updates/);
});

test('only shows the list with --list', (t) => {
  const project = createInstalled(t);
  rmSync(join(project.folder, LIST));
  assert.equal(install(project, '--list').status, 0);
  assert.equal(isThere(project, LIST), false);
  install(project);
  assert.ok(isThere(project, LIST));
});

test('stops in a folder inside a project', (t) => {
  const project = createProject(t, { 'src/start.js': 'start();\n' });
  const { status, stderr } = spawnSync(process.execPath, [INSTALLER, '--agents', 'claude'], {
    cwd: join(project.folder, 'src'),
    encoding: 'utf8',
  });
  assert.equal(status, 1);
  assert.match(stderr, /top folder/);
  assert.equal(isThere(project, 'src/.claude'), false);
});

test('takes only an answer from the list, and Enter is the safe one', async () => {
  const answers = [
    { name: 'keep', text: 'Keep mine' },
    { name: 'replace', text: 'Replace' },
    { name: 'stop', text: 'Stop' },
  ];
  const answered = (...lines) => {
    const input = new PassThrough();
    const output = new PassThrough();
    for (const line of lines) {
      input.write(line);
    }
    input.end();
    return ask('What now?', answers, { input, output, whenClosed: 'stop' });
  };
  assert.equal(await answered('\n'), 'keep');
  assert.equal(await answered('2\n'), 'replace');
  assert.equal(await answered('9\n', 'yes\n', '3\n'), 'stop');
  assert.equal(await answered(), 'stop');
});

test('the package has every file of the skill', () => {
  const pack = spawnSync('npm pack --dry-run --json', { cwd: REPOSITORY, encoding: 'utf8', shell: true });
  const packed = JSON.parse(pack.stdout)[0].files.map(({ path }) => path);
  const files = ['installer', 'skills'].flatMap((folder) =>
    readdirSync(join(REPOSITORY, folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(REPOSITORY, join(entry.parentPath, entry.name)).replaceAll('\\', '/')),
  );
  assert.deepEqual(
    files.filter((file) => !packed.includes(file)),
    [],
  );
});
