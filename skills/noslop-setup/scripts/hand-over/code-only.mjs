import { writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { withFolder } from '../../templates/shared/checks/code-copy.mjs';
import { join } from 'node:path';
import { hasSameRules } from '../../templates/shared/checks/agents/rules-of-copy.mjs';
import { changesBetween, readTree } from '../../templates/shared/checks/gatekeeper/git-data.mjs';
import { demandNoRulesOfCopy } from '../../templates/shared/checks/gatekeeper/guarded-files.mjs';
import { Stop } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { isPartOf } from '../follow-main/newest-main.mjs';

const PEOPLE = { AUTHOR: 'a', COMMITTER: 'c' };
const PARTS = { NAME: 'n', EMAIL: 'e', DATE: 'd' };

const samePeople = (repository, commit) =>
  Object.fromEntries(
    Object.entries(PEOPLE).flatMap(([role, person]) =>
      Object.entries(PARTS).map(([part, letter]) => [
        `GIT_${role}_${part}`,
        repository.git('log', '-1', '--no-show-signature', '--date=raw', `--format=%${person}${letter}`, commit),
      ]),
    ),
  );

const commitOn = (repository, { main, changes, tree, commit }) =>
  withFolder(async (folder) => {
    const index = { GIT_INDEX_FILE: join(folder, 'index') };
    repository.gitWith(index, 'read-tree', '--no-sparse-checkout', main);
    for (const path of changes) repository.gitWith(index, 'update-index', '--force-remove', '--', path);
    for (const path of changes.filter((one) => tree.has(one) && tree.get(one).type !== 'tree')) {
      const { mode, id } = tree.get(path);
      repository.gitWith(index, 'update-index', '--add', '--replace', '--cacheinfo', `${mode},${id},${path}`);
    }
    const message = join(folder, 'message');
    writeFileSync(message, repository.git('log', '-1', '--no-show-signature', '--format=%B', commit));
    const treeOfCode = repository.gitWith(index, 'write-tree');
    return repository.gitWith(samePeople(repository, commit), 'commit-tree', treeOfCode, '-p', main, '-F', message);
  });

const contentOf = (tree, paths) => paths.map((path) => [path, tree.get(path) ?? null]);

export async function codeOnly(repository, { commit, now }) {
  const [, setupCommit, ...others] = repository.git('rev-list', '--parents', '--max-count=1', commit).split(' ');
  const isOfThisCopy = others.length === 0 && isPartOf(repository, setupCommit, now);
  if (!isOfThisCopy) {
    throw new Error('Nothing was handed over: the approved commit does not build on the approved rules of this copy.');
  }
  if (!hasSameRules(repository, setupCommit, now)) {
    throw new Stop(
      'The user has approved other rules since this commit was approved, so it has to be judged again. Put the work on top of the newest base, and follow the new rules.',
    );
  }
  const main = repository.commitOf(`${setupCommit}^1`);
  const tree = readTree(repository, commit);
  const changes = changesBetween(readTree(repository, setupCommit), tree);
  demandNoRulesOfCopy(repository, setupCommit, changes);
  const code = await commitOn(repository, { main, changes, tree, commit });
  const handedOver = readTree(repository, code);
  const different = changesBetween(readTree(repository, main), handedOver);
  if (!isDeepStrictEqual(contentOf(handedOver, different), contentOf(tree, changes))) {
    throw new Error('Nothing was handed over: the code would not be the same without the local environment.');
  }
  return { code, main };
}
