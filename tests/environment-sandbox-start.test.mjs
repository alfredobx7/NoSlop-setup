import assert from 'node:assert/strict';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { askKinds } from '../skills/noslop-setup/templates/shared/checks/environment/sandbox/running/ask-kind.mjs';
import { useVariables } from './environment-dashboard.mjs';
import { createProject } from './temporary-project.mjs';

test('a program that cannot start says why', async (t) => {
  const home = createProject(t, { broken: '\0\0 not a program' });
  chmodSync(join(home.folder, 'broken'), 0o644);
  useVariables(t, { HOME: home.folder, USERPROFILE: home.folder });
  const kind = { command: 'noslop-broken-program', args: [], placeInHome: 'broken', read: () => [] };
  const [{ problem }] = await askKinds({ isAround: () => false }, [kind]);
  assert.match(problem, /did not start: .*(EACCES|UNKNOWN|ENOEXEC|ENOENT)/);
});
