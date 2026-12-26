import { describeFiles } from './git-data.mjs';
import { nameFirst, Stop } from './stop.mjs';

const contentByPath = (files) => new Map(files.map(({ path, mode, sha256 }) => [path, `${mode} ${sha256}`]));

export function compareLockedTests({ repository, lock, tree }) {
  const locked = contentByPath(lock.tests.flatMap(({ files }) => files));
  const present = contentByPath(lock.tests.flatMap(({ path }) => describeFiles(repository, tree, path)));
  const different = [...new Set([...locked.keys(), ...present.keys()])].filter(
    (path) => locked.get(path) !== present.get(path),
  );
  if (different.length > 0) {
    throw new Stop(
      `The commit is stopped: it changes, adds or removes files in the locked tests (${nameFirst(different)}), so they no longer prove what they were written for. Put them back exactly as they were, and change the code instead.`,
    );
  }
}
