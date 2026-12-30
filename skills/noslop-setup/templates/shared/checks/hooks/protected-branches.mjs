import { settingsFor } from '../settings-for.mjs';

const ALWAYS = ['main', 'master'];

export function isProtected(repository, branch) {
  const base = settingsFor(repository, 'fast').base.replace(/^[^/]+\//, '');
  return [...ALWAYS, base.toLowerCase()].includes(branch.toLowerCase());
}
