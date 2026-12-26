import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createWithFiles, openEnvironment, putFirstInPath } from './environment-dashboard.mjs';

const GROUP = 'Sandboxes of this project';
const ORIGIN = 'https://example.com/team/calculator.git';
const FAKE = `import { readFileSync } from 'node:fs';
process.stdout.write(process.argv[2] === 'sbx' ? readFileSync(new URL('sbx.json', import.meta.url)) : process.argv[2] === 'podman' ? readFileSync(new URL('podman.json', import.meta.url)) : '');
`;

function temporaryFolder(t) {
  const folder = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'noslop-own-')));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

const git = (folder, ...args) => execFileSync('git', ['-C', folder, ...args], { stdio: 'pipe' });

function repository(folder, origin) {
  fs.mkdirSync(folder, { recursive: true });
  git(folder, 'init', '--quiet');
  git(folder, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'x');
  if (origin) git(folder, 'remote', 'add', 'origin', origin);
  return folder;
}

function folderIn(parent, ...names) {
  const folder = join(parent, ...names);
  fs.mkdirSync(folder, { recursive: true });
  return folder;
}

function miniCalculator(t, form = 'NFC') {
  const folder = join(temporaryFolder(t), 'Miniräknare'.normalize(form));
  fs.renameSync(createWithFiles(t, { '.codex/config.toml': '' }).folder, folder);
  return folder;
}

async function look(t, folder, sandboxes, podman = '[]') {
  const programs = temporaryFolder(t);
  const script = join(programs, 'fake.mjs');
  fs.writeFileSync(script, FAKE);
  const boxes = sandboxes.map(([name, ...workspaces]) => ({
    name,
    status: 'running',
    agent: 'claude',
    image: `image-of-${name}`,
    workspaces,
  }));
  fs.writeFileSync(join(programs, 'sbx.json'), JSON.stringify(boxes));
  fs.writeFileSync(join(programs, 'podman.json'), podman);
  for (const name of ['sbx', 'docker', 'podman']) {
    fs.writeFileSync(join(programs, name), `#!/bin/sh\nexec "${process.execPath}" "${script}" ${name}\n`);
    fs.writeFileSync(join(programs, `${name}.cmd`), `@"${process.execPath}" "${script}" ${name}\r\n`);
    fs.chmodSync(join(programs, name), 0o755);
  }
  putFirstInPath(t, programs);
  const page = await openEnvironment(t, { folder });
  const [jump] = /<a[^>]*href="#sandbox".*?<\/a>/s.exec(page.text);
  return { ...page, jump, shown: page.inGroup(GROUP) };
}

test('a project without a sandbox shows nothing of the six sandboxes of others, and does not count them', async (t) => {
  const folder = miniCalculator(t);
  const outside = temporaryFolder(t);
  const others = [
    ['alien-shop', repository(join(outside, 'alien-shop'), 'https://example.com/team/alien.git')],
    ['alien-plain', folderIn(outside, 'alien-plain')],
    ['alien-gone', join(outside, 'alien-gone')],
    ['alien-none'],
    ['alien-nested', repository(join(folder, 'alien-nested'))],
    ['alien-old', folderIn(`${folder}-alien`)],
  ];
  const alone = await look(t, folder, []);
  const { shown, text, jump } = await look(t, folder, others);
  assert.doesNotMatch(text, /alien|other projects|Sandboxes on this computer/i);
  assert.equal(jump, alone.jump);
  assert.equal(shown.length, 1);
  assert.doesNotMatch(shown[0].whole, /claude/);
  assert.match(`${shown[0].name} ${shown[0].whole}`, /this project/i);
  assert.match(`${shown[0].name} ${shown[0].whole}`, /no sandbox/i);
});

test('a program that cannot be read keeps its warning row when only others have sandboxes', async (t) => {
  const { shown, text } = await look(t, miniCalculator(t), [['alien-none']], 'not json');
  assert.equal(shown.length, 1);
  assert.match(`${shown[0].name} ${shown[0].whole}`, /podman/i);
  assert.notEqual(shown[0].state, 'passed');
  assert.doesNotMatch(text, /alien/);
});

for (const [form, otherForm] of [
  ['NFC', 'NFD'],
  ['NFD', 'NFC'],
]) {
  test(`only folders of the project count as its own, with the project name in ${form}`, async (t) => {
    const folder = miniCalculator(t, form);
    git(folder, 'remote', 'add', 'origin', ORIGIN);
    const outside = temporaryFolder(t);
    const library = repository(join(outside, 'library'));
    git(folder, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', library, 'submodule');
    const worktrees = [join(outside, 'worktree'), join(folder, 'trees', 'inner')];
    for (const [index, worktree] of worktrees.entries())
      git(folder, 'worktree', 'add', '-q', '-b', `b${index}`, worktree);
    const own = repository(join(folder, 'own-repository'), 'https://example.com/team/other.git');
    const broken = folderIn(folder, 'broken');
    fs.writeFileSync(join(broken, '.git'), `gitdir: ${join(outside, 'nowhere')}\n`);
    const otherName = join(folder, '..', 'Miniräknare'.normalize(otherForm));
    const stranger = folderIn(outside, 'stranger');
    const table = [
      ['root', true, folder],
      ['normal-folder', true, folderIn(folder, 'api')],
      ['gone-inside', true, join(folder, 'gone')],
      ['other-letter-form', true, join(otherName, 'api')],
      ['other-case', process.platform === 'win32', folder.toUpperCase()],
      ['worktree-outside', true, worktrees[0]],
      ['worktree-inside', true, worktrees[1]],
      ['clone-outside', true, repository(join(outside, 'clone'), ORIGIN)],
      ['clone-inside', true, repository(join(folder, 'clone'), ORIGIN)],
      ['second-workspace', true, stranger, `${folderIn(folder, 'second')}:ro`],
      ['own-repository', false, own],
      ['below-own-repository', false, folderIn(own, 'src')],
      ['no-origin-repository', false, repository(join(folder, 'no-origin'))],
      ['submodule', false, join(folder, 'submodule')],
      ['git-cannot-be-asked', false, broken],
      ['name-only-starts-alike', false, folderIn(`${folder}-old`)],
      ['not-a-repository', false, stranger, folderIn(outside, 'second-stranger')],
      ['gone-outside', false, join(outside, 'gone')],
      ['no-folder', false],
    ];
    const { shown } = await look(
      t,
      folder,
      table.map(([name, , ...workspaces]) => [name, ...workspaces]),
    );
    const wanted = table.filter(([, isOurs]) => isOurs).map(([name]) => name);
    assert.deepEqual(shown.map(({ name }) => name).sort(), wanted.sort());
    const second = shown.find(({ name }) => name === 'second-workspace');
    assert.ok(second.body.includes(join(folder, 'second')));
    assert.ok(!second.body.includes(stranger));
  });
}
