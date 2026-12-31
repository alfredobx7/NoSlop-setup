import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { writeWhole } from '../templates/shared/checks/files.mjs';
import { Repository } from '../templates/shared/checks/git.mjs';
import { demandRightChoices, PERSONAL_FILE, personalChoices } from '../templates/shared/checks/personal-settings.mjs';
import { readSettings, SETTINGS_FILE } from '../templates/shared/checks/settings.mjs';
import { hookFiles } from './agent-hooks.mjs';
import { hideFromGit } from './hidden-files.mjs';
import { readTemplate } from './project-files.mjs';
import { sandboxSettings } from './sandbox-choice.mjs';
import { readToExtend, writeInside } from './stay-inside.mjs';

const PROJECT = 'project';
const PERSONAL = 'personal';

export const isPersonal = (consent) => consent?.choices === PERSONAL;

export function readPlace({ choices = PROJECT, reviewer, reserve }, agentMode, isDraft) {
  if (![PROJECT, PERSONAL].includes(choices)) {
    throw new Error('Say where the choices are kept with --choices project or personal.');
  }
  if (choices === PROJECT && reviewer) {
    throw new Error(
      'Here --reviewer belongs to --choices personal. Otherwise the reviewer is named in checks/settings.json.',
    );
  }
  if (reserve && !reviewer) {
    throw new Error('--reserve takes over when the reviewer gives no answer. Name both, with --choices personal.');
  }
  if (choices === PERSONAL && isDraft) {
    throw new Error('A private copy is already only on this computer. Leave out --choices.');
  }
  if (choices === PERSONAL && agentMode === 'gatekeeper' && !reviewer) {
    throw new Error('A personal gatekeeper needs a separate reviewer. Name its sandbox with --reviewer <sandbox>.');
  }
  return choices === PERSONAL ? { choices } : {};
}

function demandClearPlace(repository, given) {
  if (given === undefined && personalChoices(repository).hooks) {
    throw new Error(
      'This computer already has personal hooks for this project. Ask the user where the choices belong, and add --choices personal or --choices project.',
    );
  }
}

export function choicesFor(repository, { where, draft }, given) {
  if (draft) return given;
  if (!where) {
    demandClearPlace(repository, given);
    return given;
  }
  const decided = where.use === 'shared' ? PROJECT : PERSONAL;
  if (given && given !== decided) {
    throw new Error(
      `The user chose the place ${where.use}, so --choices is ${decided}. To change the place, ask and run where --use <place> --again.`,
    );
  }
  return decided;
}

export function projectHooks(repository) {
  const text = readToExtend(repository.folder, SETTINGS_FILE);
  return text === null ? [] : readSettings(text).hooks;
}

export function savePersonal(repository, changes) {
  const next = JSON.parse(JSON.stringify({ ...personalChoices(repository), ...changes }));
  demandRightChoices(next);
  writeWhole(join(repository.commonFolder, PERSONAL_FILE), `${JSON.stringify(next, null, 2)}\n`);
}

export function savePersonalSandbox(repository, sandbox, options, old = undefined) {
  const next = sandboxSettings(repository.folder, sandbox, options, old ?? null);
  savePersonal(repository, { sandbox: next ?? undefined });
  return next;
}

export const named = (sandbox, old) => (old?.sandbox === sandbox ? old : { sandbox });

const reviewersNamed = ({ reviewer, reserve }, old) => ({
  ...named(reviewer, old),
  reserve: reserve && named(reserve, old?.reserve),
});

export function saveConsent(repository, { hooks, sandbox }, names) {
  const { sandbox: own, gatekeeper } = personalChoices(repository);
  savePersonal(repository, {
    hooks,
    sandbox: sandboxSettings(repository.folder, sandbox, {}, own ?? null) ?? undefined,
    ...(names.reviewer ? { gatekeeper: { reviewer: reviewersNamed(names, gatekeeper?.reviewer) } } : {}),
  });
  return own ? { ownSandbox: true } : {};
}

const isInGit = (repository, file) => repository.tryGit('ls-files', '--error-unmatch', '--', file) !== null;

export function agentHookFiles(repository, consent) {
  const files = hookFiles(consent, readTemplate, (file) => readToExtend(repository.folder, file));
  if (!isPersonal(consent)) return files;
  const shared = files.filter(({ file, isChosen }) => isChosen && isInGit(repository, file)).map(({ file }) => file);
  if (shared.length > 0) {
    throw new Error(
      `Nothing was changed: ${shared.join(' and ')} is in git, so everyone in the project shares it, and a personal choice never changes it. Ask the user to take it out of git, or to keep the choices in the project.`,
    );
  }
  return files.filter(({ file }) => !isInGit(repository, file));
}

export function writePersonalHooks(repository, consent) {
  const files = agentHookFiles(repository, consent).map(({ file, change }) => ({
    file,
    text: change(readToExtend(repository.folder, file)),
  }));
  hideFromGit(
    repository,
    files.map(({ file }) => file),
  );
  writeInside(repository.folder, files);
}

export function forTheProject(options) {
  if (!isPersonal(options)) return options;
  const isThere = existsSync(join(options.project, SETTINGS_FILE));
  return {
    ...options,
    sandbox: undefined,
    hooks: isThere ? undefined : [],
    ruleHooks: projectHooks(new Repository(options.project)),
  };
}
