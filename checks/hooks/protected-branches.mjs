import { settingsFor } from '../settings-for.mjs';

const ALWAYS = ['main', 'master'];

export function isProtected(repository, branch) {
  return [...ALWAYS, settingsFor(repository, 'fast').base.replace(/^[^/]+\//, '')].includes(branch);
}
