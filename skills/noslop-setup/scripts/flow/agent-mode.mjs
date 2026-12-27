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

export function requireVerifiedMode(consent) {
  if (!consent) return;
  agentModeChoice(consent.agentMode, consent.agents, consent.sandbox);
  if (consent.agentMode !== undefined && consent.agentMode !== 'local') {
    throw new Error('Agent isolation is not verified. This version cannot activate protected execution.');
  }
}
