import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { withFolder } from '../../templates/shared/checks/code-copy.mjs';
import { ownerOf } from '../../templates/shared/checks/gatekeeper/author.mjs';
import { fetchBase } from '../../templates/shared/checks/gatekeeper/fetch.mjs';
import { readTree } from '../../templates/shared/checks/gatekeeper/git-data.mjs';
import { demandGuardedFilesOfMain } from '../../templates/shared/checks/gatekeeper/guarded-files.mjs';
import { lockPath, saveHandIn } from '../../templates/shared/checks/gatekeeper/lock-file.mjs';
import { isDangerousPath } from '../../templates/shared/checks/gatekeeper/path-names.mjs';
import { nameFirst } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { filesNotInCommit } from '../../templates/shared/checks/unsaved-files.mjs';
import { readSetup } from '../flow/record.mjs';
import { isSecret } from './secret-names.mjs';

const ORDINARY = '100644';
const PROGRAM = '100755';
const MOST_MILLISECONDS = 60_000;
const ANYONE_MAY_RUN = 0o111;

export const projectFolder = (repository) => readSetup(repository)?.draft?.source ?? repository.folder;

function stopWhenFound(files, problem) {
  if (files.length > 0) throw new Error(`Nothing was handed in: ${nameFirst(files)} ${problem}`);
}

export function demandFiles(source, files) {
  const unsaved = new Set(filesNotInCommit(source));
  stopWhenFound(
    files.filter((file) => isDangerousPath(file)),
    'has a name that can be read as something else. Rename it.',
  );
  stopWhenFound(
    files.filter((file) => isSecret(file)),
    'can hold secrets, and never leaves this computer.',
  );
  stopWhenFound(
    files.filter((file) => !unsaved.has(file)),
    `has no unsaved change in ${source.folder}. Write each path as git status shows it.`,
  );
}

const readBlob = (repository, id) => repository.gitBytes(MOST_MILLISECONDS, 'cat-file', 'blob', id);

const withLinesOf = (bytes, old) =>
  bytes.includes(0) || old?.includes('\r\n')
    ? bytes
    : Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');

function modeOf(before, { mode }) {
  if (process.platform === 'win32') return before?.mode ?? ORDINARY;
  return mode & ANYONE_MAY_RUN ? PROGRAM : ORDINARY;
}

const fileIn = (tree, file) => (tree.get(file)?.type === 'blob' ? tree.get(file) : undefined);

function whatIsAt(path) {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch (error) {
    if (error.code === 'ENOTDIR') return undefined;
    throw error;
  }
}

function newContent(repository, source, file, before) {
  const path = join(source.folder, file);
  const found = whatIsAt(path);
  if (!found) return null;
  const real = relative(realpathSync(source.folder), realpathSync(path)).replaceAll('\\', '/');
  if (!found.isFile() || real !== file) stopWhenFound([file], 'is not an ordinary file in the project.');
  const id = repository.gitWithInput(
    withLinesOf(readFileSync(path), before && readBlob(source, before.id)),
    'hash-object',
    '-w',
    '--stdin',
  );
  return { mode: modeOf(before, found), id };
}

const commitOfHandIn = (repository, task) => repository.commitOf(`refs/noslop/hand-in/${task}`);

const isSame = (repository, commit, { tree, mainCommit, message }) =>
  repository.treeOf(commit) === tree &&
  repository.commitOf(`${commit}^`) === mainCommit &&
  repository.git('log', '-1', '--no-show-signature', '--format=%B', commit) === message.trim();

function commitWith(repository, { task, mainCommit, changes, message }) {
  const { name, email } = ownerOf(repository);
  const people = Object.fromEntries(
    ['AUTHOR', 'COMMITTER'].flatMap((role) => [
      [`GIT_${role}_NAME`, name],
      [`GIT_${role}_EMAIL`, email],
    ]),
  );
  return withFolder((folder) => {
    const index = { GIT_INDEX_FILE: join(folder, 'index') };
    repository.gitWith(index, 'read-tree', '--no-sparse-checkout', mainCommit);
    for (const { file } of changes) repository.gitWith(index, 'update-index', '--force-remove', '--', file);
    for (const { file, after } of changes.filter((change) => change.after)) {
      repository.gitWith(index, 'update-index', '--add', '--cacheinfo', `${after.mode},${after.id},${file}`);
    }
    const text = join(folder, 'message');
    writeFileSync(text, `${message.trim()}\n`);
    const tree = repository.gitWith(index, 'write-tree');
    const known = commitOfHandIn(repository, task);
    if (known && isSame(repository, known, { tree, mainCommit, message })) return known;
    return repository.gitWith(people, 'commit-tree', tree, '-p', mainCommit, '-F', text);
  });
}

export function baseFor(repository, name) {
  const facts = { repository, task: name };
  return { ...facts, ...fetchBase(facts) };
}

export async function handInChanges(base, { name, changes, message, refusedCommit }) {
  const { repository, mainCommit, settings } = base;
  const commit = await commitWith(repository, { task: name, mainCommit, changes, message });
  if (commit === refusedCommit) {
    throw new Error('Nothing was judged: this exact change was refused already. Correct it first.');
  }
  const tree = readTree(repository, commit);
  const isTest = new RegExp(settings.testFiles);
  const tests = changes.filter(({ file, after }) => after && isTest.test(file)).map(({ file }) => file);
  demandGuardedFilesOfMain(base, readTree(repository, mainCommit), tree, tests);
  repository.git('update-ref', `refs/noslop/hand-in/${name}`, commit);
  saveHandIn(repository, name, { commit, tests: tests.map((file) => lockPath(repository, tree, file)) });
  return commit;
}

export async function collect(repository, { files, ...change }) {
  const source = new Repository(projectFolder(repository));
  demandFiles(source, files);
  const base = baseFor(repository, change.name);
  const [main, old] = [readTree(repository, base.mainCommit), readTree(source, 'HEAD')];
  stopWhenFound(
    files.filter((file) => main.get(file)?.id !== old.get(file)?.id),
    'is another version in the newest code than the one the change was made from. Let the user get the newest code in the project folder first.',
  );
  const changes = files.map((file) => ({ file, after: newContent(repository, source, file, fileIn(old, file)) }));
  return handInChanges(base, { ...change, changes });
}
