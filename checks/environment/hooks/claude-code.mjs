import { isAbsolute, join, relative, resolve } from 'node:path';
import { CLAUDE_FILES } from '../../hooks/chosen.mjs';
import { asObject } from '../text-files.mjs';
import { hooksInFile, hooksInMap, readHookFile, readUserFile } from './configured-hooks.mjs';

const homeOf = (project) => process.env.CLAUDE_CONFIG_DIR ?? join(project.home, '.claude');

const isAt = (project, { scope, projectPath }) =>
  !['project', 'local'].includes(scope) || (projectPath && relative(projectPath, project.folder) === '');

function leadsOut(folder, path) {
  const way = relative(folder, resolve(folder, path));
  return way.startsWith('..') || isAbsolute(way);
}

function whyStopped(strongestFirst) {
  const file = strongestFirst.find(({ value }) => typeof value.disableAllHooks === 'boolean');
  return file?.value.disableAllHooks ? `"disableAllHooks" is true in ${file.source}` : null;
}

function enabledPlugins(strongestFirst) {
  const chosen = Object.assign({}, ...strongestFirst.toReversed().map(({ value }) => asObject(value.enabledPlugins)));
  return Object.keys(chosen).filter((id) => chosen[id]);
}

function declaredHooks(project, folder, declared, stopped, label) {
  return [declared ?? []].flat().map((item) => {
    if (typeof item !== 'string') {
      return { hooks: hooksInMap(item, { source: `${label}, plugin.json`, stopped, plugin: folder }), problem: null };
    }
    if (leadsOut(folder, item)) {
      return { hooks: [], problem: `${item} is outside the plugin, so its hooks do not load` };
    }
    const file = readHookFile(project, resolve(folder, item));
    const problem = file.isThere ? file.problem : `${item} does not exist in the plugin`;
    return { hooks: hooksInMap(file.value.hooks, { source: `${label}, ${item}`, stopped, plugin: folder }), problem };
  });
}

function hooksOfPlugin(project, id, { installPath, version }, stopped) {
  const label = `plugin ${id}${version ? ` ${version}` : ''}`;
  const usual = readHookFile(project, join(installPath, 'hooks', 'hooks.json'));
  const about = readHookFile(project, join(installPath, '.claude-plugin', 'plugin.json'));
  const isUsual = (item) =>
    typeof item === 'string' && resolve(installPath, item) === join(installPath, 'hooks', 'hooks.json');
  const declared = [about.value.hooks ?? []].flat().filter((item) => !isUsual(item));
  const found = [
    {
      hooks: hooksInMap(usual.value.hooks, { source: `${label}, hooks/hooks.json`, stopped, plugin: installPath }),
      problem: usual.problem,
    },
    { hooks: [], problem: about.problem },
    ...declaredHooks(project, installPath, declared, stopped, label),
  ];
  return {
    hooks: found.flatMap(({ hooks }) => hooks),
    problems: found.filter(({ problem }) => problem).map(({ problem }) => ({ source: label, problem })),
  };
}

function readPlugins(project, strongestFirst, stopped) {
  const list = readHookFile(project, join(homeOf(project), 'plugins', 'installed_plugins.json'));
  const installed = asObject(list.value.plugins);
  return enabledPlugins(strongestFirst).map((id) => {
    const places = [installed[id] ?? []].flat().filter((place) => place?.installPath && isAt(project, place));
    const place = places.find(({ scope }) => scope !== 'user') ?? places[0];
    return place
      ? hooksOfPlugin(project, id, place, stopped)
      : {
          hooks: [],
          problems: [
            {
              source: `plugin ${id}`,
              problem: `${list.problem ?? `It is turned on, but it is not in ${list.source}`}, so its hooks are not known`,
            },
          ],
        };
  });
}

export function readClaudeCode(project) {
  const ownFiles = CLAUDE_FILES.map((file) => readHookFile(project, project.pathOf(file)));
  const [shared, local] = ownFiles;
  const user = readUserFile(project, join(homeOf(project), 'settings.json'), ownFiles);
  const stopped = whyStopped([local, shared, user]);
  const plugins = readPlugins(project, [local, shared, user], stopped);
  const own = ownFiles.flatMap((file) => hooksInFile(file, stopped));
  return {
    ownFiles,
    files: [...ownFiles, user],
    own,
    hooks: [...own, ...hooksInFile(user, stopped), ...plugins.flatMap(({ hooks }) => hooks)],
    unknown: plugins.flatMap(({ problems }) => problems),
  };
}
