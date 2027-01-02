import { aiMentionsIn } from '../hooks/ai-mentions.mjs';
import { PROTECTED, REMAINING } from './description.mjs';

const STATES = { passed: 'passed', warned: 'look at this', skipped: 'did not run' };
const MOST_TO_LOOK_AT = 5;

const WINDOWS_HOME = /\b[A-Z]:[\\/]+Users[\\/]+(?:[^\\/:*?"<>|]+(?=[\\/])|[^\\/\s]+)/gi;
const OTHER_HOME = /(?<![\w.~-])(?:(?:\/mnt)?\/[a-z])?\/(?:home|Users)\/[^/\s]+/g;

const plain = (text) =>
  text.replace(/\s+/g, ' ').replace(WINDOWS_HOME, '~').replace(OTHER_HOME, '~').replaceAll('<', '&lt;').trim();

const testLine = ({ name, state, summary }) => `- ${name}: ${STATES[state] ?? state}, ${plain(summary)}`;

function lookAtLines(lookAt) {
  if (lookAt.length === 0) {
    return [];
  }
  const more = lookAt.length - MOST_TO_LOOK_AT;
  return [
    '',
    'Look at this yourself:',
    '',
    ...lookAt.slice(0, MOST_TO_LOOK_AT).map((item) => `- ${plain(item)}`),
    ...(more > 0 ? [`- and ${more} more`] : []),
  ];
}

const replaceAiNames = (text) => aiMentionsIn(text).reduce((now, name) => now.replaceAll(name, 'the agent'), text);

function withoutAiNames(text) {
  const replaced = replaceAiNames(text);
  return aiMentionsIn(replaced).length === 0 ? replaced : replaceAiNames(replaced.replace(/[*_]/g, ''));
}

const asCode = (text) => `\`${withoutAiNames(plain(text).replaceAll('`', "'"))}\``;

export const findingLines = (findings) => findings.map((finding) => `- ${asCode(finding)}`);

const remainingLines = (remaining) =>
  remaining.length === 0
    ? []
    : [
        '',
        `## ${REMAINING}`,
        '',
        'The review found nothing serious. These did not stop the change:',
        '',
        ...findingLines(remaining),
      ];

const protectedLines = (files) =>
  files.length === 0
    ? []
    : [
        `## ${PROTECTED}`,
        '',
        'Warning: look at these files yourself before you merge. They decide what is installed, what an agent is told or what judges the code. The user approved this content. Any other code also passes the checks without these changes:',
        '',
        ...files.map((file) => `- \`${plain(file).replaceAll('`', "'")}\``),
        '',
      ];

const cell = (text) => plain(text).replaceAll('|', '\\|');
const image = (name, commit) =>
  name
    ? `![${name.split('-').at(-1).replace('.png', '')}](../blob/${commit}/${encodeURIComponent(name)}?raw=true)`
    : 'New screen';

const videoLine = ({ caption, name }, commit) =>
  `- ${cell(caption)}: [watch the video](../blob/${commit}/${encodeURIComponent(name)})`;

function screenshotLines({ commit, rows, videos, reason }) {
  if (reason) {
    return ['', '## Before and after', '', `No screenshot: ${plain(reason)}`];
  }
  const table = [
    '',
    '| What to look at | Before | After |',
    '|---|---|---|',
    ...rows.map(
      ({ caption, before, after }) => `| ${cell(caption)} | ${image(before, commit)} | ${image(after, commit)} |`,
    ),
  ];
  return rows.length + videos.length === 0
    ? []
    : [
        '',
        '## Before and after',
        ...(rows.length > 0 ? table : []),
        ...(videos.length > 0 ? ['', ...videos.map((video) => videoLine(video, commit))] : []),
      ];
}

export const compose = (body, receipt, screenshots, { remaining = [], protectedFiles = [] } = {}) =>
  [
    body.trim(),
    '',
    ...protectedLines(protectedFiles),
    '## Tests run',
    '',
    ...receipt.checks.map(testLine),
    ...lookAtLines(receipt.lookAt),
    ...remainingLines(remaining),
    ...screenshotLines(screenshots),
    '',
  ].join('\n');
