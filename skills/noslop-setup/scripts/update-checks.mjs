import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Repository } from '../templates/shared/checks/git.mjs';
import { readSettings } from '../templates/shared/checks/settings.mjs';
import { dashboardNote } from './agent-hooks.mjs';
import { toolsFor } from './chosen-tools.mjs';
import { demandLock, keepGuardsOutOfGit } from './early-lock/early-lock.mjs';
import { readConsent } from './consent.mjs';
import { readSetup } from './flow/record.mjs';
import { hideFromGit } from './hidden-files.mjs';
import { parse, write } from './merge.mjs';
import { agentHookFiles, isPersonal } from './personal-choices.mjs';
import { KINDS } from './programs.mjs';
import { newestVersions, rulesFile } from './project-files.mjs';
import { checkPlaces, readToExtend, writeInside } from './stay-inside.mjs';
import { CHECKS, filesInChecks, olderChecks } from './update/check-files.mjs';
import { describeList, hasYours } from './update/describe-list.mjs';
import { applyChoice, isUpToDate, KEEP, lookAt, REPLACE } from './update/installed-files.mjs';

const TOOLS = 'checks/tools.json';
const SETTINGS = 'checks/settings.json';

function newer(one, two) {
  const [a, b] = [one, two].map((version) => version.split('.').map(Number));
  const place = a.findIndex((part, index) => part !== (b[index] ?? 0));
  return place === -1 || a[place] < (b[place] ?? 0) ? two : one;
}

function newVersions(text) {
  const listed = JSON.parse(text);
  const newest = newestVersions();
  const update = (kind) =>
    Object.fromEntries(
      Object.entries(listed[kind] ?? {}).map(([name, version]) => [
        name,
        newer(version, newest[kind][name] ?? version),
      ]),
    );
  return `${JSON.stringify(Object.fromEntries(Object.keys(listed).map((kind) => [kind, update(kind)])), null, 2)}\n`;
}

function planUpdate(project) {
  const read = (file) => readToExtend(project, file);
  if (read(SETTINGS) === null) {
    throw new Error(`${project} does not have the NoSlop checks. Add them with add-checks.mjs.`);
  }
  const tools = read(TOOLS);
  const consent = readConsent(project);
  const chosenTools = JSON.parse(read(SETTINGS)).tools ?? toolsFor(KINDS);
  const settings = {
    file: SETTINGS,
    text: write(
      { ...parse(read(SETTINGS), SETTINGS), ...(isPersonal(consent) ? {} : { hooks: consent.hooks }) },
      read(SETTINGS),
    ),
  };
  const repository = new Repository(project);
  const writesHooks = !isPersonal(consent) || Boolean(readSetup(repository).records['agent-hooks']);
  const hooks = (writesHooks ? agentHookFiles(repository, consent) : []).map(({ file, change }) => ({
    file,
    text: change(read(file)),
  }));
  const rules = rulesFile({
    project,
    tools: chosenTools,
    ...consent,
    ...(isPersonal(consent) ? { hooks: readSettings(read(SETTINGS)).hooks } : {}),
  });
  const extended = [
    { file: rules.file, text: rules.change(read(rules.file)) },
    settings,
    ...hooks,
    ...(tools === null ? [] : [{ file: TOOLS, text: newVersions(tools) }]),
  ].filter(({ file, text }) => read(file)?.replaceAll('\r\n', '\n') !== text.replaceAll('\r\n', '\n'));
  const next = filesInChecks((file) => existsSync(join(project, file)), chosenTools);
  const personal = isPersonal(consent) ? hooks.map(({ file }) => file) : [];
  return { consent, extended, personal, look: lookAt({ project, folder: CHECKS, next, older: olderChecks() }) };
}

function showPlan({ extended, look }) {
  const lines = extended.map(({ file }) => file).join(', ');
  return [
    ...(isUpToDate(look, KEEP) ? [] : [describeList(look)]),
    ...(extended.length === 0 ? [] : [`Only our own lines change in: ${lines}`]),
    '',
    'Nothing was changed. Show the user this list and ask. Then run this again with the answer:',
    ...(hasYours([look])
      ? [
          '  --keep      keep the files that the user changed, and update everything else',
          '  --replace   replace them too, and save a copy of them in .checks/updates',
        ]
      : ['  --keep      update']),
  ].join('\n');
}

function showResult({ consent, extended }, choice, copies) {
  const saved =
    choice === REPLACE ? "The user's own versions are in" : 'Our new versions of the files that the user kept are in';
  return [
    `Updated ${CHECKS}/${extended.map(({ file }) => `, ${file}`).join('')}. The settings, the hooks and the rules of the project are the same as before.`,
    ...(copies ? [`${saved} ${copies}`] : []),
    'git diff shows every change. A file that the user kept can be too old for the others: node checks/check.mjs tells.',
    dashboardNote(consent),
    ...(extended.some(({ file }) => file === TOOLS)
      ? ['The tools have new versions: run node checks/install-tools.mjs.']
      : []),
  ].join('\n');
}

function update(project, choice) {
  const plan = planUpdate(project);
  if (isUpToDate(plan.look, choice ?? KEEP) && plan.extended.length === 0) {
    if (!plan.look.hasList) {
      applyChoice([plan.look], KEEP);
    }
    return 'The checks are already up to date.';
  }
  if (choice === null) {
    return showPlan(plan);
  }
  checkPlaces(
    project,
    plan.extended.map(({ file }) => file),
  );
  if (plan.personal.length > 0) hideFromGit(new Repository(project), plan.personal);
  const copies = applyChoice([plan.look], choice);
  writeInside(project, plan.extended);
  return showResult(plan, choice, copies);
}

const hasOldSecretSettings = (project) => {
  const file = join(project, 'gitleaks.toml');
  return existsSync(file) && !readFileSync(file, 'utf8').includes('noslop-files');
};

try {
  const { values } = parseArgs({
    options: {
      project: { type: 'string', default: '.' },
      keep: { type: 'boolean' },
      replace: { type: 'boolean' },
    },
  });
  if (values.keep && values.replace) {
    throw new Error('Use only one of --keep and --replace.');
  }
  const project = resolve(values.project);
  const answer = values.keep ? KEEP : null;
  const choice = values.replace ? REPLACE : answer;
  if (choice !== null) demandLock(new Repository(project));
  console.log(update(project, choice));
  if (choice !== null) keepGuardsOutOfGit(new Repository(project));
  if (hasOldSecretSettings(project)) {
    console.log(
      "\ngitleaks.toml is the user's file and was not changed. It misses the [[allowlists]] block for noslop-files.json, so gitleaks can report a checksum in that file as a secret. Show the user the block in templates/shared/gitleaks.toml, and add it after a yes.",
    );
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
