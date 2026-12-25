import { ownHookNames } from '../../hooks/own-git-hooks.mjs';
import { detail, nothing, OFF, ON, PROBLEM, row, UNKNOWN } from '../rows.mjs';
import { canRun, EVENTS } from './git-hook-files.mjs';

const IN_A_HOOK_FOLDER = /^(\.husky|\.githooks|git-hooks|hooks)\/([^/]+)$/;
const FOLDERS_FOR_HOOKS_ONLY = ['.husky', '.githooks'];
const TURN_ON = 'Run node checks/hooks/turn-on.mjs';
const SETTING = /^hook\.(.*)\.([a-z]+)$/s;
const OLDEST_GIT_WITH_SETTINGS = [2, 54];

const withText = (project, path) => [detail('The whole file', project.read(path))];

const activeRow = ({ name, path, text, isOurs, problem, doubt, summary }, project) =>
  row(name, problem ? PROBLEM : doubt ? UNKNOWN : ON, {
    summary: problem ?? doubt ?? summary ?? (isOurs ? 'From NoSlop' : 'Not from NoSlop'),
    source: project.nameOf(path),
    details: [detail('The whole file', text)],
  });

function ownRow(project, path, wrapper) {
  const name = path.split('/').at(-1);
  if (wrapper?.doubt) {
    return row(name, UNKNOWN, { summary: wrapper.doubt, source: path, details: withText(project, path) });
  }
  const problem = !wrapper?.isOurs
    ? `Git does not run it. ${TURN_ON}`
    : (wrapper.problem ??
      (canRun(project.pathOf(path))
        ? null
        : `It may not be run as a program, so git is stopped. Run chmod +x "${path}"`));
  return row(name, problem ? PROBLEM : ON, {
    summary: problem ?? 'A hook of the project. NoSlop runs it before its own',
    source: path,
    details: withText(project, path),
  });
}

function unusedRow(project, path, folder) {
  const [place, name] = path.split('/');
  return row(name, FOLDERS_FOR_HOOKS_ONLY.includes(place) ? PROBLEM : OFF, {
    summary: `Git does not run this file. It reads its hooks from ${folder}`,
    source: path,
    details: withText(project, path),
  });
}

function hooksInGitSettings(repository) {
  const found = new Map();
  const texts = repository.tryGit('config', '--null', '--get-regexp', '^hook\\.')?.split('\0') ?? [];
  for (const text of texts.filter(Boolean)) {
    const [key, ...value] = text.split('\n');
    const [, name, setting] = SETTING.exec(key) ?? [];
    if (name) {
      const known = found.get(name) ?? { events: [], command: '', isOff: false };
      found.set(name, {
        events: setting === 'event' ? [...known.events, value.join('\n')] : known.events,
        command: setting === 'command' ? value.join('\n') : known.command,
        isOff: setting === 'enabled' ? /^(false|no|off|0)$/i.test(value.join('\n')) : known.isOff,
      });
    }
  }
  return [...found];
}

function stateInGitSettings({ isOff }, git) {
  const [major, minor] = (git?.version ?? '').split('.').map(Number);
  const [oldestMajor, oldestMinor] = OLDEST_GIT_WITH_SETTINGS;
  if (isOff) {
    return [OFF, 'Turned off in the settings of git'];
  }
  if (!Number.isInteger(minor)) {
    return [UNKNOWN, 'The version of git is not known, so this page cannot say if git runs it'];
  }
  return major > oldestMajor || (major === oldestMajor && minor >= oldestMinor)
    ? [ON, 'From the settings of git']
    : [
        PROBLEM,
        `Git ${git.version} does not run it. Hooks in the settings of git need ${OLDEST_GIT_WITH_SETTINGS.join('.')}`,
      ];
}

const settingsRow = ([name, hook], git) => {
  const [state, summary] = stateInGitSettings(hook, git);
  return row(`${hook.events.join(', ') || 'no event'}: ${name}`, state, {
    summary,
    source: `hook.${name} in the settings of git`,
    details: [detail('Command', hook.command)],
  });
};

export function gitHookRows({ project, settings, gitHooks, programs }) {
  const { folder, isThere, files } = gitHooks();
  const { settings: chosen } = settings();
  const own = chosen?.ownHooks ? ownHookNames(project.repository).map((name) => `${chosen.ownHooks}/${name}`) : [];
  const active = files.map(({ path }) => project.nameOf(path));
  const unused = project
    .files()
    .filter((file) => EVENTS.includes(IN_A_HOOK_FOLDER.exec(file)?.[2]) && ![...active, ...own].includes(file));
  const rows = [
    ...files.map((file) => activeRow(file, project)),
    ...own
      .filter((path) => !active.includes(path))
      .map((path) =>
        ownRow(
          project,
          path,
          files.find(({ name }) => name === path.split('/').at(-1)),
        ),
      ),
    ...hooksInGitSettings(project.repository).map((hook) => settingsRow(hook, programs.git)),
    ...unused.map((path) => unusedRow(project, path, folder)),
  ];
  return rows.length > 0
    ? rows
    : [
        nothing(
          'No git hooks',
          `Git reads its hooks from ${folder}, and ${isThere ? 'no hook is there' : 'that folder does not exist'}`,
        ),
      ];
}
