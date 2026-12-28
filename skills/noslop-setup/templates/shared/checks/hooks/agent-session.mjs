export const SESSION_VARIABLES = ['CLAUDE_CODE_SESSION_ID', 'CLAUDECODE', 'CODEX_THREAD_ID'];

export const isAgentSession = () => SESSION_VARIABLES.some((name) => process.env[name]);
