import { agentModeChoice } from './agent-mode.mjs';
import { requireChangeable } from './draft.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readSettings, SETTINGS_FILE } from '../../templates/shared/checks/settings.mjs';
import { personalChoices } from '../../templates/shared/checks/personal-settings.mjs';
import { isPersonal, savePersonalSandbox } from '../personal-choices.mjs';
import { parse, write } from '../merge.mjs';
import { readSandbox, sandboxSettings } from '../sandbox-choice.mjs';
import { writeInside } from '../stay-inside.mjs';
import { readSetup, saveSetup } from './record.mjs';

function recordChange(repository, { sandbox, words, isSame }) {
  const saved = readSetup(repository);
  if (!saved?.records.consent) {
    return;
  }
  const { consent, sandbox: proof, ...others } = saved.records;
  const changed = { ...consent, sandbox, changes: [...(consent.changes ?? []), words] };
  const records = { ...others, consent: changed, ...(isSame && proof ? { sandbox: proof } : {}) };
  saveSetup(repository, { ...saved, records });
}

export function changeSandbox(repository, { use, answer, image, setup, install }) {
  const sandbox = readSandbox(use);
  const words = answer?.trim();
  if (!words) {
    throw new Error('Give the exact answer of the user with --answer.');
  }
  const saved = readSetup(repository);
  const consent = saved?.records.consent;
  agentModeChoice(consent?.agentMode, consent?.agents, sandbox);
  requireChangeable(repository, saved);
  if (consent?.agentMode && consent.agentMode !== 'local' && sandbox !== consent.sandbox)
    throw new Error('Run setup again to verify different test isolation.');
  const path = join(repository.folder, SETTINGS_FILE);
  if (!existsSync(path)) {
    throw new Error('There are no checks yet. The user chooses the sandbox in the step "consent".');
  }
  if (isPersonal(consent)) {
    const given = { image, setup, install };
    const { sandbox: chosen } = personalChoices(repository);
    const isSame = isDeepStrictEqual(savePersonalSandbox(repository, sandbox, given, chosen), chosen ?? null);
    recordChange(repository, { sandbox, words, isSame });
    return sandbox;
  }
  const before = readFileSync(path, 'utf8');
  const old = parse(before, SETTINGS_FILE);
  const next = sandboxSettings(repository.folder, sandbox, { image, setup, install }, old.sandbox);
  const text = write({ ...old, sandbox: next }, before);
  readSettings(text);
  writeInside(repository.folder, [{ file: SETTINGS_FILE, text }]);
  recordChange(repository, { sandbox, words, isSame: isDeepStrictEqual(next, old.sandbox) });
  return sandbox;
}
