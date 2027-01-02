import { demandAuthor } from './author.mjs';
import { changesBetween, isInside, readTree } from './git-data.mjs';
import { isDangerousPath, nameOnWindows } from './path-names.mjs';
import { nameFirst, Stop } from './stop.mjs';

const GIT_SETTINGS = /(^|\/)\.git(attributes|modules)$/;
const SYMBOLIC_LINK = '120000';
const SUBMODULE = '160000';

function demandOneCommitOnMain({ repository, commit, mainCommit }) {
  const parents = repository.git('rev-list', '--parents', '--max-count=1', commit);
  if (parents !== `${commit} ${mainCommit}`) {
    throw new Stop(
      `The branch is stopped: it is not exactly one commit on the newest main (${mainCommit}), so something else would be judged than what is merged. Fetch main, rebase, and squash to one commit. For a private task, run git fetch origin in the project and resume the task with work.mjs, which brings the newest main into it.`,
    );
  }
}

function findDoubleNames(tree, present) {
  const sameName = Map.groupBy(tree.keys(), nameOnWindows);
  const doubles = [...sameName.values()].filter((paths) => paths.length > 1).flat();
  return doubles.filter((double) => present.some((path) => isInside(path, double)));
}

function stopWhenFound(paths, problem, advice) {
  if (paths.length > 0) {
    throw new Stop(`The commit is stopped: ${problem} (${nameFirst(paths)}). ${advice}`);
  }
}

export function checkPaths(facts) {
  const tree = readTree(facts.repository, facts.commit);
  const changes = changesBetween(readTree(facts.repository, facts.mainCommit), tree);
  const present = changes.filter((path) => tree.has(path));
  const withMode = (mode) => present.filter((path) => tree.get(path).mode === mode);
  stopWhenFound(
    present.filter(isDangerousPath),
    'a dangerous path can leave the folder, become another file on Windows or be read as an option',
    'Rename the file with ordinary letters, and start no name with -.',
  );
  stopWhenFound(withMode(SYMBOLIC_LINK), 'a symbolic link can point out of the folder', 'Commit a real file instead.');
  stopWhenFound(withMode(SUBMODULE), 'a submodule brings code that nobody checked', 'Commit the files themselves.');
  stopWhenFound(
    changes.filter((path) => GIT_SETTINGS.test(nameOnWindows(path))),
    'git settings can change what the files look like when they are checked',
    'Leave them out, or let a person change them on main.',
  );
  stopWhenFound(
    findDoubleNames(tree, present),
    'two names are the same file on Windows',
    'Give each file a name of its own.',
  );
  return { tree, changes };
}

export function checkShape(facts) {
  demandOneCommitOnMain(facts);
  demandAuthor(facts);
  return checkPaths(facts);
}
