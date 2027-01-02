import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { reviewerOnThisComputer } from '../../templates/shared/checks/agents/registered.mjs';
import { provenCommit } from '../../templates/shared/checks/agents/rules-of-copy.mjs';
import { readSetup } from './record.mjs';
export function agentModeChoice(mode, agents, sandbox) {
  if (mode === undefined) return {};
  if (!['local', 'sandbox', 'gatekeeper'].includes(mode)) {
    throw new Error('Choose local, sandbox or gatekeeper with --agent-mode.');
  }
  if (mode !== 'local' && agents.length === 0) {
    throw new Error('Select an agent with --agents before choosing an agent sandbox.');
  }
  if (mode === 'gatekeeper' && !['docker', 'podman'].includes(sandbox)) {
    throw new Error('Gatekeeper requires isolated tests. Choose docker or podman with --sandbox.');
  }
  return { agentMode: mode };
}

export function newAgentMode(mode, agents, sandbox) {
  if (mode !== undefined && mode !== 'gatekeeper') {
    throw new Error(
      'An agent writes code only in a sandbox behind the gatekeeper. Leave out --agent-mode, or choose --agents none to set up the checks without an agent.',
    );
  }
  return mode === undefined && agents.length === 0 ? {} : agentModeChoice('gatekeeper', agents, sandbox);
}

export function demandChecksOnMain(repository) {
  if (repository.tryGit('show', 'origin/main:checks/settings.json') !== null) return;
  throw new Error(
    'Nothing was saved. The gatekeeper compares with main on GitHub, and it has no checks yet. Ask the user: run where --use personal --again or where --use copy --again, or set up the checks with --agents none first, merge them, and run the setup again for the agent.',
  );
}

export const hostRoot = () => join(homedir(), '.noslop', 'private-tasks');

export function binding(repository, consent, commit = null) {
  return {
    project: realpathSync.native(repository.folder),
    agentTrial: 2,
    ...(commit ? { commit } : {}),
    mode: consent.agentMode,
    agents: consent.agents,
    sandbox: consent.sandbox,
  };
}

export const verifiedBinding = (repository, consent, commit) => ({
  ...binding(repository, consent, commit),
  ...reviewerOnThisComputer(repository),
});

export function receiptFor(tried, now) {
  if (!isDeepStrictEqual(tried, now)) {
    throw new Error(
      'The reviewer or the choices changed during the trial, so nothing was verified. Run the step again.',
    );
  }
  return JSON.stringify(tried);
}

export function problemWithMode(repository, setup) {
  const consent = setup.records.consent;
  const proof = setup.records['agent-sandbox'];
  const missing = 'Agent isolation is not verified. Run done agent-sandbox --live --agent-test from the trusted host.';
  if (proof?.state !== 'done' || !/^[0-9a-f-]{36}$/.test(proof.id)) return missing;
  try {
    const file = join(hostRoot(), `verified-${proof.id}.json`);
    const receipt = JSON.parse(readFileSync(file, 'utf8'));
    const expected = verifiedBinding(
      repository,
      consent,
      setup.draft ? provenCommit(setup, repository.commitOf('HEAD')) : null,
    );
    if (!isDeepStrictEqual(receipt, expected)) return missing;
    return null;
  } catch {
    return missing;
  }
}

export function requireVerifiedMode(consent, repository) {
  if (!consent) return;
  agentModeChoice(consent.agentMode, consent.agents, consent.sandbox);
  if (consent.agentMode === undefined || consent.agentMode === 'local') return;
  const problem = problemWithMode(repository, readSetup(repository));
  if (problem) throw new Error(problem);
}
