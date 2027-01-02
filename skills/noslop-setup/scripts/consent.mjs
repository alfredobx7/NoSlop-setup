import { requireChangeable } from './flow/draft.mjs';
import { Repository } from '../templates/shared/checks/git.mjs';
import { readSetup } from './flow/record.mjs';
import { isSandboxesFirst } from './flow/steps.mjs';

const NO_CONSENT =
  'Nothing was changed, because the user has not said yes yet. Follow the steps: node flow.mjs start. The step "consent" saves the answer.';

const NO_SANDBOXES =
  'Nothing was changed, because the sandboxes come first. Run flow.mjs status, and go on until the step "sandboxes" is done.';

export function readConsentOr(whenMissing, project) {
  try {
    return readConsent(project);
  } catch {
    return whenMissing;
  }
}

export function readConsent(project) {
  const repository = new Repository(project);
  const setup = readSetup(repository);
  const consent = setup?.records.consent;
  if (consent?.state !== 'done' || !consent.hooks || !consent.agents) {
    throw new Error(NO_CONSENT);
  }
  requireChangeable(repository, setup);
  if (isSandboxesFirst(setup) && consent.agentMode && !setup.records.sandboxes) throw new Error(NO_SANDBOXES);
  return {
    hooks: consent.hooks,
    agents: consent.agents,
    sandbox: consent.sandbox,
    agentMode: consent.agentMode,
    choices: consent.choices,
  };
}
