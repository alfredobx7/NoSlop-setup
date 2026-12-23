import { AGENT_FOLDERS, SETTINGS_FILE } from '../../settings.mjs';
import { findTools } from './find-tools.mjs';
import { CHECKS, settingsFilesOf } from './tool-versions.mjs';

const commandsIn = ({ tests, build, ownChecks }) =>
  [tests.all, tests.file.join(' '), build, ...ownChecks.map(({ command }) => command)].filter(Boolean).join('\n');

function fromSettings(check, files) {
  const settings = settingsFilesOf(check, files);
  return { name: CHECKS[check].title, check, tool: {}, settings, commands: [], places: [SETTINGS_FILE, ...settings] };
}

function readIfPossible(project, file, unread) {
  try {
    return project.read(file);
  } catch {
    unread.add(file);
    return '';
  }
}

function withChecks(area, chosen, files) {
  const checks = chosen.filter((name) => CHECKS[name].areas.includes(area.name));
  const checkOf = (tool) => checks.find((name) => CHECKS[name].title === tool.name) ?? null;
  const found = area.found.map((tool) => ({ ...tool, check: checkOf(tool) }));
  const others = checks.filter((name) => !found.some(({ check }) => check === name));
  return { ...area, found: [...found, ...others.map((name) => fromSettings(name, files))] };
}

export function readAreas(project, { settings }) {
  const files = project.files().filter((file) => !AGENT_FOLDERS.test(file));
  const commands = settings ? [{ file: SETTINGS_FILE, text: commandsIn(settings) }] : [];
  const chosen = settings?.tools ?? [];
  const unread = new Set();
  const areas = findTools(files, (file) => readIfPossible(project, file, unread), commands).map((area) =>
    withChecks(area, chosen, files),
  );
  const shown = areas.flatMap(({ found }) => found.map(({ check }) => check));
  const withoutArea = chosen.filter((name) => !shown.includes(name)).map((name) => fromSettings(name, files));
  return { areas, withoutArea, unread: [...unread] };
}
