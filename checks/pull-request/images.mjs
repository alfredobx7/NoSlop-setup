import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { SettingsError } from '../settings.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const isPicture = (path) => existsSync(path) && readFileSync(path).subarray(0, PNG.length).equals(PNG);

const VIDEO = /\.(mp4|webm|mov|gif)$/i;
const LARGEST_VIDEO = 25 * 1024 * 1024;

export function readVideo(text) {
  const [caption, file, ...rest] = text.split('|').map((part) => part.trim());
  if (!caption || !file || rest.length > 0 || !VIDEO.test(file)) {
    throw new SettingsError('Write --video "<what to look at> | <file.mp4, .webm, .mov or .gif>".');
  }
  const path = resolve(file);
  const size = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
  if (size === 0 || size > LARGEST_VIDEO) {
    throw new SettingsError(`${path} is missing, empty or larger than 25 MB. Record a short video of only the change.`);
  }
  return { caption, path, type: VIDEO.exec(file)[1].toLowerCase() };
}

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

export function saveImages(repository, branch, rows, videos = []) {
  const ref = `refs/noslop/screenshots/${branch}`;
  const namedVideos = videos.map(({ caption, path, type }, index) => ({
    caption,
    path,
    name: `${index + 1}-video.${type}`,
  }));
  const entries = [
    ...rows.flatMap(({ before, after }, index) => [
      [before, `${index + 1}-before.png`],
      [after, `${index + 1}-after.png`],
    ]),
    ...namedVideos.map(({ path, name }) => [path, name]),
  ].filter(([path]) => path);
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
  return { commit, ref, rows: named, videos: namedVideos.map(({ caption, name }) => ({ caption, name })) };
}
