import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { withCopyOf } from '../../templates/shared/checks/code-copy.mjs';
import { outputOf } from '../../templates/shared/checks/results.mjs';
import { readSettings, SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { withCommands } from '../../templates/shared/checks/sandbox/commands.mjs';
import { runTool } from '../../templates/shared/checks/tools.mjs';

const MADE_UP_PASSWORD = ['trial', '4711', 'value'].join('');
const ERRORS = {
  'biome-format': { file: 'noslop-trial.mjs', text: 'export const trial  =  1\n' },
  'ruff-format': { file: 'noslop_trial.py', text: 'trial  =  1\n' },
  biome: { file: 'noslop-trial.mjs', text: 'debugger;\n' },
  'ast-grep': { file: 'noslop-trial.mjs', text: '// a comment\nexport const trial = 1;\n' },
  typescript: { file: 'noslop-trial.ts', text: "export const trial: number = 'text';\n" },
  pyright: { file: 'noslop_trial.py', text: 'trial: int = "text"\n' },
  ruff: { file: 'noslop_trial.py', text: 'missing_trial_name()\n' },
  gitleaks: { file: 'noslop-trial.mjs', text: `export const password = '${MADE_UP_PASSWORD}';\n` },
};
const HOW_TO_GIVE_AN_ERROR = '--error "<name>|<new file that the tool reads>|<text with an error>"';

function readError(text) {
  const [name, file, ...rest] = text.split('|');
  if (!name || !file || rest.length === 0) {
    throw new Error(`Write ${HOW_TO_GIVE_AN_ERROR}.`);
  }
  return [name.trim(), { file: file.trim(), text: `${rest.join('|')}\n` }];
}

const toolTrial = (tool, settings, files) => ({
  name: tool,
  finds: async (copy, file) => {
    const { findings, problem } = await withCommands(settings, { folder: copy, files }, (place) =>
      runTool(tool, copy, { place }),
    );
    if (problem) {
      throw new Error(problem);
    }
    return findings.some((finding) => finding.stops && finding.file === file);
  },
});

const namesFile = (result, file) => outputOf(result).replaceAll('\\', '/').includes(file);

const ownTrial = ({ name, command }, settings, files) => {
  const start = (folder) => withCommands(settings, { folder, files }, (commands) => commands.run(command));
  return {
    name,
    before: start,
    finds: async (copy, file, before) => {
      const after = await start(copy);
      return !after.isTooSlow && after.exitCode !== 0 && (before.exitCode === 0 || namesFile(after, file));
    },
  };
};

function placeIn(copy, file) {
  const path = resolve(copy, file);
  const place = relative(copy, path);
  if (place.startsWith('..') || isAbsolute(place)) {
    throw new Error(`${file} is outside the project. Choose a new file inside it.`);
  }
  if (existsSync(path)) {
    throw new Error(`${file} already exists. Choose a file that is not there.`);
  }
  return { path, place: place.replaceAll('\\', '/') };
}

async function findsError(copy, trial, { file, text }) {
  const { path, place } = placeIn(copy, file);
  const before = await trial.before?.(copy);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  try {
    return await trial.finds(copy, place, before);
  } finally {
    rmSync(path, { force: true });
  }
}

async function missedIn(copy, trials, errors) {
  for (const { name } of trials) {
    placeIn(copy, errors[name].file);
  }
  const missed = [];
  for (const trial of trials) {
    if (!(await findsError(copy, trial, errors[trial.name]))) {
      missed.push(trial.name);
    }
  }
  return missed;
}

export async function tryEveryTool(repository, given = []) {
  const settings = readSettings(repository.read('HEAD', SETTINGS_FILE));
  const { tools, ownChecks, alsoCopy } = settings;
  const files = repository.filesIn('HEAD');
  const errors = { ...ERRORS, ...Object.fromEntries(given.map(readError)) };
  const trials = [
    ...tools.map((tool) => toolTrial(tool, settings, files)),
    ...ownChecks.map((check) => ownTrial(check, settings, files)),
  ];
  const withoutError = trials.filter(({ name }) => !errors[name]).map(({ name }) => name);
  if (withoutError.length > 0) {
    return `Give an error that each of these should stop: ${withoutError.join(', ')}. Write ${HOW_TO_GIVE_AN_ERROR}, once for each. It is tried in a copy, so nothing in the project changes.`;
  }
  const missed = await withCopyOf(repository, 'HEAD', alsoCopy, (copy) => missedIn(copy, trials, errors));
  return missed.length === 0
    ? null
    : `These tools did not stop an error that was made on purpose: ${missed.join(', ')}. Find out why. If the tool does not read the file of the trial, choose another one with ${HOW_TO_GIVE_AN_ERROR}.`;
}
