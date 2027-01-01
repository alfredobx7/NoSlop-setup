import { aiMentionsIn } from '../hooks/ai-mentions.mjs';
import { aiLinesIn } from '../hooks/ai-names.mjs';
import { ENGLISH } from '../settings.mjs';
import { otherLanguageIn } from './language.mjs';

const MOST_WORDS = 200;
const NEEDED = ["What's new", 'Why'];
const TESTS = 'Tests run';
const SCREENS = 'Before and after';
export const REMAINING = 'Minor findings that remain';
export const PROTECTED = 'Protected files are changed';
const FILLED_IN = [TESTS, SCREENS, REMAINING, PROTECTED];
const HTML =
  /(?<!\w)<\/?(a|b|br|code|details|div|em|h[1-6]|hr|i|img|kbd|li|ol|p|picture|pre|span|strong|sub|summary|sup|table|td|th|tr|ul|video)(\s+[a-z-]+=[^>]*|\s*\/?)>/i;
const PLACEHOLDER =
  /\b(TODO|TBD|FIXME)\b|[Ll]orem ipsum|\(([Bb]efore|[Aa]fter): [^)]*\.(png|jpe?g|gif|webp)\)|\[([Ii]nsert|[Aa]dd|[Yy]our) [^\]]*\](?!\()/;
const PART = /^\[[^\]]+ \d+\/\d+\] \S/;

const withoutCode = (text) => text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
const sameHeading = (a, b) => a.replaceAll('’', "'").trim().toLowerCase() === b.toLowerCase();

function sectionsOf(body) {
  return body
    .split(/^## /m)
    .slice(1)
    .map((text) => {
      const [heading, ...lines] = text.split('\n');
      return { heading, text: lines.join('\n').trim() };
    });
}

const problemsWithAiNames = (text) => [
  ...aiLinesIn(text).map((line) => `An AI tool is named as author: ${line.trim()}. Take the line away.`),
  ...aiMentionsIn(text).map(
    (name) => `The text names an AI tool: ${name}. Write "the agent", or give a file name in backticks.`,
  ),
];

export function problemsInText(text, { hooks }) {
  const prose = withoutCode(text);
  return [
    ...(HTML.test(prose) ? [`The text has HTML in it: ${HTML.exec(prose)[0]}. Write plain Markdown.`] : []),
    ...(PLACEHOLDER.test(prose)
      ? [`The text has a placeholder in it: ${PLACEHOLDER.exec(prose)[0]}. Write the real content or take it away.`]
      : []),
    ...(hooks.includes('ai-names') ? problemsWithAiNames(text) : []),
  ];
}

function problemsInLength(text) {
  const words = text.split(/\s+/).filter(Boolean).length;
  return words > MOST_WORDS
    ? [`The text has ${words} words, and the limit is ${MOST_WORDS}. Keep only what the reader needs.`]
    : [];
}

function problemsInLanguage({ title, body }, { pullRequestLanguage }) {
  const found = pullRequestLanguage === ENGLISH ? [title, body].map(otherLanguageIn).find(Boolean) : null;
  return found
    ? [
        `The title or the text is not in English, but in ${found}. Write it in English, and put foreign words in backticks. If the user wants another language, set "pullRequestLanguage": "any" in checks/settings.json after their yes.`,
      ]
    : [];
}

const missingIn = (find, names) =>
  names
    .filter((name) => !find(name)?.text)
    .map((name) => `"## ${name}" is missing or empty. Write it in short, plain words.`);

const finderIn = (body) => {
  const sections = sectionsOf(body);
  return (name) => sections.find(({ heading }) => sameHeading(heading, name));
};

export function problemsInPublished({ title, body }, settings, { isNewDesign }) {
  const text = body.replaceAll('\r\n', '\n');
  const find = finderIn(text);
  const written = sectionsOf(text).filter(({ heading }) => !FILLED_IN.some((name) => sameHeading(heading, name)));
  const beforeSections = text.split(/^## /m)[0];
  const texts = [beforeSections, ...written.map((section) => section.text)];
  return [
    ...missingIn(find, [...NEEDED, TESTS, ...(isNewDesign ? [SCREENS] : [])]),
    ...problemsInLength(texts.join('\n')),
    ...[...new Set(texts.flatMap((part) => problemsInLanguage({ title, body: part }, settings)))],
    ...problemsInText(`${title}\n${text}`, settings),
  ];
}

export function problemsIn({ title, body, isPart }, settings) {
  const find = finderIn(body);
  return [
    ...(title.trim() === '' ? ['The title is empty.'] : []),
    ...missingIn(find, NEEDED),
    ...problemsInLanguage({ title, body }, settings),
    ...FILLED_IN.filter(find).map((name) => `Take away "## ${name}". This command fills it in from the real results.`),
    ...problemsInLength(body),
    ...problemsInText(`${title}\n${body}`, settings),
    ...(isPart && !PART.test(title)
      ? [
          'This branch builds on another branch, so the title must say which part it is: [feature 2/3] What this part does',
        ]
      : []),
  ];
}
