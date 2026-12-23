import { readClaudeCode } from './claude-code.mjs';
import { readCodex } from './codex.mjs';
import { readCursor, readGemini } from './other-agents.mjs';

const NOT_READ = 'Hooks that an organization sets are not read.';
const namesIn = (text) => text.trim().split(/\s+/);

export const AGENTS = [
  {
    name: 'Claude Code',
    key: 'claude',
    read: readClaudeCode,
    types: ['command', 'http', 'mcp_tool', 'prompt', 'agent'],
    events: namesIn(`
      SessionStart Setup UserPromptSubmit UserPromptExpansion PreSkillShellCommand PreToolUse PermissionRequest
      PermissionDenied PostToolUse PostToolUseFailure PostToolBatch Notification MessageDisplay SubagentStart
      SubagentStop TaskCreated TaskCompleted Stop StopFailure Interrupt TeammateIdle InstructionsLoaded ConfigChange
      CwdChanged DirectoryAdded FileChanged WorktreeCreate WorktreeRemove PreCompact PostCompact PreModelSwitch
      PostModelSwitch Elicitation ElicitationResult SessionEnd`),
    about: `From its settings files and the plugins that are turned on there. ${NOT_READ} Neither are hooks inside skills and subagents, or plugins that come from claude.ai or a skills folder.`,
  },
  {
    name: 'Codex',
    key: 'codex',
    read: readCodex,
    types: ['command', 'mcp_tool'],
    events: namesIn(`
      SessionStart SessionEnd SubagentStart PreToolUse PermissionRequest PostToolUse PreModelRequest PostModelRequest
      PreCompact PostCompact UserPromptSubmit SubagentStop Stop Interrupt`),
    about: `Codex runs a hook only in a project that you trust, and after you have approved the hook with /hooks. This page cannot see if you have. ${NOT_READ}`,
  },
  {
    name: 'Cursor',
    key: 'cursor',
    read: readCursor,
    types: ['command', 'prompt'],
    events: namesIn(`
      sessionStart sessionEnd preToolUse postToolUse postToolUseFailure subagentStart subagentStop beforeShellExecution
      afterShellExecution beforeMCPExecution afterMCPExecution beforeReadFile afterFileEdit beforeSubmitPrompt
      preCompact stop afterAgentResponse afterAgentThought beforeTabFileRead afterTabFileEdit workspaceOpen`),
    about: `${NOT_READ} Neither are the hooks of plugins.`,
  },
  {
    name: 'Gemini CLI',
    key: 'gemini',
    read: readGemini,
    types: ['command'],
    events: namesIn(`
      SessionStart SessionEnd BeforeAgent AfterAgent BeforeModel AfterModel BeforeToolSelection BeforeTool AfterTool
      PreCompress Notification`),
    timeUnit: 'ms',
    about: `${NOT_READ} Neither are the hooks of extensions, or single hooks that are turned off with /hooks.`,
  },
];
