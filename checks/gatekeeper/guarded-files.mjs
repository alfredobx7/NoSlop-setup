import { AREAS } from '../environment/tools/known-tools.mjs';
import { changesBetween, isInside } from './git-data.mjs';
import { nameOnWindows } from './path-names.mjs';
import { nameFirst, Stop } from './stop.mjs';

const GUARDED_PATHS = [
  /(^|\/)\.|\.(config|workspace)\.|\.(toml|ini|cfg|exe|com|bat|cmd|psm?1|dll|vbs|msi|in)$|\.conf\.[cm]?[jt]s$/,
  /^checks(\/|$)|(^|\/)(node_modules|requirements)(\/|$)/,
  /(^|\/)(package\.(json|json5|yaml)|npm-shrinkwrap\.json|pnpm-workspace\.yaml|[^/]+[-.]lock(b|\.json|\.yaml)?)$/,
  /(^|\/)(pnpmfile\.[^./]+|(requirements|constraints)[^/]*\.txt|(site|user)customize\.py|pipfile|setup\.py|(agents|claude|gemini)(\.[^/]+)?\.md)$/,
  /(^|\/)(sgconfig\.ya?ml|jsconfig[^/]*\.json|lefthook-local\.ya?ml)$/,
];
const TOOL_SETTINGS = AREAS.flatMap(({ tools }) => tools.map((tool) => tool.files))
  .filter(Boolean)
  .map(({ source }) => new RegExp(source.replace(/^\^/, '(^|/)'), 'i'));

const isGuarded = (path) => [...GUARDED_PATHS, ...TOOL_SETTINGS].some((pattern) => pattern.test(nameOnWindows(path)));

export function stopGuardedFiles({ changes }) {
  const guarded = changes.filter(isGuarded);
  if (guarded.length > 0) {
    throw new Stop(
      `The commit is stopped: it changes what is installed or what judges it (${nameFirst(guarded)}), so it could switch off its own checks or run code on this computer. Leave these files out. A person makes such a change on main.`,
    );
  }
}

export function demandGuardedFilesOfMain(mainTree, tree, tests) {
  const isLocked = (path) => tests.some((wanted) => isInside(path, wanted));
  const different = changesBetween(mainTree, tree).filter((path) => isLocked(path) && isGuarded(path));
  if (different.length > 0) {
    throw new Stop(
      `No lock is made: the tests have guarded files that differ from the newest main (${nameFirst(different)}), and the gatekeeper would stop every commit with them. Let a person change them on main first, or leave them out, and rebase on the newest main.`,
    );
  }
}
