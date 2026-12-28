import { readFileSync } from 'node:fs';
import { Repository } from '../git.mjs';
import { asStaged } from '../staged-tree.mjs';
import { beforeCommit, checkMessage } from './before-commit.mjs';
import { beforePush } from './before-push.mjs';
import { saveStart } from './last-starts.mjs';
import { runOwnHook } from './own-git-hooks.mjs';
import { Stop } from './stop.mjs';

const JUDGES_THE_INDEX = ['pre-commit', 'pre-merge-commit', 'commit-msg'];
const HAS_INPUT = ['pre-push', 'post-rewrite'];
const HOOKS = {
  'pre-commit': (repository) => beforeCommit(repository),
  'pre-merge-commit': (repository) => beforeCommit(repository, { isMerge: true }),
  'commit-msg': (repository, [file]) => checkMessage(repository, file),
  'pre-push': (repository, _args, input) => beforePush(repository, input),
};

const [name, ...args] = process.argv.slice(2);

try {
  const readsIndex = JUDGES_THE_INDEX.includes(name);
  const repository = new Repository(process.cwd(), readsIndex ? process.env.GIT_INDEX_FILE : undefined);
  const judged = () => (readsIndex ? asStaged(repository) : repository);
  saveStart(repository, name);
  const input = HAS_INPUT.includes(name) ? readFileSync(0, 'utf8') : null;
  runOwnHook(judged(), name, args, input);
  await HOOKS[name]?.(judged(), args, input);
} catch (error) {
  console.error(
    error instanceof Stop ? error.message : `The ${name} hook could not run, so git is stopped. ${error.message}`,
  );
  process.exitCode = 1;
}
