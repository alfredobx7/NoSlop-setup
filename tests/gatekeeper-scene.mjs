import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TASK = 'fix-1';
export const BRANCH = 'work/fix';
export const LOCKED_TEST = 'tests/locked.test.mjs';
export const HELPER = 'tests/deep/helper.mjs';
export const TESTS = { [LOCKED_TEST]: 'locked\n', [HELPER]: 'helper\n' };
export const NO_SANDBOX = /never runs directly on the computer/;

const COMMANDS = fileURLToPath(new URL('../skills/noslop-setup/templates/shared/checks/gatekeeper/', import.meta.url));
const CONTROL_CHARACTER = /(?![\r\n\t])[\p{Cc}\p{Cf}]/u;
const FIRST_FILES = {
  '.gitattributes': '* text=auto eol=lf\n',
  '.gitignore': 'ignored/\n',
  'AGENTS.md': 'Work on a branch.\n',
  'checks/settings.json': '{"tools":["gitleaks"],"tests":{"all":"node --test","file":["node","--test"]}}\n',
  'code.mjs': 'export const answer = 1;\n',
  'package.json': '{}\n',
};
const FAKE_SBX = `const [root, ...call] = process.argv.slice(1);
process.chdir(root);
fs.appendFileSync('calls.jsonl', JSON.stringify(call) + '\\n');
if (fs.existsSync('asleep')) fs.renameSync('asleep', 'sandbox');
if (call.join(' ') === 'exec box true') {
  const address = ['-C', 'project', 'config', 'remote.sandbox-box.url', path.resolve('sandbox')];
  require('node:child_process').execFileSync('git', address);
}`;

export const nodeProgram = (code, ...args) => JSON.stringify([process.execPath, '-e', code, ...args]);

export function assertRefused({ status, output }, words, expected = 1) {
  assert.equal(status, expected, output);
  assert.match(output, words);
  assert.doesNotMatch(output, NO_SANDBOX);
  assert.doesNotMatch(output, CONTROL_CHARACTER);
}

export class Scene {
  constructor(t) {
    this.root = mkdtempSync(join(tmpdir(), 'noslop gatekeeper-'));
    t.after(() => rmSync(this.root, { recursive: true, force: true, maxRetries: 5 }));
    this.write('.gitconfig', '[user]\nname = Tester\nemail = tester@example.com\n[core]\nautocrlf = false\n');
    this.env = {
      ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(GIT|XDG|NOSLOP)_/i.test(name))),
      HOME: this.root,
      USERPROFILE: this.root,
      GIT_CONFIG_NOSYSTEM: '1',
      NOSLOP_SBX: nodeProgram(FAKE_SBX, this.root),
    };
    this.git('.', ['init', '--quiet', '--initial-branch=main', 'origin']);
    this.commit('origin', FIRST_FILES);
    this.git('.', ['clone', '--quiet', 'origin', 'project']);
    this.git('.', ['clone', '--quiet', 'origin', 'sandbox']);
    this.git('project', ['config', 'remote.sandbox-box.fetch', '+refs/heads/*:refs/remotes/sandbox-box/*']);
    this.git('sandbox', ['checkout', '--quiet', '-b', BRANCH]);
    this.build();
  }

  at(...parts) {
    return join(this.root, ...parts);
  }

  memory(...parts) {
    return this.at('project', '.git', 'noslop', 'gatekeeper', ...parts);
  }

  write(path, content) {
    if (content === null) return rmSync(this.at(path), { force: true });
    mkdirSync(dirname(this.at(path)), { recursive: true });
    writeFileSync(this.at(path), content);
  }

  git(repository, args, input = '') {
    const options = { cwd: this.at(repository), env: this.env, input };
    const { status, stdout, stderr } = spawnSync('git', args, options);
    assert.equal(status, 0, `git ${args.join(' ')}: ${stderr}`);
    return stdout.toString().trim();
  }

  commit(repository, files, executable = []) {
    for (const [path, content] of Object.entries(files)) this.write(join(repository, path), content);
    this.git(repository, ['add', '--all']);
    for (const path of executable) this.git(repository, ['update-index', '--chmod=+x', path]);
    this.git(repository, ['commit', '--quiet', '--message', 'Change the code']);
    return this.git(repository, ['rev-parse', 'HEAD']);
  }

  build(files = {}, executable = []) {
    rmSync(this.memory('attempts'), { recursive: true, force: true });
    rmSync(this.memory('protected-files'), { recursive: true, force: true });
    this.git('sandbox', ['reset', '--quiet', '--hard', 'origin/main']);
    return this.commit('sandbox', { ...TESTS, ...files }, executable);
  }

  moveBranch(commit) {
    this.git('sandbox', ['update-ref', `refs/heads/${BRANCH}`, commit]);
  }

  buildRawEntry(name, mode = '100644', type = 'blob') {
    const head = this.build();
    const id = type === 'blob' ? this.git('sandbox', ['hash-object', '-w', '--stdin'], 'text') : head;
    const entries = `${this.git('sandbox', ['ls-tree', '-z', 'HEAD'])}${mode} ${type} ${id}\t${name}\0`;
    const tree = this.git('sandbox', ['mktree', '-z', '--missing'], entries);
    this.moveBranch(this.git('sandbox', ['commit-tree', tree, '-p', 'origin/main', '-m', 'Raw entry']));
  }

  letSandboxSleep() {
    const args = ['config', '--unset-all', 'remote.sandbox-box.url'];
    spawnSync('git', args, { cwd: this.at('project'), env: this.env });
  }

  start(program, args, { env = {}, folder = 'project' } = {}) {
    this.letSandboxSleep();
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(COMMANDS, program), ...args], {
      cwd: this.at(folder),
      env: { ...this.env, ...env },
      encoding: 'utf8',
    });
    return { status, output: stdout + stderr };
  }

  lock({ task = TASK, from = `box/${BRANCH}`, tests = [LOCKED_TEST, 'tests/deep/'], folder = 'project' } = {}) {
    const args = [task, '--from', from, ...tests.flatMap((path) => ['--tests', path])];
    return this.start('lock.mjs', args, { folder });
  }

  judge(options, ...args) {
    return this.start('judge.mjs', [TASK, ...args], options);
  }

  fallAsleep() {
    renameSync(this.at('sandbox'), this.at('asleep'));
    rmSync(this.at('calls.jsonl'), { force: true });
  }

  sbxCalls() {
    return existsSync(this.at('calls.jsonl')) ? readFileSync(this.at('calls.jsonl'), 'utf8') : '';
  }

  whatPeopleSee() {
    return [
      ['status', '--porcelain', '--ignored', '--untracked-files=all'],
      ['for-each-ref', 'refs/heads', 'refs/tags', 'refs/remotes/sandbox-box'],
      ['worktree', 'list', '--porcelain'],
    ].map((args) => this.git('project', args));
  }
}

export function lockedScene(t) {
  const scene = new Scene(t);
  const { status, output } = scene.lock();
  assert.equal(status, 0, output);
  return scene;
}
