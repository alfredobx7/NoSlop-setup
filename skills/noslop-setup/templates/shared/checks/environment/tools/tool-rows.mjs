import { SETTINGS_FILE } from '../../settings.mjs';
import { detail, group, groupsOf, listOf, nothing, OFF, ON, PROBLEM, row, UNKNOWN } from '../rows.mjs';
import { fitOf, OTHER } from '../packages/versions.mjs';
import { settingsTexts, turnedOffIn } from './tool-settings.mjs';
import { versionForChecks, versionsInProject } from './tool-versions.mjs';
import { whenCommandsRun, whenToolsRun } from './when-checks-run.mjs';

export const SHOWN_ELSEWHERE = ['Git hooks', 'Checks on a server', 'Alerts about unsafe packages'];

const unique = (values) => [...new Set(values.filter(Boolean))];

function whenItRuns(context, { check, commands, tool, places }) {
  if (check) {
    return whenToolsRun(context, check);
  }
  if (commands.includes(SETTINGS_FILE)) {
    return whenCommandsRun(context);
  }
  if (commands.length > 0) {
    return `Its command is in ${commands.join(', ')}`;
  }
  return tool.command ? 'No script that this page reads starts it' : `Found in ${places[0]}`;
}

function installedFor(context, { name, check }) {
  const inProject = versionsInProject(context, name);
  return check ? { ...inProject, installed: [versionForChecks(context, check)].filter(Boolean) } : inProject;
}

function stateOf({ check, tool }, { entries, installed }) {
  const missing = entries.find((entry) => !entry.installed && entry.isNeeded);
  if (installed.length === 0 && check) {
    return [PROBLEM, `Chosen in ${SETTINGS_FILE}, but not installed`];
  }
  if (installed.length === 0 && missing) {
    return [PROBLEM, `Not installed, but ${missing.file} asks for it`];
  }
  const problem = installed.find((item) => item.problem)?.problem;
  if (problem) {
    return [UNKNOWN, problem];
  }
  const other = entries.find((entry) => fitOf(entry) === OTHER && !entry.marker);
  if (other) {
    return [PROBLEM, `Version ${other.installed.version} is installed, but ${other.file} asks for ${other.wanted}`];
  }
  const hasVersion = tool.packages || tool.command;
  return installed.length > 0 || !hasVersion ? [ON, ''] : [UNKNOWN, 'This page could not find its version'];
}

function stateInArea(context, area, tool, versions) {
  const off = turnedOffIn(context.project, tool.name, area.name);
  return off ? [tool.check ? PROBLEM : OFF, off] : stateOf(tool, versions);
}

function toolRow(context, area, tool) {
  const { project } = context;
  const versions = installedFor(context, tool);
  const [state, reason] = stateInArea(context, area, tool, versions);
  const wanted = unique(versions.entries.map((entry) => entry.wanted));
  const places = unique(
    versions.installed.map(({ version, path }) => version && `${version} in ${project.nameOf(path)}`),
  );
  return row(tool.name, state, {
    version: unique(versions.installed.map(({ version }) => version)).join(', ') || null,
    summary: [reason, whenItRuns(context, tool), wanted.length > 0 && `Wants ${wanted.join(', ')}`]
      .filter(Boolean)
      .join('. '),
    source: tool.places[0],
    details: [
      detail('Found in', listOf(tool.places)),
      ...(places.length > 0 ? [detail('Installed', listOf(places))] : []),
      ...settingsTexts(project, tool),
    ],
  });
}

const rowsOf = (context, area) =>
  area.found.flatMap((tool) => group(tool.name, '', () => [toolRow(context, area, tool)]).rows);

export const areaGroups = (context, names) =>
  groupsOf(names.join(', '), () =>
    context
      .tools()
      .areas.filter(({ name, found }) => names.includes(name) && found.length > 0)
      .map((area) => group(area.name, '', () => rowsOf(context, area))),
  );

export function codeToolGroups(context) {
  return groupsOf('Tools', () => {
    const { areas, withoutArea, unread } = context.tools();
    const broken = [...context.node(), ...context.python()].filter(({ problem }) => problem).map(({ file }) => file);
    const notRead = unique([...unread, ...broken]);
    const own = areas.filter(({ name }) => !SHOWN_ELSEWHERE.includes(name));
    return [
      ...areaGroups(
        context,
        own.map(({ name }) => name),
      ),
      group(`Also in ${SETTINGS_FILE}`, 'the project has no code for them yet', () =>
        rowsOf(context, { name: '', found: withoutArea }),
      ),
      group('No tool found', 'there is code for them in the project', () =>
        own
          .filter(({ found }) => found.length === 0)
          .map(({ name }) =>
            notRead.length > 0
              ? row(name, UNKNOWN, { summary: `Not known, because ${notRead.join(', ')} could not be read` })
              : nothing(name, 'No tool found'),
          ),
      ),
    ].filter(({ rows }) => rows.length > 0);
  });
}
