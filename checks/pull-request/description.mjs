import { aiLinesIn } from '../hooks/ai-names.mjs';

const MOST_WORDS = 200;
const NEEDED = ["What's new", 'Why'];
const FILLED_IN = ['Tests run', 'Before and after'];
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

export function problemsInText(text) {
  const prose = withoutCode(text);
  return [
    ...(HTML.test(prose) ? [`The text has HTML in it: ${HTML.exec(prose)[0]}. Write plain Markdown.`] : []),
    ...(PLACEHOLDER.test(prose)
      ? [`The text has a placeholder in it: ${PLACEHOLDER.exec(prose)[0]}. Write the real content or take it away.`]
      : []),
    ...aiLinesIn(text).map((line) => `An AI tool is named as author: ${line.trim()}. Take the line away.`),
  ];
}

export function problemsIn({ title, body, isPart }) {
  const sections = sectionsOf(body);
  const find = (name) => sections.find(({ heading }) => sameHeading(heading, name));
  const words = body.split(/\s+/).filter(Boolean).length;
  return [
    ...(title.trim() === '' ? ['The title is empty.'] : []),
    ...NEEDED.filter((name) => !find(name)?.text).map(
      (name) => `"## ${name}" is missing or empty. Write it in short, plain English.`,
    ),
    ...FILLED_IN.filter(find).map((name) => `Take away "## ${name}". This command fills it in from the real results.`),
    ...(words > MOST_WORDS
      ? [`The text has ${words} words, and the limit is ${MOST_WORDS}. Keep only what the reader needs.`]
      : []),
    ...problemsInText(`${title}\n${body}`),
    ...(isPart && !PART.test(title)
      ? [
          'This branch builds on another branch, so the title must say which part it is: [feature 2/3] What this part does',
        ]
      : []),
  ];
}
