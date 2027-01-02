import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { inTheWay, rulesIn } from '../../templates/shared/checks/agents/rules-of-copy.mjs';
import { withFolder } from '../../templates/shared/checks/code-copy.mjs';
import { changesBetween, readTree } from '../../templates/shared/checks/gatekeeper/git-data.mjs';
import { isGuarded, judgesCode } from '../../templates/shared/checks/gatekeeper/guarded-files.mjs';
import { isDangerousPath, nameOnWindows } from '../../templates/shared/checks/gatekeeper/path-names.mjs';
import { checkFiles } from '../project-files.mjs';
import { readSettings, SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';

const NORMAL_FILE = '100644';
const LIST_OF_PACKAGES =
  /(^|\/)(package\.json|npm-shrinkwrap\.json|[^/]+[-.]lock(b|\.json|\.yaml)?|requirements[^/]*\.txt)$/;
const PROGRAMS = /^checks(\/|$)|(^|\/)\.[a-z]+\/skills\/noslop-setup(\/|$)/;
const RULES_IN_CHECKS = /^checks\/(settings\.json|own-hooks\.json|rules\/[^/]+\.ya?ml)$/;
const LOCKS_THE_AGENT = /(^|\/)(\.(claude|codex)\/[^/]+|\.mcp\.json)$/;
const PROVEN_WITH_AGENTS = ['base', 'sandbox', 'gatekeeper'];

export function demandNoLock(files) {
  const found = files.filter(({ path }) => LOCKS_THE_AGENT.test(nameOnWindows(path)));
  if (found.length > 0) {
    throw new Error(
      `Nothing was changed: ${found.map(({ path }) => path).join(', ')} can open the lock of the agent, so no proposal changes it. To turn a hook on or off, use "hooks".`,
    );
  }
}

function problemWith({ path, text }, { fromSkill, rules, mainTree }) {
  if (isDangerousPath(path)) return 'the name is not safe';
  if (LIST_OF_PACKAGES.test(nameOnWindows(path))) return 'a list of packages belongs to the project';
  if (PROGRAMS.test(nameOnWindows(path)) && !RULES_IN_CHECKS.test(path)) return 'it belongs to the programs that judge';
  if (text !== null && fromSkill.includes(path)) return 'it comes with the skill. Add a rule in a file of its own';
  const isRule = rules.has(path);
  if (isRule && !rules.get(path)?.mode.startsWith('100')) return 'it is not a normal file';
  if (isRule) return text === null && mainTree.has(path) ? 'the project has this file too' : null;
  if (text === null) return 'it is not a rule of this copy';
  const others = [...rules.keys(), ...mainTree.keys()].filter((one) => mainTree.get(one)?.type !== 'tree');
  if (
    inTheWay(
      [path],
      others.map((one) => [one]),
    ).length > 0
  )
    return 'the project or the rules already use this name';
  return isGuarded(path) || judgesCode(path) ? null : 'it is code of the project and not a rule';
}

function demandOnlyRules(repository, now, files) {
  const fromSkill = checkFiles(() => true, ['ast-grep']).map(({ file }) => file);
  const places = {
    fromSkill,
    rules: new Map(rulesIn(repository, now)),
    mainTree: readTree(repository, `${now}^1`),
  };
  for (const file of files) {
    const problem = problemWith(file, places);
    if (problem) throw new Error(`Nothing was changed: ${file.path} cannot be changed here, because ${problem}.`);
  }
}

function demandSameProofs(repository, now, commit) {
  const settingsAt = (revision) => JSON.parse(repository.read(revision, SETTINGS_FILE));
  readSettings(repository.read(commit, SETTINGS_FILE));
  const [before, after] = [settingsAt(now), settingsAt(commit)];
  const different = PROVEN_WITH_AGENTS.filter((name) => !isDeepStrictEqual(before[name], after[name]));
  if (different.length > 0) {
    throw new Error(
      `Nothing was changed: ${different.join(', ')} in ${SETTINGS_FILE} was proven with the agents. To change it, the user runs flow.mjs draft --from in the project, which keeps the answers and proves it again.`,
    );
  }
}

const treeWith = (repository, now, files) =>
  withFolder((folder) => {
    const index = { GIT_INDEX_FILE: join(folder, 'index') };
    const rules = new Map(rulesIn(repository, now));
    repository.gitWith(index, 'read-tree', '--no-sparse-checkout', now);
    for (const { path, text } of files) {
      if (text === null) {
        repository.gitWith(index, 'update-index', '--force-remove', '--', path);
      } else {
        const id = repository.gitWithInput(text, 'hash-object', '-w', '--no-filters', '--stdin');
        const place = `${rules.get(path)?.mode ?? NORMAL_FILE},${id},${path}`;
        repository.gitWith(index, 'update-index', '--add', '--replace', '--cacheinfo', place);
      }
    }
    return repository.gitWith(index, 'write-tree');
  });

export async function composeRules(repository, now, files) {
  demandOnlyRules(repository, now, files);
  const tree = await treeWith(repository, now, files);
  const changes = changesBetween(readTree(repository, now), readTree(repository, tree));
  if (changes.length === 0) throw new Error('Nothing was changed: the rules are already like this.');
  if (!changes.every((path) => files.some((file) => file.path === path))) {
    throw new Error('Nothing was changed: one of the names takes the place of another file.');
  }
  const message = repository.git('log', '-1', '--no-show-signature', '--format=%B', now);
  const parents = ['-p', repository.commitOf(`${now}^1`), '-p', now];
  const commit = repository.gitWithInput(message, 'commit-tree', tree, ...parents, '-F', '-');
  demandSameProofs(repository, now, commit);
  return { commit, changes };
}
