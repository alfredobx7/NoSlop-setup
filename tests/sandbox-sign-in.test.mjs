import assert from 'node:assert/strict';
import test from 'node:test';
import { describe } from '../skills/noslop-setup/scripts/flow/describe.mjs';

const done = { state: 'done' };
const initial = { retell: done, confirm: done };

test('consent explains sign-in scope and the only way for an agent before the choice', () => {
  const text = describe({ path: 'update', records: initial });
  assert.match(text, /only in a sandbox behind the gatekeeper/i);
  assert.match(text, /each new sandbox/i);
  assert.match(text, /other sandboxes/i);
  assert.match(text, /usage/i);
});

for (const agentMode of ['sandbox', 'gatekeeper', 'local']) {
  for (const agent of ['codex', 'claude']) {
    test(`${agentMode} shows only relevant sign-in instructions for ${agent}`, () => {
      const consent = { ...done, agentMode, agents: [agent], hooks: [], sandbox: 'docker' };
      const text = describe({ path: 'update', records: { ...initial, consent, branch: done } });
      if (agentMode === 'local') return assert.doesNotMatch(text, /sbx secret|--wait-for-login/);
      assert.match(text, /--wait-for-login/);
      assert.match(text, /never paste/i);
      assert.equal(text.includes('sbx secret set openai --oauth'), agent === 'codex');
      assert.equal(text.includes('sbx secret set anthropic'), agent === 'claude');
      assert.equal(text.includes('codex login --device-auth'), agent === 'codex');
      assert.equal(text.includes('reviewer separately'), agentMode === 'gatekeeper');
    });
  }
}
