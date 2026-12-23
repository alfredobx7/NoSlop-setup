import { join } from 'node:path';
import { CODEX_FILES } from '../../hooks/chosen.mjs';
import { asObject } from '../text-files.mjs';
import { parseToml } from '../toml.mjs';
import { hooksInFile, hooksInMap, readHookFile, readUserFile } from './configured-hooks.mjs';

const homeOf = (project) => process.env.CODEX_HOME ?? join(project.home, '.codex');

function hooksInSettings({ source, value }, stopped) {
  const { state: _trusted, ...map } = asObject(value.hooks);
  return hooksInMap(map, { source, stopped });
}

function whyStopped(strongestFirst) {
  const choices = strongestFirst.map(({ source, value }) => {
    const { hooks, codex_hooks: older } = asObject(value.features);
    return { source, choice: hooks ?? older };
  });
  const found = choices.find(({ choice }) => typeof choice === 'boolean');
  return found?.choice === false ? `hooks are turned off under [features] in ${found.source}` : null;
}

function pluginsIn({ source, value }) {
  const names = Object.entries(asObject(value.plugins))
    .filter(([, plugin]) => asObject(plugin).enabled !== false)
    .map(([name]) => name);
  return names.length > 0
    ? [
        {
          name: 'Plugins of Codex',
          source,
          problem: `This page does not read the hooks of plugins. Turned on here: ${names.join(', ')}`,
        },
      ]
    : [];
}

export function readCodex(project) {
  const shared = readHookFile(project, project.pathOf(...CODEX_FILES));
  const user = readUserFile(project, join(homeOf(project), 'hooks.json'), [shared]);
  const sharedSettings = readHookFile(project, project.pathOf('.codex', 'config.toml'), parseToml);
  const userSettings = readUserFile(project, join(homeOf(project), 'config.toml'), [sharedSettings], parseToml);
  const settings = [sharedSettings, userSettings];
  const stopped = whyStopped(settings);
  const inSettings = settings.map((file) => hooksInSettings(file, stopped));
  const own = [...hooksInFile(shared, stopped), ...inSettings[0]];
  return {
    ownFiles: [shared],
    files: [shared, user],
    own,
    hooks: [...own, ...hooksInFile(user, stopped), ...inSettings[1]],
    unknown: [
      ...settings.filter(({ problem }) => problem).map(({ source, problem }) => ({ source, problem })),
      ...settings.flatMap(pluginsIn),
    ],
  };
}
