import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SettingsError } from '../settings.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const isPicture = (path) => existsSync(path) && readFileSync(path).subarray(0, PNG.length).equals(PNG);

export function readRow(text) {
  const [caption, before, after, ...rest] = text.split('|').map((part) => part.trim());
  if (!caption || !before || !after || rest.length > 0) {
    throw new SettingsError('Write --screenshot "<what to look at> | <before.png or new> | <after.png>".');
  }
  const files = { before: before === 'new' ? null : resolve(before), after: resolve(after) };
  const wrong = Object.values(files).find((path) => path && !isPicture(path));
  if (wrong) {
    throw new SettingsError(`${wrong} is not a PNG image. Take it with node checks/screenshot.mjs.`);
  }
  return { caption, ...files };
}

export function saveImages(repository, branch, rows) {
  const ref = `refs/noslop/screenshots/${branch}`;
  const entries = rows
    .flatMap(({ before, after }, index) => [
      [before, `${index + 1}-before.png`],
      [after, `${index + 1}-after.png`],
    ])
    .filter(([path]) => path);
  const tree = repository.gitWithInput(
    `${entries.map(([path, name]) => `100644 blob ${repository.git('hash-object', '-w', '--no-filters', path)}\t${name}`).join('\n')}\n`,
    'mktree',
  );
  const published = repository.git('ls-remote', 'origin', ref).split('\t')[0];
  if (published && !repository.commitOf(published)) {
    repository.git('fetch', '--quiet', 'origin', ref);
  }
  const commit = repository.git(
    'commit-tree',
    tree,
    ...(published ? ['-p', published] : []),
    '-m',
    `Screenshots for ${branch}`,
  );
  const named = rows.map(({ caption, before }, index) => ({
    caption,
    before: before ? `${index + 1}-before.png` : null,
    after: `${index + 1}-after.png`,
  }));
  return { commit, ref, rows: named };
}
