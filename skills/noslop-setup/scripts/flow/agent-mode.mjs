import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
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

export function problemWithMode(repository, setup) {
  const consent = setup.records.consent;
  const proof = setup.records['agent-sandbox'];
  const missing = 'Agent isolation is not verified. Run done agent-sandbox --live --agent-test from the trusted host.';
  if (proof?.state !== 'done' || !/^[0-9a-f-]{36}$/.test(proof.id)) return missing;
  try {
    const file = join(hostRoot(), `verified-${proof.id}.json`);
    const receipt = JSON.parse(readFileSync(file, 'utf8'));
    if (!isDeepStrictEqual(receipt, binding(repository, consent, setup.draft ? repository.commitOf('HEAD') : null)))
      return missing;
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
