import fs, { existsSync, readFileSync } from 'node:fs';
import path, { dirname, resolve } from 'node:path';
import { isAgentLocked } from '../agents/registered.mjs';
import { Repository } from '../git.mjs';
import { hasReceipt } from '../receipt.mjs';
import { filesInPatch, goesAroundHooks, pullRequestAction, readsSkill, savesReview } from './agent-commands.mjs';
import { mayUseOnHost } from './chat-tools.mjs';
import { filesOfPatch } from './patch-files.mjs';
import { maySetUpOnHost } from './setup-commands.mjs';
import { isAgentHookOn } from './chosen.mjs';
import { isGuardedInGit } from './git-folder.mjs';
import { warningForGitHooks } from './git-hooks-on.mjs';
import { adviceToRead, findSkill, isSkillFile, Session } from './pstack.mjs';
import { needsTestFirst } from './tests-first.mjs';

const TEXT_FILE = /\.(md|mdx|txt|rst)$/i;
const FORGETS = ['compact', 'clear'];

function repositoryAt(path) {
  const folder = existsSync(path) ? path : dirname(path);
  if (folder !== path) {
    return repositoryAt(folder);
  }
  try {
    return new Repository(folder);
  } catch {
    return null;
  }
}

const deny = (reason) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
});

function onStart({ project, session, input }) {
  if (FORGETS.includes(input.source)) {
    session.change({ readBy: [] });
  }
  session.rememberStart(project, project.commitOf('HEAD'));
  const skill = isAgentHookOn(project, 'pstack') ? findSkill(project) : null;
  const texts = [
    skill && !session.hasRead()
      ? `Before you change any code in this project: ${adviceToRead(skill)} Code edits are stopped until then.`
      : null,
    warningForGitHooks(project),
  ].filter(Boolean);
  return texts.length > 0
    ? { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: texts.join('\n') } }
    : null;
}

function onPrompt({ session, input }) {
  if (/^\s*[/$]poteto-mode\b/.test(input.prompt ?? '')) {
    session.markRead();
  }
  return null;
}

const knowsItsAgents = () => Boolean(process.env.CLAUDE_PROJECT_DIR);

function beforeCommand({ project, input }) {
  const command = input.tool_input?.command ?? '';
  if (goesAroundHooks(command) && isAgentHookOn(project, 'no-bypass')) {
    return deny(
      'This command goes around the git hooks, so it is stopped. Fix what the hook found and run git again without it. If a hook is wrong, ask the user.',
    );
  }
  if (savesReview(command) && knowsItsAgents() && !input.agent_id && isAgentHookOn(project, 'review')) {
    return deny(
      'The agent that wrote the change cannot approve it. Start a separate agent with fresh context, and let it review and run this. node checks/review.mjs says what to give it.',
    );
  }
  const action = pullRequestAction(command);
  if (!action || !isAgentHookOn(project, 'pull-requests')) {
    return null;
  }
  return deny(
    action === 'merge'
      ? 'Only the user merges pull requests. Give them the link instead.'
      : 'Use node checks/pr.mjs instead. It checks the description, fills in the test results and adds the images.',
  );
}

const isCommand = (input) => ['Bash', 'PowerShell'].includes(input.tool_name);

const beforeTool = (context) => (isCommand(context.input) ? beforeCommand(context) : beforeEdit(context));

function filesToEdit({ cwd, tool_name: tool, tool_input: given = {} }) {
  const files = tool === 'apply_patch' ? filesInPatch(given.command ?? '') : [given.file_path ?? given.notebook_path];
  return (files.length > 0 ? files : [undefined]).map((file) => resolve(cwd, file ?? '.'));
}

function beforeEdit(context) {
  return (
    filesToEdit(context.input)
      .map((file) => beforeFile(context, file))
      .find(Boolean) ?? null
  );
}

