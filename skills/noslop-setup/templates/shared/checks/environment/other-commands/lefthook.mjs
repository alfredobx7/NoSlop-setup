import { isObject } from '../text-files.mjs';
import { firstLine, listIn, objectIn, textIn } from './shapes.mjs';
import { parseYaml } from './yaml-tree.mjs';

const scriptCommand = (name, script) => [objectIn(script).runner, name].filter(Boolean).join(' ');

function commandsOfJob(job) {
  const { name, run, script, group } = objectIn(job);
  if (group) {
    return listIn(objectIn(group).jobs).flatMap(commandsOfJob);
  }
  const command = script ? scriptCommand(textIn(script), job) : textIn(run);
  return [{ name: textIn(name ?? script ?? firstLine(command)), command }];
}

const commandsOfHook = ({ commands, scripts, jobs }) => [
  ...Object.entries(objectIn(commands)).map(([name, command]) => ({ name, command: textIn(objectIn(command).run) })),
  ...Object.entries(objectIn(scripts)).map(([name, script]) => ({ name, command: scriptCommand(name, script) })),
  ...listIn(jobs).flatMap(commandsOfJob),
];

export const readLefthook = (text) =>
  Object.entries(objectIn(parseYaml(text)))
    .filter(([, hook]) => isObject(hook))
    .flatMap(([hook, settings]) =>
      commandsOfHook(settings).map((command) => ({ ...command, when: `Runs at ${hook}` })),
    );
