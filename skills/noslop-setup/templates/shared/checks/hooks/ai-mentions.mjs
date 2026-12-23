import { aiLinesIn, isAi } from './ai-names.mjs';

const NAMES =
  /(?<![\w./\\-])(?:Claude(?: Code)?|ChatGPT|GPT-?\d[\w.]*|Codex|Copilot|Gemini|Grok|OpenCode|Devin|Aider|OpenAI|Anthropic|Windsurf|DeepSeek|Sonnet \d[\d.]*|Opus \d[\d.]*|Haiku \d[\d.]*|Cursor(?= (?:AI|Agent|IDE)\b))(?![\w@/\\]|\.\w|-(?!(?:code|generated|written|made|assisted|authored|powered)\b))/gi;
const PERSON =
  /\b(?:Claude|Devin) (?!(?:Code|Agent|AI|CLI|Bot|Opus|Sonnet|Haiku|Fable|Pro|Max|Desktop|Review|Fixes|Wrote|Generated|Made|Did|Built|Added|Fixed|Created)\b)\p{Lu}\p{Ll}+/gu;
const VERB = /\bgrok\b/g;
const CODE = /`([^`\n]*)`/g;
const LOOKS_LIKE_A_FILE = /^[^\s/\\]*[/\\]\S*$|^\.\S+$|^\S+\.\w+$/;
const EMPHASIS = /(?<![\w`*])[_*]+(?=\w)|(?<=[^\W_])[_*]+(?![\w`])/g;
const INVISIBLE = /\p{Cf}/gu;
const LINK = /https?:\/\/\S+/g;

export function aiMentionsIn(text) {
  const prose = text
    .replace(INVISIBLE, '')
    .replace(CODE, (_, code) => (LOOKS_LIKE_A_FILE.test(code) ? ' ' : ` ${code} `))
    .replace(LINK, ' ')
    .replace(EMPHASIS, '')
    .replace(PERSON, ' ')
    .replace(VERB, ' ');
  return [...new Set(prose.match(NAMES) ?? [])];
}

export const namesAnAi = ({ people, message }) =>
  people.some(isAi) || aiLinesIn(message).length > 0 || aiMentionsIn(message).length > 0;
