import assert from 'node:assert/strict';
import test from 'node:test';
import { addChecks, createAgreedProject, flow } from './walk-the-flow.mjs';

const FILES = { '.agents/skills/poteto-mode/SKILL.md': '# Poteto mode\n' };
const before = (tool, input) => ({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input });
const command = (text) => before('Bash', { command: text });

function createWith(t, choice) {
  const project = createAgreedProject(t, FILES, choice);
  addChecks(project);
  return project;
}

test('stops the agent from going around the git hooks', (t) => {
  const project = createWith(t, { hooks: 'no-bypass', agents: 'all' });
  const goesAround = [
    'git commit --no-verify -m "Fix"',
    'git commit -anm "Fix"',
    'cd app && git push --no-verify',
    'git -c core.hooksPath=/dev/null commit -m x',
    'git config core.hooksPath other',
    'rm -f .git/hooks/pre-push',
    'chmod -x .git/hooks/pre-push',
    'git commit -m "x" \\\n  --no-verify',
    'git commit -m "x" `\n  -n',
    'git commit "--no-verify" -m x',
    'bash -c "git commit --no-verify -m x"',
    'HUSKY=0 git commit -m x',
    "# Don't wait\ngit commit --no-verify -m x",
    'cd "C:\\a b\\"; git commit -n',
    'out=$(git push --no-verify)',
    'git commit -m "fix # 12" --no-verify',
    'git commit -m "fix # 12" && git push --no-verify',
    'git commit -m "say \\"no\\"; more" --no-verify',
    'cd "C:\\a b\\" && git commit --no-verify -m "x"',
  ];
  for (const text of goesAround) {
    assert.match(project.runHook(command(text)), /"deny"/, text);
  }
  const isFine = [
    'git commit -m "Explain why --no-verify is banned"',
    'git commit -am "Fix -n in the list"',
    'git log -n 3',
    'git config --unset core.hooksPath',
    'git push --set-upstream origin feature',
    'gh pr merge 3',
    'git commit -uno -m "x"',
    'git commit -mnew',
    'git push -n',
    'git log --grep commit -n 5',
    'git config --get core.hooksPath 2>/dev/null',
    'git config --unset core.hooksPath 2>/dev/null',
    'echo "git commit --no-verify" >> notes.md',
    'grep -rn "git push --no-verify" src',
    'git commit -F - <<\'EOF\'\nNever run "git commit --no-verify"\ngit push --no-verify\nEOF',
    'ls .git/hooks',
    'git config --get core.hooksPath 2> /dev/null',
    'git log -S "--no-verify"',
    'git grep -e "--no-verify"',
    'rm -rf dist # .git/hooks/x',
    'git commit -m "Fix #12"',
    'git commit -m "drop --no-verify # why"',
    "git commit -m 'explain -n # note'",
    'git commit -m "docs: ban --no-verify\n\n# Why"',
    'git commit -m "say \\"no\\" to --no-verify; use hooks"',
    'git commit -m "say \\"no\\" --no-verify is bad\nmore"',
  ];
  for (const text of isFine) {
    assert.equal(project.runHook(command(text)), '', text);
  }
});

test('stops edits from Claude Code and Codex until pstack has been read', (t) => {
  const project = createWith(t, { hooks: 'pstack', agents: 'all' });
  const patch = before('apply_patch', { command: '*** Begin Patch\n*** Add File: src/new.js\n+1\n*** End Patch' });
  const edit = before('Edit', { file_path: 'src/new.js' });
  assert.match(project.runHook(patch), /pstack has not been read/);
  assert.match(project.runHook(edit), /pstack has not been read/);
  const text = { command: 'cat .agents/skills/poteto-mode/SKILL.md' };
  project.runHook({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: text });
  assert.equal(project.runHook(patch), '');
  assert.equal(project.runHook(edit), '');
});

test('leaves the agent alone when the user said no to a hook', (t) => {
  const project = createWith(t, { hooks: 'pstack,no-bypass,pull-requests', agents: 'all' });
  assert.match(project.runHook(command('gh pr merge 3')), /"deny"/);
  flow(project, 'hooks', '--off', 'pull-requests,no-bypass', '--answer', 'Take them away');
  assert.equal(project.runHook(command('gh pr merge 3')), '');
  assert.equal(project.runHook(command('git push --no-verify')), '');
  flow(project, 'hooks', '--off', 'pstack', '--answer', 'That one too');
  assert.equal(project.runHook(before('Edit', { file_path: 'src/new.js' })), '');
});

test('asks for the proof of pstack only from an agent that can save it', (t) => {
  const project = createWith(t, { hooks: 'pstack', agents: 'codex' });
  project.write('checks/settings.json', project.read('checks/settings.json').replace('{', '{ "openLog": false,'));
  project.write(
    'tests/adds.test.mjs',
    "import assert from 'node:assert/strict';\nimport test from 'node:test';\ntest('adds', () => assert.equal(1 + 2, 3));\n",
  );
  project.commit('Add the checks');
  const { status, output } = project.runWith({ CLAUDE_CODE_SESSION_ID: 'other' }, 'checks/check.mjs');
  assert.doesNotMatch(output, /pstack has not been read/);
  assert.equal(status, 0, output);
});
