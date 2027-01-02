import { inTheWay, rulesIn } from '../agents/rules-of-copy.mjs';
import { AREAS } from '../environment/tools/known-tools.mjs';
import { changesBetween, isInside, readTree } from './git-data.mjs';
import { nameOnWindows } from './path-names.mjs';
import { areApproved, isFirstTime, isNeverByAnAgent, saveRequest } from './protected-files.mjs';
import { nameFirst, Stop, WaitsForUser } from './stop.mjs';
import { programsOfTheTests } from './test-programs.mjs';

const GUARDED_PATHS = [
  /(^|\/)\.|\.(config|workspace)\.|\.(toml|ini|cfg|exe|com|bat|cmd|psm?1|dll|vbs|msi|in)$|\.conf\.[cm]?[jt]s$/,
  /^checks(\/|$)|(^|\/)(node_modules|requirements)(\/|$)/,
  /(^|\/)(package\.(json|json5|yaml)|npm-shrinkwrap\.json|pnpm-workspace\.yaml|[^/]+[-.]lock(b|\.json|\.yaml)?)$/,
  /(^|\/)(pnpmfile\.[^./]+|(requirements|constraints)[^/]*\.txt|(site|user)customize\.py|pipfile|setup\.py|(agents|claude|gemini)(\.[^/]+)?\.md)$/,
  /(^|\/)(sgconfig\.ya?ml|jsconfig[^/]*\.json|lefthook-local\.ya?ml)$/,
  /(^|\/)((gnu)?makefile|[^/]+\.mk|justfile|rakefile|taskfile\.ya?ml|noxfile\.py)$/,
  /(^|\/)((vitest|jest)[.-]setup(\.[^/]+)?|setuptests)\.[cm]?[jt]sx?$/,
];
const TOOL_SETTINGS = AREAS.flatMap(({ tools }) => tools.map((tool) => tool.files))
  .filter(Boolean)
  .map(({ source }) => new RegExp(source.replace(/^\^/, '(^|/)'), 'i'));

const JUDGES = [
  /(^|\/)(checks\/|\.claude\/settings[^/]*\.json$|\.codex\/(hooks\.json|config\.toml)$)/,
  /(^|\/)(\.gitleaksignore|\.gitattributes|\.gitmodules|\.mcp\.json|sgconfig\.ya?ml)$/,
  /(^|\/)(vitest\.workspace\.[^/]+|\.(?!git|docker)[a-z]+ignore)$/,
  ...TOOL_SETTINGS,
];

const IN_A_SKILL = /^\.[a-z]+\/skills\//;
const IN_THIS_SKILL = /^\.[a-z]+\/skills\/noslop-setup(\/|$)/;

export function judgesCode(path) {
  const name = nameOnWindows(path);
  return IN_THIS_SKILL.test(name) || (!IN_A_SKILL.test(name) && JUDGES.some((pattern) => pattern.test(name)));
}

export const isGuarded = (path) =>
  [...GUARDED_PATHS, ...TOOL_SETTINGS].some((pattern) => pattern.test(nameOnWindows(path)));

function demandApproval(facts, paths) {
  if (areApproved(facts, paths)) return;
  saveRequest(facts, paths);
  const { task, attempt, attempts } = facts;
  if (facts.lock.handIn === undefined && isFirstTime(facts) && attempt < attempts) {
    throw new Stop(
      `The commit is sent back: it changes protected files (${nameFirst(paths)}), and only a person can approve that. Leave them out. If the task cannot be done without them, keep only the ones it needs, and the user is asked.`,
    );
  }
  throw new WaitsForUser(
    `The task "${task}" waits for the user: it changes protected files (${nameFirst(paths)}), and only a person can approve that. The user reads and approves them in a terminal: node checks/gatekeeper/approve-files.mjs ${task}`,
  );
}

export function demandNoRulesOfCopy(repository, setupCommit, changes) {
  const found = inTheWay(changes, rulesIn(repository, setupCommit));
  if (found.length > 0) {
    throw new Stop(
      `The commit is stopped: it changes files that belong to the local environment (${nameFirst(found)}), and they never leave this computer. Leave them out, and write the code so that it works without the change. Only the user changes the environment.`,
    );
  }
}

export function stopGuardedFiles(facts) {
  const { repository, mainCommit, changes, lock } = facts;
  if (facts.isCopy) demandNoRulesOfCopy(repository, mainCommit, changes);
  const mainTree = readTree(repository, mainCommit);
  const isProgram = programsOfTheTests(facts, mainTree);
  const isLocked = (path) => lock.tests.some((wanted) => isInside(path, wanted.path));
  const isNever = (path) => isNeverByAnAgent(path) || (isProgram(path) && !isLocked(path));
  const never = changes.filter(isNever);
  if (never.length > 0) {
    throw new Stop(
      `The commit is stopped: it changes the programs that judge it (${nameFirst(never)}), so it could switch off its own checks or run code on this computer. Leave these files out. A person makes such a change on main.`,
    );
  }
  const protectedFiles = changes.filter(isGuarded);
  if (protectedFiles.length > 0 && facts.settings.sandbox?.toolsOnComputer) {
    throw new Stop(
      `The commit is stopped: it changes protected files (${nameFirst(protectedFiles)}), and "toolsOnComputer" lets tools read them outside the sandbox. Leave these files out. A person makes such a change on main.`,
    );
  }
  if (protectedFiles.length > 0) demandApproval({ ...facts, mainTree }, protectedFiles);
  const hasOtherCode = changes.some((path) => !protectedFiles.includes(path) && !isLocked(path));
  return { mainTree, protectedFiles, rules: hasOtherCode ? protectedFiles : [] };
}

export function demandGuardedFilesOfMain(facts, mainTree, tree, tests) {
  const isProgram = programsOfTheTests(facts, mainTree);
  const isTest = (path) => new RegExp(facts.settings.testFiles).test(path);
  const mustBeOfMain = (path) => isGuarded(path) || (isProgram(path) && !isTest(path));
  const isLocked = (path) => tests.some((wanted) => isInside(path, wanted));
  const different = changesBetween(mainTree, tree).filter((path) => isLocked(path) && mustBeOfMain(path));
  if (different.length > 0) {
    throw new Stop(
      `No lock is made: the tests have guarded files that differ from the newest main (${nameFirst(different)}), and the gatekeeper would stop every commit with them. Let a person change them on main first, or leave them out, and rebase on the newest main.`,
    );
  }
}
