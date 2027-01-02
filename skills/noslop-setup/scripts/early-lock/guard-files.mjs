import { readdirSync, rmdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { earlyGuards, isEarlyGuard } from '../agent-hooks.mjs';
import { hideFromGit, showToGit } from '../hidden-files.mjs';
import { parse, write } from '../merge.mjs';
import { readToExtend, writeInside } from '../stay-inside.mjs';

const LOCKED = 'Direct host tools are blocked by NoSlop';
const SETTINGS = ['.claude/settings.json', '.claude/settings.local.json', '.codex/hooks.json'];

const isInGit = (repository, file) => repository.tryGit('ls-files', '--error-unmatch', '--', file) !== null;
const isGuarded = (repository, file) => isEarlyGuard({ command: readToExtend(repository.folder, file) });

export const guardsInForce = (repository) =>
  SETTINGS.map((file) => readToExtend(repository.folder, file)).filter(
    (text) => text?.includes(LOCKED) || isEarlyGuard({ command: text }),
  );

function withGuards(text, file, guards) {
  const { hooks = {}, ...rest } = parse(text, file);
  const others = (hooks.PreToolUse ?? []).filter((entry) => !entry.hooks?.some(isEarlyGuard));
  const entries = [...guards, ...others];
  const { PreToolUse, ...events } = hooks;
  const kept = entries.length > 0 ? { PreToolUse: entries, ...events } : events;
  return Object.keys(kept).length > 0 ? { ...rest, hooks: kept } : rest;
}

export function addGuards(repository) {
  const guards = earlyGuards();
  const shared = guards.filter(({ file }) => isInGit(repository, file));
  const own = guards.filter((guard) => !shared.includes(guard));
  const files = own.map(({ file, entry }) => {
    const text = readToExtend(repository.folder, file);
    return { file, text: write(withGuards(text, file, [entry]), text) };
  });
  hideFromGit(
    repository,
    files.map(({ file }) => file),
  );
  writeInside(repository.folder, files);
  return shared.map(({ name }) => name);
}

export function showAllButGuards(repository) {
  const shown = showToGit(repository);
  const guarded = earlyGuards()
    .map(({ file }) => file)
    .filter((file) => isGuarded(repository, file));
  if (guarded.length > 0) hideFromGit(repository, guarded);
  return shown.filter((file) => !guarded.includes(file));
}

function removeWithEmptyFolder(path) {
  rmSync(path);
  if (readdirSync(dirname(path)).length === 0) rmdirSync(dirname(path));
}

export function takeAwayGuards(repository) {
  for (const { file } of earlyGuards()) {
    if (!isGuarded(repository, file) || isInGit(repository, file)) continue;
    const text = readToExtend(repository.folder, file);
    const left = withGuards(text, file, []);
    if (Object.keys(left).length === 0) removeWithEmptyFolder(join(repository.folder, file));
    else writeInside(repository.folder, [{ file, text: write(left, text) }]);
  }
}
