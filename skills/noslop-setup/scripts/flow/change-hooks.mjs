import { agentModeChoice } from './agent-mode.mjs';
import { requireChangeable } from './draft.mjs';
import { HOOK_NAMES } from '../../templates/shared/checks/hooks/catalog.mjs';
import { readSettings, SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { AGENT_NAMES, agentsWithOurHooks, hookFiles } from '../agent-hooks.mjs';
import { parse, write } from '../merge.mjs';
import { readTemplate, rulesFile } from '../project-files.mjs';
import { isPersonal, projectHooks, savePersonal, writePersonalHooks } from '../personal-choices.mjs';
import { readToExtend, writeInside } from '../stay-inside.mjs';
import { readChoice, readNames } from './hook-choice.mjs';
import { isFromOlderVersion, readSetup, saveSetup } from './record.mjs';

const namesIn = (text, option, known) => (text === undefined ? [] : readNames(text, option, known));

function changedNames(old, { on, off }) {
  const added = namesIn(on, 'on', HOOK_NAMES);
  const removed = namesIn(off, 'off', HOOK_NAMES);
  if (added.length + removed.length === 0) {
    throw new Error('Say which hooks to change: hooks --off <names> or hooks --on <names>.');
  }
  return HOOK_NAMES.filter((name) => (old.includes(name) || added.includes(name)) && !removed.includes(name));
}

export function filesOfChoice(repository, read, choice) {
  const { tools } = readSettings(read(SETTINGS_FILE));
  const files = [
    {
      file: SETTINGS_FILE,
      change: (before) => write({ ...parse(before, SETTINGS_FILE), hooks: choice.hooks }, before),
    },
    rulesFile({ project: repository.folder, tools, ...choice }),
    ...hookFiles(choice, readTemplate, read),
  ];
  return files
    .map(({ file, change }) => ({ file, text: change(read(file)) }))
    .filter(({ file, text }) => text !== read(file));
}

function changePersonalHooks(repository, { records }, choice) {
  const demanded = projectHooks(repository).filter((name) => !choice.hooks.includes(name));
  if (demanded.length > 0) {
    throw new Error(
      `The project demands these hooks, so a personal choice cannot turn them off: ${demanded.join(', ')}.`,
    );
  }
  if (records['agent-hooks']) writePersonalHooks(repository, { ...records.consent, ...choice });
  savePersonal(repository, { hooks: choice.hooks });
}

function saveChoice(repository, setup, choice, words) {
  const { consent } = setup.records;
  const changed = { ...consent, ...choice, changes: [...(consent.changes ?? []), words] };
  saveSetup(repository, { ...setup, records: { ...setup.records, consent: changed } });
}

export function changeHooks(repository, values) {
  const words = values.answer?.trim();
  if (!words) {
    throw new Error('Give the exact answer of the user with --answer.');
  }
  const read = (file) => readToExtend(repository.folder, file);
  const text = read(SETTINGS_FILE);
  const setup = readSetup(repository);
  const consent = setup && !isFromOlderVersion(setup) ? setup.records.consent : undefined;
  if (text === null && !consent) {
    throw new Error('There are no hooks to change yet. The user chooses them in the step "consent".');
  }
  const hooks = changedNames(text === null || isPersonal(consent) ? consent.hooks : readSettings(text).hooks, values);
  const known = consent?.agents ?? agentsWithOurHooks(read);
  const agents = values.agents ? readNames(values.agents, 'agents', AGENT_NAMES) : known;
  const choice = readChoice({ hooks: hooks.join(',') || 'none', agents: agents.join(',') || 'none' });
  agentModeChoice(consent?.agentMode, choice.agents, consent?.sandbox);
  if (agents.some((name) => !known.includes(name)))
    throw new Error(
      'Run the setup again to add an agent, because an agent writes code only in a sandbox behind the gatekeeper.',
    );
  requireChangeable(repository, setup);
  if (consent?.agentMode && consent.agentMode !== 'local' && agents.join(',') !== consent.agents.join(','))
    throw new Error('Run setup again to verify different agents.');
  if (isPersonal(consent)) {
    changePersonalHooks(repository, setup, choice);
  } else if (text !== null) {
    writeInside(repository.folder, filesOfChoice(repository, read, { ...choice, agentMode: consent?.agentMode }));
  }
  if (consent) {
    saveChoice(repository, setup, choice, words);
  }
  return choice;
}
