import { listIn, objectIn, objectsIn, textIn } from './shapes.mjs';
import { parseYaml } from './yaml-tree.mjs';

const firstFilled = (...lists) => lists.map(listIn).find(({ length }) => length > 0);

export function readPreCommit(text) {
  const { repos, default_stages: usual } = objectIn(parseYaml(text));
  return objectsIn(repos).flatMap(({ repo, hooks }) =>
    objectsIn(hooks).map(({ id, entry, stages }) => ({
      name: textIn(id),
      command: textIn(entry ?? id),
      repository: textIn(repo),
      when: `Runs at ${firstFilled(stages, usual, ['pre-commit']).map(textIn).join(', ')}`,
    })),
  );
}