function beforeFile({ project, session, input }, file) {
  if (isGuardedInGit(file) && isAgentHookOn(project, 'no-bypass')) {
    return deny(
      `This edit is stopped, because ${file} decides what the git hooks stop. Turn the hooks on with node checks/hooks/turn-on.mjs, and get a green check with node checks/check.mjs. If a hook is wrong, ask the user.`,
    );
  }
  const target = repositoryAt(dirname(file));
  if (!target) {
    return null;
  }
  const isOther = target.commonFolder !== project.commonFolder;
  const skill = findSkill(project);
  const mustRead =
    skill && !TEXT_FILE.test(file) && isAgentHookOn(project, 'pstack') && (!isOther || isAgentHookOn(target, 'pstack'));
  if (mustRead && !session.hasRead(input.agent_id)) {
    return deny(
      `This edit is stopped, because pstack has not been read in this session. ${adviceToRead(skill)} Then make the edit again.`,
    );
  }
  if (needsTestFirst(target, file)) {
    return deny(
      'This edit is stopped, because no test has changed on this branch. Write a test first that fails without the change, and then make the edit. If the behavior stays the same, give the reason with node checks/same-behavior.mjs "<reason>".',
    );
  }
  session.rememberStart(target, target.commitOf('HEAD'));
  if (isOther && mustRead) {
    new Session(target, input.session_id).markRead(input.agent_id);
  }
  return null;
}

function afterRead({ session, input }) {
  const { command, file_path: file, offset, limit, skill } = input.tool_input ?? {};
  const readFile = input.tool_name === 'Read' && isSkillFile(file) && !offset && !limit;
  const usedSkill = input.tool_name === 'Skill' && /(^|:)poteto-mode$/.test(skill ?? '');
  const printedFile = isCommand(input) && readsSkill(command ?? '');
  if (readFile || usedSkill || printedFile) {
    session.markRead(input.agent_id);
  }
  return null;
}

function hasUncheckedCommits(folder, first) {
  const repository = existsSync(folder) ? repositoryAt(folder) : null;
  const head = repository?.commitOf('HEAD');
  const isNew = head && head !== first && repository.git('rev-list', '--count', head, '--not', '--remotes') !== '0';
  return Boolean(isNew) && isAgentHookOn(repository, 'finish-green') && !hasReceipt(repository, head);
}

function onStop({ session, input }) {
  if (input.stop_hook_active) {
    return null;
  }
  const unchecked = Object.entries(session.state.startedAt)
    .filter(([folder, first]) => hasUncheckedCommits(folder, first))
    .map(([folder]) => folder);
  return unchecked.length === 0
    ? null
    : {
        decision: 'block',
        reason: `There are new commits without a green check in: ${unchecked.join(', ')}. Run node checks/check.mjs there and fix what it finds. If it cannot become green, tell the user exactly what failed.`,
      };
}

const EVENTS = {
  SessionStart: onStart,
  UserPromptSubmit: onPrompt,
  PreToolUse: beforeTool,
  PostToolUse: afterRead,
  Stop: onStop,
};

async function answerTo(input) {
  try {
    const project = repositoryAt(process.env.CLAUDE_PROJECT_DIR ?? input.cwd);
    if (!project) {
      throw new Error('The project folder is not a git repository.');
    }
    const isLocked = input.hook_event_name === 'PreToolUse' && isAgentLocked(project);
    if (isLocked && !mayUseOnHost(input, fs, path, filesOfPatch) && !(await maySetUpOnHost(input, fs, path))) {
      return deny('Direct host tools are blocked. Ask the trusted operator to run work.mjs outside the agent.');
    }
    return EVENTS[input.hook_event_name]?.({ input, project, session: new Session(project, input.session_id) });
  } catch (error) {
    console.error(error.message);
    return input.hook_event_name === 'PreToolUse'
      ? deny(`Cannot verify the project. Ask the operator to check setup before using work.mjs. ${error.message}`)
      : null;
  }
}

const answer = await answerTo(JSON.parse(readFileSync(0, 'utf8')));
if (answer) {
  console.log(JSON.stringify(answer));
}
