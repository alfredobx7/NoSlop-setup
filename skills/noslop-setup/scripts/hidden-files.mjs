import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeWhole } from '../templates/shared/checks/files.mjs';
import { addLines } from './merge.mjs';

const START = '# noslop:start';
const END = '# noslop:end';
const BLOCK = new RegExp(`^${START}\\n([\\s\\S]*?)^${END}(?:\\n|$)`, 'm');
const FROM_BEFORE = '.codex/hooks.json';
const LINE_FROM_BEFORE = /^\/\.codex\/hooks\.json\r?\n?/gm;
const NEVER_SHARED = '/.claude/settings.local.json';

const placeOf = ({ commonFolder }) => join(commonFolder, 'info', 'exclude');
const textOf = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

const hiddenBefore = (text) => (BLOCK.exec(text)?.[1] ?? '').split('\n').filter(Boolean);

const WORKTREE = 'worktree ';

const worktreesOf = (repository) =>
  repository
    .git('worktree', 'list', '--porcelain')
    .split('\n')
    .filter((line) => line.startsWith(WORKTREE))
    .map((line) => line.slice(WORKTREE.length).trimEnd());

export function hideFromGit(repository, files) {
  const path = placeOf(repository);
  const folders = worktreesOf(repository);
  const left = hiddenBefore(textOf(path)).filter((line) => folders.some((folder) => existsSync(join(folder, line))));
  const theirs = `${addLines(textOf(path).replace(BLOCK, ''), [NEVER_SHARED]).trimEnd()}\n`;
  const ours = addLines(theirs, [...new Set([...files.map((file) => `/${file}`), ...left])]).slice(theirs.length);
  writeWhole(path, ours === '' ? theirs : `${theirs}${START}\n${ours}${END}\n`);
}

export function showToGit(repository) {
  const path = placeOf(repository);
  const text = textOf(path);
  const ours = hiddenBefore(text);
  const kept = text.replace(BLOCK, '');
  const shown = kept.replace(LINE_FROM_BEFORE, '');
  if (shown !== text) writeWhole(path, shown);
  return [...new Set([...ours.map((line) => line.slice(1)), ...(shown === kept ? [] : [FROM_BEFORE])])];
}
