import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';
import { reviewScene, sbxRuns } from './gatekeeper-reviewer-scene.mjs';
const isWindows = process.platform === 'win32';
const slashed = (path) => path.replaceAll('\\', '/');
const MESSAGE = 'Change many things\n\nSecond paragraph.\n# a line that looks like a remark\n';
const ATTRIBUTES = `hidden -diff\nbin binary\nignored export-ignore\nfiltered filter=hide\nconverted diff=hide
ids ident\nends text eol=crlf\nencoded working-tree-encoding=UTF-16\n`;
const row = (path, more) => {
  const line = `$Id$ line of ${path}`;
  return { path, before: '', content: `${line}\n`, mode: '100644', shows: `+${line}`, ...more };
};
const CASES = [
  ...['hidden', 'bin', 'ignored', 'filtered', 'converted', 'ids', 'ends', 'encoded'].map((path) => row(path)),
  ...['a name with spaces', '-leading-dash', 'Grüße/ünïcode'].map((path) => row(path)),
  row('mode', { before: 'same\n', content: 'same\n', mode: '100755', shows: 'old mode 100644\nnew mode 100755' }),
  row('removed', { before: 'the removed line\n', content: null, shows: '-the removed line' }),
  row('zero-bytes', { content: 'a\0b\nafter the zero byte\n', shows: '+after the zero byte' }),
  row('large', { content: `${'x'.repeat(99)}\n`.repeat(50_000).concat('the last line\n'), shows: '+the last line' }),
  row('link', { content: 'the/target', mode: '120000', shows: '+the/target' }),
  row('.gitattributes', { content: ATTRIBUTES, shows: '+hidden -diff' }),
];
const gitPrograms = () => spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim();
const gitShell = () => (isWindows ? join(gitPrograms(), '../../../bin/sh.exe') : 'sh');
function standIn(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'noslop-folder-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const [source, marker] = [join(root, 'source'), join(root, 'ran')];
  const env = { ...process.env, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, '.gitconfig') };
  const git = (args, input) => {
    const run = spawnSync('git', ['-C', source, ...args], { env, input, maxBuffer: 2 ** 26 });
    assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
    return run.stdout.toString();
  };
  fs.mkdirSync(source);
  git(['init', '--quiet']);
  fs.writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\nname = Tester\nemail = tester@example.invalid\n');
  const commit = (files, message) => {
    for (const { path, content, mode = '100644' } of files) {
      if (content === null) git(['update-index', '--force-remove', '--', path]);
      else {
        const id = git(['hash-object', '-w', '--no-filters', '--stdin'], content).trim();
        git(['update-index', '--add', '--cacheinfo', `${mode},${id},${path}`]);
      }
    }
    git(['commit', '--quiet', '--allow-empty', '--cleanup=verbatim', '-F', '-'], message);
    return git(['rev-parse', 'HEAD']).trim();
  };
  const trap = () => {
    const touch = `echo ran >> '${slashed(marker)}'`;
    for (const key of ['filter.hide.smudge', 'filter.hide.clean', 'diff.hide.textconv', 'diff.external'])
      git(['config', key, touch]);
    fs.copyFileSync(join(source, '.git', 'config'), env.GIT_CONFIG_GLOBAL);
    for (const hook of ['post-checkout', 'post-index-change', 'reference-transaction'])
      fs.writeFileSync(join(source, '.git', 'hooks', hook), `#!/bin/sh\n${touch}\n`, { mode: 0o755 });
  };
  return { root, source, marker, env, git, commit, trap };
}
function makeFolder(t, repository, base, commit, task = null) {
  const scene = reviewScene(t);
  if (task !== null) scene.write('task.txt', task);
  scene.judge({}, ...(task === null ? [] : ['--asked', scene.at('task.txt')]));
  const runs = sbxRuns(scene).filter(({ args }) => args.includes('-c'));
  const { args, input } = runs.find(({ args }) => args.includes('-i'));
  const remove = runs.find((run) => !run.args.includes('-i') && run.args.at(-1) === args.at(-3));
  const programOf = (words) => words[words.indexOf('-c') + 1];
  const folder = join(repository.root, 'review');
  const sh = (program, words) =>
    spawnSync(gitShell(), ['-c', program, 'sh', ...words], { cwd: repository.root, env: repository.env, input });
  const local = programOf(args).replaceAll('/run/sandbox/source', `'${slashed(repository.source)}'`);
  return {
    folder,
    run: sh(local, [slashed(folder), base, commit]),
    unreadWhenItFails: () => sh(`(${local}\n); cat`, [slashed(folder), base, commit]).stdout.toString(),
    removeIt: () => sh(programOf(remove.args), [slashed(folder)]),
  };
}
const filesIn = (folder) =>
  fs
    .readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => slashed(relative(folder, join(entry.parentPath, entry.name))))
    .sort();
