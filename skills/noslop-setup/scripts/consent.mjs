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
  const consent = readSetup(new Repository(project))?.records.consent;
  if (consent?.state !== 'done' || !consent.hooks || !consent.agents) {
    throw new Error(NO_CONSENT);
  }
  requireVerifiedMode(consent);
  return { hooks: consent.hooks, agents: consent.agents, sandbox: consent.sandbox };
}
