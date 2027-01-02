import assert from 'node:assert/strict';
import test from 'node:test';
import { answerOf, lastStepsOf } from '../skills/noslop-setup/templates/shared/checks/agents/agent-steps.mjs';

const said = (...content) => JSON.stringify({ type: 'assistant', message: { content } });
const used = (name, input) => ({ type: 'tool_use', name, input });
const STORY = [
  JSON.stringify({ type: 'system', subtype: 'init' }),
  said({ type: 'text', text: 'I read the code.' }, used('Read', { file_path: '/work/src/sum.js' })),
  said(used('Bash', { command: 'node --test' })),
  JSON.stringify({ type: 'result', result: 'The sum is added.' }),
].join('\n');

test('the last steps show what the agent said and ran, in order', () => {
  assert.deepEqual(lastStepsOf('claude', { stdout: STORY, stderr: '' }), [
    'I read the code.',
    'Read: /work/src/sum.js',
    'Bash: node --test',
  ]);
});

test('only the last steps are kept, and a long one is made shorter', () => {
  const many = Array.from({ length: 50 }, (_, step) =>
    said(used('Bash', { command: `step ${step} ${'x'.repeat(900)}` })),
  );
  const steps = lastStepsOf('claude', { stdout: many.join('\n'), stderr: '' });
  assert.equal(steps.length, 15);
  assert.match(steps.at(-1), /^Bash: step 49 /);
  assert.ok(steps.every((step) => step.length <= 200));
});

test('a line that was cut off by the time limit does not hide the steps before it', () => {
  const cut = `${STORY}\n{"type":"assist`;
  assert.equal(lastStepsOf('claude', { stdout: cut, stderr: '' }).at(-1), 'Bash: node --test');
});

test('a tool with other input, and content that is not understood, do not break the story', () => {
  const stdout = [said(used('Other', { a: 1 })), said(null, { type: 'text' }), 'null', '[]', '{"type":"assistant"}'];
  assert.deepEqual(lastStepsOf('claude', { stdout: stdout.join('\n'), stderr: '' }), ['Other']);
});

test('Codex writes its steps as plain text', () => {
  assert.deepEqual(lastStepsOf('codex', { stdout: '', stderr: 'exec\n\nnode --test\n' }), ['exec', 'node --test']);
});

test('the answer of a finished agent is its last words, and plain text stays as it is', () => {
  assert.equal(answerOf('claude', { stdout: STORY }), 'The sum is added.');
  assert.equal(answerOf('claude', { stdout: 'Plain' }), 'Plain');
  assert.equal(answerOf('codex', { stdout: 'Done' }), 'Done');
});

test('a password is hidden before a long step is made shorter', () => {
  const command = `${'x'.repeat(165)} git clone https://user:SuperSecretPassword@example.test/a`;
  for (const [agent, result] of [
    ['claude', { stdout: said(used('Bash', { command })), stderr: '' }],
    ['codex', { stdout: '', stderr: command }],
  ]) {
    assert.doesNotMatch(lastStepsOf(agent, result).join('\n'), /Super/);
  }
});

test('a step has no characters that can change what the terminal shows', () => {
  const [step] = lastStepsOf('codex', { stdout: '', stderr: 'one\u202Etwo\u001b[31m three' });
  assert.equal(step, 'one two three');
});
