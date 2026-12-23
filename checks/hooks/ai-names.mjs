const PRODUCTS = 'claude|chatgpt|codex|copilot|cursor|gemini|grok|opencode|devin|aider|openai|anthropic|xai';
const VENDORS = "(?:(?:github|google|openai|anthropic)(?:'s)? )?";
const WORDS_IN_AI_NAMES = 'code|agent|ai|cli|bot|swe|assist|opus|sonnet|haiku|fable|pro|flash';
const PARTS = `(?:[ -]?(?:(?:${WORDS_IN_AI_NAMES})\\b|[\\d.]+(?![\\d.])|\\[bot\\]|\\([^()]*\\)))`;
const AI_NAME = new RegExp(`^${VENDORS}(?:${PRODUCTS})${PARTS}*$|\\((?:${PRODUCTS})\\)$`, 'i');
const ALSO_A_FIRST_NAME = /^(claude|devin)$/i;
const PERSONAL_EMAIL = /^(?!no-?reply@).+@/i;
const AI_EMAIL =
  /@(.+\.)?(anthropic\.com|openai\.com|cursor\.(com|sh)|x\.ai|opencode\.ai|devin\.ai|aider\.chat)$|^copilot@github\.com$/i;
const AI_ACCOUNT =
  /^(\d+\+)?(claude|claude-code|codex|copilot|cursoragent|chatgpt|[^@]*(claude|codex|copilot|cursor|devin|gemini|jules|chatgpt)[^@]*\[bot\])@users\.noreply\.github\.com$/i;
const ROLE_LINE = /^\W*(?:[a-z]+(?:-[a-z]+)*-by|made-with|(?:co-)?authored by|author|committer|tagger)\b\s*:?\s+(.+)$/i;
const EMAIL = /[^\s<>]+@[^\s<>]+/;
const SESSION = new RegExp(
  `^\\W*(?:${PRODUCTS})(?:-[a-z]+)*-(?:session|conversation|chat)[a-z-]*\\s*:|^\\W*agent-logs-url\\s*:|\\bclaude\\.ai/(?:code|chat|share)/|\\bchatgpt\\.com/(?:codex|share|c)/`,
  'i',
);
const MADE =
  'generated|created|written|co-written|made|built|coded|developed|implemented|produced|authored|co-authored|assisted|pair-programmed';
const MADE_WITH = new RegExp(
  `^\\W*(?:this (?:commit|change|pr|pull request) (?:was|is) )?(?:${MADE})\\s+(?:with|by|using)\\s+(?:(?:the )?(?:help|assistance) (?:from|of) )?(?:the )?\\W*${VENDORS}(${PRODUCTS})\\b(.*)$`,
  'i',
);
const SURNAME = new RegExp(`^ (?!(?:${WORDS_IN_AI_NAMES})\\b)\\p{Lu}`, 'iu');
const STARTS_WITH_CAPITAL = /^ \p{Lu}/u;
const AI_BRANCH = new RegExp(
  `^(?:worktree-)?(?:(?:${PRODUCTS})(?:-(?:code|agent|cli))?/|(?:claude|codex|copilot)(?:-|$))`,
  'i',
);

export function isAi({ name = '', email = '' }) {
  const isAiAddress = AI_EMAIL.test(email.trim()) || AI_ACCOUNT.test(email.trim());
  return (
    isAiAddress ||
    (AI_NAME.test(name.trim()) && !(ALSO_A_FIRST_NAME.test(name.trim()) && PERSONAL_EMAIL.test(email.trim())))
  );
}

export const isAiBranch = (name) => AI_BRANCH.test(name);

function mergesAiBranch(line) {
  if (!/^Merge\s/.test(line)) {
    return false;
  }
  const quoted = [...line.matchAll(/'([^']+)'/g)].map(([, name]) => name);
  const paths = line.split(/['"\s]+/).filter((word) => word.includes('/'));
  const withoutOwner = paths.map((word) => word.slice(word.indexOf('/') + 1));
  return (line.startsWith('Merge pull request') ? withoutOwner : [...quoted, ...paths, ...withoutOwner]).some(
    isAiBranch,
  );
}

function namesAiPerson(line) {
  const person = ROLE_LINE.exec(line)?.[1] ?? '';
  const [email = ''] = EMAIL.exec(person) ?? [];
  const name = person.replace(/<.*$/, '').replace(email, '').replace(/[*`_]/g, '');
  return isAi({ name, email });
}

function isMadeWithAi(line) {
  const [, product, rest] = MADE_WITH.exec(line) ?? [];
  if (product === undefined || /^-[a-z]/i.test(rest)) {
    return false;
  }
  const isPerson = ALSO_A_FIRST_NAME.test(product) && STARTS_WITH_CAPITAL.test(rest) && SURNAME.test(rest);
  const isTextCursor = product === 'cursor' && /^ [a-z]/.test(rest);
  return !isPerson && !isTextCursor;
}

export const aiLinesIn = (message) =>
  message
    .split(/\r?\n/)
    .filter((line) => namesAiPerson(line) || SESSION.test(line) || isMadeWithAi(line) || mergesAiBranch(line));
