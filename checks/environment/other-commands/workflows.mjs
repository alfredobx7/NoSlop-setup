import { firstLine, objectIn, objectsIn, textIn } from './shapes.mjs';
import { parseYaml } from './yaml-tree.mjs';

export const readWorkflow = (text, file) =>
  Object.values(objectIn(objectIn(parseYaml(text)).jobs))
    .flatMap((job) => objectsIn(objectIn(job).steps))
    .filter((step) => 'run' in step)
    .map(({ name, run }) => ({
      name: textIn(name ?? firstLine(textIn(run))),
      command: textIn(run),
      when: `Runs on GitHub, in ${file}`,
    }));
