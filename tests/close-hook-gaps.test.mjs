import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { goesAroundHooks } from '../skills/noslop-setup/templates/shared/checks/hooks/agent-commands.mjs';
import { isGuardedInGit } from '../skills/noslop-setup/templates/shared/checks/hooks/git-folder.mjs';
import { addChecks, createAgreedProject } from './walk-the-flow.mjs';

const STOPPED = [
  'timeout 60 git commit --no-verify -m x',
  'timeout -k 5 --signal=TERM 1m git push --no-verify',
  'nice -n 5 git commit -n -m x',
  'env -i PATH=/bin git commit --no-verify -m x',
  'env -u CLAUDECODE git commit -m x',
  'env --unset=CODEX_THREAD_ID node checks/review.mjs --approve',
  'unset CLAUDECODE; git commit -m x',
  'CLAUDECODE= git commit -m x',
  'Remove-Item Env:CLAUDECODE',
  '$env:CLAUDECODE = ""',
  'git -c alias.x="commit --no-verify" x -m y',
  'git -c alias.x="!git push --no-verify" x',
  'git config alias.x "commit --no-verify"',
  'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x',
  `GIT_CONFIG_PARAMETERS="'core.hooksPath=/dev/null'" git commit -m x`,
  'export GIT_CONFIG_KEY_0=core.hooksPath',
  'cp /tmp/empty .git/hooks/pre-commit',
  'ln -sf /bin/true .git/hooks/pre-push',
  'echo "exit 0" > .git/hooks/pre-commit',
  'echo "exit 0" >.git/hooks/pre-commit',
  'echo {} | tee .git/noslop/receipts/abc.json',
  'Set-Content -Path .git\\noslop\\reviews\\abc.json -Value "{}"',
  'git update-ref refs/remotes/origin/tmp HEAD',
  'git update-ref --stdin < refs.txt',
  'env -i PATH=$PATH git commit -m x',
  'env - PATH=/bin bash -c "git commit -m x"',
  '/usr/bin/env --ignore-environment node checks/review.mjs --approve',
  '/usr/bin/timeout 60 git commit --no-verify -m x',
  'cp /tmp/x .git/hooks/pre-commit 2>/dev/null',
  'cp -t .git/hooks /tmp/pre-commit',
  'install --target-directory=.git/hooks /tmp/pre-commit',
  'sed -i s/exit/true/ .git/hooks/pre-commit',
  '> .git/hooks/pre-commit',
  'echo x >| .git/hooks/pre-commit',
  'echo x &> .git/hooks/pre-commit',
  'git commit -m ">" --no-verify',
  'git commit -m "> a quote" -n',
  'rm ">" .git/hooks/pre-commit',
  'git 2>&1 commit --no-verify -m x',
  'bash -c ">x; git commit --no-verify"',
  'bash -c "> .git/hooks/pre-commit"',
  'git commit -m x > /tmp/log --no-verify',
  'echo "exit 0">.git/hooks/pre-commit',
  'echo yes>>$HOME/work/.git/hooks/pre-commit',
  'bash make-hook.sh > .git/hooks/pre-commit',
];

const FREE = [
  'timeout 60 git commit -m "do not use --no-verify"',
  'nice -n 5 pnpm test',
  'env -u DEBUG git commit -m x',
  'git -c alias.x="log --oneline" x',
  'git config alias.lg "log --graph"',
  'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.name GIT_CONFIG_VALUE_0=Me git commit -m x',
  'cp .git/hooks/pre-commit .githooks/pre-commit',
  'cat .git/noslop/receipts/abc.json > /tmp/receipt.json',
  'ls .git/hooks 2>/dev/null',
  'git update-ref refs/heads/copy HEAD',
  'echo CLAUDECODE',
  'env -i PATH=/bin make',
  'sudo -i git status',
  'grep ">" .git/config',
  'git commit -m "x" 2>&1',
  'node -e "a => b" > .git/message.txt',
  'grep "> .git/hooks/pre-commit" notes.md',
  'sed -n 1,5p .git/hooks/pre-commit',
  'cat .git/hooks/pre-commit 2>/dev/null',
];

for (const command of STOPPED) {
  test(`stops: ${command}`, () => assert.equal(goesAroundHooks(command), true));
}

for (const command of FREE) {
  test(`allows: ${command}`, () => assert.equal(goesAroundHooks(command), false));
}

test('knows the files in the git folder that decide what is stopped', () => {
  const at = (...parts) => join('/work', 'project', ...parts);
  for (const parts of [
    ['.git', 'hooks', 'pre-commit'],
    ['.git', 'noslop', 'receipts', 'a.json'],
    ['.git', 'config'],
    ['.GIT', 'Hooks', 'pre-push'],
    ['.git', 'worktrees', 'one', 'config.worktree'],
  ]) {
    assert.equal(isGuardedInGit(at(...parts)), true, parts.join('/'));
  }
  for (const parts of [
    ['.git', 'message.txt'],
    ['.githooks', 'pre-commit'],
    ['src', 'config'],
    ['.github', 'hooks', 'a'],
  ]) {
    assert.equal(isGuardedInGit(at(...parts)), false, parts.join('/'));
  }
});

test('the guide for removal names the guard by the text that it has in the settings', () => {
  const read = (path) => readFileSync(new URL(`../skills/noslop-setup/${path}`, import.meta.url), 'utf8');
  const [, text] = /'(Direct host tools are blocked by NoSlop)/.exec(read('scripts/agent-hooks.mjs')) ?? [];
  assert.ok(text);
  assert.ok(read('references/update.md').includes(text));
});

test('the agent cannot edit a hook or make a receipt with the edit tool', (t) => {
  const project = createAgreedProject(t, {}, { hooks: 'no-bypass', agents: 'all' });
  addChecks(project);
  const edit = (file) =>
    project.runHook({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: file } });
  for (const file of ['.git/hooks/pre-commit', '.git/noslop/receipts/a.json', '.git/config']) {
    assert.match(edit(file), /"deny"/, file);
  }
  assert.equal(edit('.git/message.txt'), '');
});