test('shows the reviewer the whole commit, and nothing of the repository runs', async (t) => {
  const repository = standIn(t);
  const before = CASES.filter((given) => given.before).map((given) => row(given.path, { content: given.before }));
  const base = repository.commit(before, 'Base');
  const commit = repository.commit(CASES, MESSAGE);
  repository.trap();
  const { folder, run, removeIt } = makeFolder(t, repository, base, commit);
  assert.equal(run.status, 0, String(run.stderr));
  const diff = fs.readFileSync(join(folder, 'change.diff'), 'utf8');
  assert.ok(fs.readFileSync(join(folder, 'message.txt'), 'utf8').includes(MESSAGE));
  assert.ok(diff.startsWith('diff --git ') && !diff.includes(MESSAGE), diff.slice(0, 300));
  const tree = repository.git(['ls-tree', '-r', '-z', '--name-only', commit]).split('\0').filter(Boolean);
  assert.deepEqual(filesIn(join(folder, 'code')), tree.sort());
  for (const { path, content, mode, shows } of CASES) {
    await t.test(path, () => {
      const name = repository.git(['diff', '--name-only', base, commit, '--', path]).trim();
      assert.ok(name && diff.includes(name.replace(/^"|"$/g, '')), `${path} is not named`);
      assert.ok(diff.includes(shows), `The diff does not show: ${shows}`);
      if (content === null) return;
      const made = join(folder, 'code', path);
      assert.ok(fs.readFileSync(made).equals(Buffer.from(content)), `${path} is not as committed`);
      if (mode === '100755' && !isWindows) assert.ok(fs.statSync(made).mode & 0o100);
    });
  }
  assert.ok(!fs.existsSync(repository.marker), 'A program of the repository ran');
  assert.equal(removeIt().status, 0);
  assert.ok(!fs.existsSync(folder));
});
test('does not hide a file with a new line in its name', (t) => {
  const repository = standIn(t);
  const base = repository.commit([], 'Base');
  const commit = repository.commit([{ path: 'two\nlines', content: 'the hidden line\n' }], 'Add');
  const { folder, run } = makeFolder(t, repository, base, commit);
  assert.match(fs.readFileSync(join(folder, 'change.diff'), 'utf8'), /two\\nlines[\s\S]*\+the hidden line/);
  if (isWindows) assert.notEqual(run.status, 0, 'Windows cannot make this name, so no reviewer may be asked');
  else assert.deepEqual([run.status, filesIn(join(folder, 'code'))], [0, ['two\nlines']]);
});

test('removes the folder also when the program fails', (t) => {
  const repository = standIn(t);
  const base = repository.commit([], 'Base');
  const { folder, run, unreadWhenItFails, removeIt } = makeFolder(t, repository, base, '0'.repeat(40));
  assert.notEqual(run.status, 0);
  assert.equal(unreadWhenItFails(), '');
  assert.equal(removeIt().status, 0);
  assert.ok(!fs.existsSync(folder));
});

const BRIEF = new URL('../skills/noslop-setup/templates/shared/checks/gatekeeper/brief.md', import.meta.url);

for (const { name, task, shown } of [
  {
    name: 'what the user approved',
    task: 'Add a sum.\n\n# Not included\nGrüße $(whoami)\n',
    shown: /^Add a sum\.[\s\S]*Grüße \$\(whoami\)\n$/,
  },
  { name: 'that nobody gave a description', task: null, shown: /no description/i },
]) {
  test(`the reviewer reads ${name}, apart from the whole brief`, (t) => {
    const repository = standIn(t);
    const base = repository.commit([], 'Base');
    const commit = repository.commit([{ path: 'a', content: 'a\n' }], 'Add');
    const { folder, run } = makeFolder(t, repository, base, commit, task);
    assert.equal(run.status, 0, String(run.stderr));
    assert.match(fs.readFileSync(join(folder, 'task.md'), 'utf8'), shown);
    assert.equal(fs.readFileSync(join(folder, 'brief.md'), 'utf8'), fs.readFileSync(BRIEF, 'utf8'));
    assert.deepEqual(filesIn(folder), ['brief.md', 'change.diff', 'code/a', 'message.txt', 'task.md']);
  });
}
