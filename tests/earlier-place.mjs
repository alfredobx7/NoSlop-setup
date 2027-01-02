import assert from 'node:assert/strict';
import { saveSetup } from '../skills/noslop-setup/scripts/flow/record.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { setupIn } from './setup-in.mjs';

export const copyIn = (output) => output.match(/^Private setup: (.+)$/m)?.[1];

const changeSetup = (folder, more) => saveSetup(new Repository(folder), { ...setupIn(folder), ...more });

function started(flow, ...args) {
  const result = flow(...args);
  assert.equal(result.status, 0, result.output);
  return result;
}

export function startEarlierPlace(flow, folder, use) {
  const words = 'My own words';
  const copy = use === 'both' ? copyIn(started(flow, 'draft').output) : undefined;
  if (copy) changeSetup(copy, { where: { use: 'copy', words } });
  started(flow, 'start');
  changeSetup(folder, { where: { use, words }, ...(copy ? { copy } : {}) });
  return { ...started(flow, 'start'), copy };
}
