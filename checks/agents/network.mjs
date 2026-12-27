import { Stop } from './stop.mjs';

export const blockedHosts = 'github.com,**.github.com,**.githubusercontent.com';
const TARGETS = ['github.com:443', 'github.com:22', 'api.github.com:443', 'ssh.github.com:443'];

export async function proveNetwork(execute, name) {
  for (const target of TARGETS) {
    const args = ['policy', 'check', 'network', '--json', '--sandbox', name, target];
    const result = await execute(args, { mostSeconds: 30 });
    if (![0, 1].includes(result.exitCode) || result.isTooSlow || result.startError)
      throw new Stop('Cannot read the network policy.');
    const answer = JSON.parse(result.stdout);
    if (
      answer.type !== 'network' ||
      answer.action !== 'net:connect:tcp' ||
      answer.target !== target ||
      answer.context !== `sandbox:${name}` ||
      answer.allowed !== false ||
      answer.deny_kind !== 'explicit'
    )
      throw new Stop(`The sandbox must explicitly block ${target}.`);
  }
}
