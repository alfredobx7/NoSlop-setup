import './installed-programs.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { cleanEnvironment } from './process.mjs';
import { SettingsError } from './settings.mjs';
import { filesNotInCommit } from './unsaved-files.mjs';

const MAX_OUTPUT = 256 * 1024 * 1024;
const EVERY_LINE_OF_EVERY_COMMIT = [
  '--text',
  '--no-color',
  '--no-textconv',
  '--no-ext-diff',
  '--src-prefix=a/',
  '--dst-prefix=b/',
  '--diff-merges=first-parent',
];

const lines = (text) => text.split('\0').filter(Boolean);

export class Repository {
  tree = null;

  constructor(folder, index = undefined) {
    this.index = index;
    this.folder = folder;
    this.folder = this.git('rev-parse', '--show-toplevel');
    this.commonFolder = resolve(this.folder, this.git('rev-parse', '--git-common-dir'));
    this.mainFolder = basename(this.commonFolder) === '.git' ? dirname(this.commonFolder) : this.folder;
  }

  git(...args) {
    return this.gitWith(this.index ? { GIT_INDEX_FILE: this.index } : {}, ...args);
  }

  gitWith(variables, ...args) {
    return this.rawGit(variables, ...args).trim();
  }

  rawGit(variables, ...args) {
    return execFileSync('git', args, {
      windowsHide: true,
      cwd: this.folder,
      encoding: 'utf8',
      env: { ...cleanEnvironment(), ...variables },
      maxBuffer: MAX_OUTPUT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  gitBytes(mostMilliseconds, ...args) {
    return execFileSync('git', args, {
      windowsHide: true,
      cwd: this.folder,
      env: { ...cleanEnvironment(), GIT_TERMINAL_PROMPT: '0' },
      maxBuffer: MAX_OUTPUT,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: mostMilliseconds,
    });
  }

  gitWithInput(input, ...args) {
    return execFileSync('git', args, {
      windowsHide: true,
      cwd: this.folder,
      encoding: 'utf8',
      env: cleanEnvironment(),
      input,
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  }

  push(...args) {
    execFileSync('git', ['push', ...args], {
      windowsHide: true,
      cwd: this.folder,
      encoding: 'utf8',
      env: { ...cleanEnvironment(), GIT_TERMINAL_PROMPT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  tryGit(...args) {
    try {
      return this.git(...args);
    } catch {
      return null;
    }
  }

  commitOf(revision) {
    return this.tryGit('rev-parse', '--verify', '--quiet', `${revision}^{commit}`);
  }

  treeOf(revision) {
    return this.tryGit('rev-parse', '--verify', '--quiet', `${revision}^{tree}`);
  }

  get branch() {
    return this.tryGit('symbolic-ref', '--short', '--quiet', 'HEAD') ?? 'no branch';
  }

  hasLocalAttributes() {
    const path = join(this.commonFolder, 'info', 'attributes');
    return existsSync(path) && readFileSync(path, 'utf8').trim() !== '';
  }

  isClean() {
    return filesNotInCommit(this).length === 0;
  }

  filesNow() {
    return this.tree
      ? this.filesIn(this.tree)
      : lines(this.git('ls-files', '--cached', '--others', '--exclude-standard', '-z'));
  }

  filesIn(revision) {
    return lines(this.git('ls-tree', '-r', '-z', '--name-only', revision));
  }

  read(revision, file) {
    try {
      return revision ? this.rawGit({}, 'show', '--no-textconv', `${revision}:${file}`) : null;
    } catch {
      return null;
    }
  }

  branchNamed(name) {
    return [`refs/remotes/${name}`, `refs/heads/${name}`, `refs/heads/${name.replace(/^origin\//, '')}`].find(
      (branch) => this.tryGit('show-ref', '--verify', '--quiet', branch) !== null,
    );
  }

  findBase(wanted, revision, { includeUncommitted }) {
    const commit = this.commitOf(revision);
    const parent = this.commitOf(`${revision}^1`);
    const known = this.branchNamed(wanted);
    if (!known) {
      if (parent) {
        throw new SettingsError(
          `There is no branch named ${wanted} to compare with. Run git fetch, or correct "base" in checks/settings.json.`,
        );
      }
      return { base: null, note: null };
    }
    const shared = this.tryGit('merge-base', known, commit);
    if (!shared) {
      throw new SettingsError(
        `This branch shares no history with ${wanted}. If the clone is shallow, run git fetch --unshallow.`,
      );
    }
    if (shared !== commit || includeUncommitted) {
      return { base: shared, note: null };
    }
    return {
      base: parent,
      note: `The commit is already on ${wanted}, so it was compared only with the commit before it.`,
    };
  }

  historyRange(base, revision) {
    const range = base ? `${base}..${revision}` : revision;
    const hasChanges = this.git('log', '--format=', '--name-only', '--diff-merges=first-parent', range) !== '';
    return { options: [...EVERY_LINE_OF_EVERY_COMMIT, range].join(' '), hasChanges };
  }

  changesSince(base, { includeUncommitted }) {
    const start = base ?? this.git('hash-object', '-t', 'tree', '--stdin');
    const readsFolder = includeUncommitted && !this.tree;
    const parts = lines(
      this.git('diff', '--name-status', '--find-renames', '-z', start, ...(readsFolder ? [] : [this.tree ?? 'HEAD'])),
    );
    const changes = [];
    while (parts.length > 0) {
      const [status, ...similarity] = parts.shift();
      const from = parts.shift();
      changes.push({
        status,
        from,
        file: status === 'R' || status === 'C' ? parts.shift() : from,
        onlyMoved: status === 'R' && similarity.join('') === '100',
      });
    }
    const untracked = readsFolder ? lines(this.git('ls-files', '--others', '--exclude-standard', '-z')) : [];
    return [...changes, ...untracked.map((file) => ({ status: 'A', from: file, file, onlyMoved: false }))];
  }
}
