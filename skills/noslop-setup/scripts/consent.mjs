import { verifyDraft } from './flow/draft.mjs';
import { nextStep } from './flow/steps.mjs';
import { requireVerifiedMode } from './flow/agent-mode.mjs';
import { Repository } from '../templates/shared/checks/git.mjs';
import { readSetup } from './flow/record.mjs';

const NO_CONSENT =
  'Nothing was changed, because the user has not said yes yet. Follow the steps: node flow.mjs start. The step "consent" saves the answer.';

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
  if (setup.draft && nextStep(setup) === 'checks') verifyDraft(repository, setup);
  else requireVerifiedMode(consent, repository);
  return { hooks: consent.hooks, agents: consent.agents, sandbox: consent.sandbox, agentMode: consent.agentMode };
}
