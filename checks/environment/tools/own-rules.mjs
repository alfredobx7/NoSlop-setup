import { existsSync } from 'node:fs';
import { posix } from 'node:path';
import { readOwnHooks } from '../../hooks/own-hooks.mjs';
import { asObject, parseJsonWithComments } from '../text-files.mjs';
import { detail, failedRow, group, listOf, OFF, ON, PROBLEM, row, UNKNOWN } from '../rows.mjs';
import { parseYamlPages } from '../yaml.mjs';
import { versionForChecks, versionsInProject } from './tool-versions.mjs';
import { whenCommandsRun } from './when-checks-run.mjs';

const RULE_SETTINGS = /^sgconfig\.ya?ml$/;
const RULE_FILE = /\.ya?ml$/;
const BIOME_FILE = /^\.?biome\.jsonc?$/;
const OWN_HOOKS = 'checks/own-hooks.json';
const MOMENTS = {
  'commit-msg': 'Reads the message of every commit',
  branch: 'Reads the name of the branch before a push',
  files: 'Reads the names of the files in every commit',
};

function whyRulesStop(context, title, check) {
  const isInstalled = [versionForChecks(context, check), ...versionsInProject(context, title).installed].some(Boolean);
  return isInstalled ? null : `Does not run, because ${title} is not installed`;
}

const stoppedBy = (reason, rows, state = PROBLEM) =>
  reason
    ? rows.map((found) => (found.state === ON ? { ...found, state, summary: `${reason}. ${found.summary}` } : found))
    : rows;

function ruleRow({ id, severity, message }, file, text) {
  if (typeof id !== 'string' || id === '') {
    return row(file, UNKNOWN, { summary: 'This page found no id in this rule', source: file });
  }
  const isOff = severity === 'off';
  return row(id, isOff ? OFF : ON, {
    summary: `Severity ${severity || 'hint'}. ${message || 'No message'}`,
    source: file,
    details: [detail('Message', message || 'No message'), detail('The whole file', text)],
  });
}

function rulesIn(project, file) {
  try {
    const text = project.read(file);
    return parseYamlPages(text).map((rule) => ruleRow(rule, file, text));
  } catch (error) {
    return [failedRow(file, error)];
  }
}

function astGrepRows(project) {
  return project
    .files()
    .filter((file) => RULE_SETTINGS.test(file))
    .flatMap((settings) => {
      const { ruleDirs } = parseYamlPages(project.read(settings))[0] ?? {};
      if (!Array.isArray(ruleDirs)) {
        return [row(settings, UNKNOWN, { summary: 'This page found no ruleDirs in this file', source: settings })];
      }
      return ruleDirs.flatMap((folder) => {
        const start = `${posix.normalize(folder).replace(/\/$/, '')}/`;
        const files = project.files().filter((file) => file.startsWith(start) && RULE_FILE.test(file));
        return files.length > 0
          ? files.flatMap((file) => rulesIn(project, file))
          : [row(folder, PROBLEM, { summary: `${settings} names this folder, but it has no rules`, source: settings })];
      });
    });
}

function pluginRow(project, settings, plugin) {
  const path = typeof plugin === 'string' ? plugin : asObject(plugin).path;
  if (typeof path !== 'string') {
    return row(settings, UNKNOWN, { summary: 'This page does not understand a plugin in this file', source: settings });
  }
  const file = posix.normalize(path);
  return existsSync(project.pathOf(file))
    ? row(file, ON, {
        summary: 'A rule for Biome',
        source: settings,
        details: project.files().includes(file) ? [detail('The whole file', project.read(file))] : [],
      })
    : row(file, PROBLEM, { summary: `${settings} names this file, but it is not in the project`, source: settings });
}

const biomeRows = (project) =>
  project
    .files()
    .filter((file) => BIOME_FILE.test(file))
    .flatMap((settings) => {
      const { plugins, linter } = asObject(parseJsonWithComments(project.read(settings)));
      const rows = [plugins ?? []].flat().map((plugin) => pluginRow(project, settings, plugin));
      return asObject(linter).enabled === false
        ? stoppedBy(`Does not run, because the linter is turned off in ${settings}`, rows, OFF)
        : rows;
    });

const ownCheckRows = (context) =>
  (context.settings().settings?.ownChecks ?? []).map(({ name, command }) =>
    row(name, ON, {
      summary: `${whenCommandsRun(context)}. ${command}`,
      source: 'checks/settings.json',
      details: [detail('Command', command)],
    }),
  );

const ownHookRows = ({ project, gitHooks }) => {
  const { files } = gitHooks();
  const isConnected = files.some(({ isOurs, problem }) => isOurs && !problem);
  const isUnclear = files.some(({ doubt }) => doubt);
  const stopped = isUnclear
    ? 'This page cannot tell if the git hooks start it'
    : 'It does not run, because the git hooks are off';
  return readOwnHooks(project.repository).map(({ when, message, pattern }) =>
    row(pattern.source, isConnected ? ON : isUnclear ? UNKNOWN : PROBLEM, {
      summary: `${MOMENTS[when]}. ${isConnected ? message : stopped}`,
      source: OWN_HOOKS,
      details: [
        detail('How it is set', listOf([`When: ${when}`, `Stops when it finds: ${pattern.source}`])),
        detail('Message', message),
      ],
    }),
  );
};

export const ownRuleGroups = (context) =>
  [
    group('Rules for ast-grep', 'from the folders in sgconfig.yml', () =>
      stoppedBy(whyRulesStop(context, 'ast-grep', 'ast-grep'), astGrepRows(context.project)),
    ),
    group('Rules for Biome', 'the plugins in the settings of Biome', () =>
      stoppedBy(whyRulesStop(context, 'Biome', 'biome'), biomeRows(context.project)),
    ),
    group('Own checks', 'commands of the project that run in the checks', () => ownCheckRows(context)),
    group('Own rules for git', `from ${OWN_HOOKS}`, () => ownHookRows(context)),
  ].filter(({ rows }) => rows.length > 0);
