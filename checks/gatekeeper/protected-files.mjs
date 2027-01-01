import { join } from 'node:path';
import { withFolder } from '../code-copy.mjs';
import { readJson, writeWhole } from '../files.mjs';
import { placeInMemory } from './memory.mjs';
import { makeNewFile } from './new-file.mjs';
import { nameOnWindows } from './path-names.mjs';
import { nameFirst, Stop } from './stop.mjs';

const NEVER_BY_AN_AGENT =
  /^checks(\/|$)|(^|\/)node_modules(\/|$)|\.(exe|com|bat|cmd|psm?1|dll|vbs|msi)$|(^|\/)\.git(attributes|modules)$/;
const FOLDER_MODE = '040000';
const IDENTITY = { NAME: 'NoSlop', EMAIL: 'noslop@localhost' };

const fileOf = ({ repository, task }, name) => placeInMemory(repository, 'protected-files', `${task}.${name}.json`);

export const isNeverByAnAgent = (path) => NEVER_BY_AN_AGENT.test(nameOnWindows(path));

const contentOf = (tree, path) => (tree.has(path) ? `${tree.get(path).mode} ${tree.get(path).id}` : 'removed');

export const readRequest = (facts) => readJson(fileOf(facts, 'request'));

const changeOf = ({ mainTree, tree }, path) => ({
  path,
  before: contentOf(mainTree, path),
  content: contentOf(tree, path),
});

export function saveRequest(facts, paths) {
  const files = paths.map((path) => changeOf(facts, path));
  const { commit, mainCommit } = facts;
  writeWhole(fileOf(facts, 'request'), `${JSON.stringify({ commit, mainCommit, files }, null, 2)}\n`);
}

export const saveApproval = (facts, { files }) =>
  writeWhole(fileOf(facts, 'approved'), `${JSON.stringify({ files }, null, 2)}\n`);

export function areApproved(facts, paths) {
  const files = readJson(fileOf(facts, 'approved'))?.files ?? [];
  const isSame = (one, other) => ['path', 'before', 'content'].every((name) => one[name] === other[name]);
  return paths.every((path) => files.some((file) => isSame(file, changeOf(facts, path))));
}

export const isFirstTime = (facts) =>
  makeNewFile(fileOf(facts, 'sent-back'), `${JSON.stringify({ started: facts.started })}\n`);

const isFile = (tree, path) => tree.has(path) && tree.get(path).mode !== FOLDER_MODE;

function demandOnlyRulesDiffer(repository, tree, { commit, rules }) {
  const names = repository.git('diff-tree', '-r', '--name-only', '--no-renames', '-z', tree, commit);
  const others = names.split('\0').filter((path) => path && !rules.includes(path));
  if (others.length > 0) {
    throw new Stop(
      `The commit is stopped: these files take the place of protected files or folders on main (${nameFirst(others)}), so they cannot be judged with the rules of main. Give them other names.`,
    );
  }
}

export const commitWithRulesOfMain = ({ repository, commit, mainCommit, mainTree, rules }) =>
  withFolder((folder) => {
    const index = { GIT_INDEX_FILE: join(folder, 'index') };
    repository.gitWith(index, 'read-tree', '--no-sparse-checkout', commit);
    for (const path of rules) repository.gitWith(index, 'update-index', '--force-remove', '--', path);
    for (const path of rules.filter((one) => isFile(mainTree, one))) {
      const { mode, id } = mainTree.get(path);
      repository.gitWith(index, 'update-index', '--add', '--replace', '--cacheinfo', `${mode},${id},${path}`);
    }
    const people = ['AUTHOR', 'COMMITTER'].flatMap((role) =>
      Object.entries(IDENTITY).map(([name, value]) => [`GIT_${role}_${name}`, value]),
    );
    const tree = repository.gitWith(index, 'write-tree');
    demandOnlyRulesDiffer(repository, tree, { commit, rules });
    const message = 'The change with the protected files of main';
    return repository.gitWith(Object.fromEntries(people), 'commit-tree', tree, '-p', mainCommit, '-m', message);
  });

export const warningFor = (files) =>
  files.length === 0
    ? ''
    : ` Warning: it changes protected files that the user approved (${nameFirst(files)}). Look at them before you merge.`;
