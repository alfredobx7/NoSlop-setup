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

const cell = (text) => plain(text).replaceAll('|', '\\|');
const image = (name, commit) =>
  name
    ? `![${name.split('-').at(-1).replace('.png', '')}](../blob/${commit}/${encodeURIComponent(name)}?raw=true)`
    : 'New screen';

function screenshotLines({ commit, rows, reason }) {
  if (reason) {
    return ['', '## Before and after', '', `No screenshot: ${plain(reason)}`];
  }
  return rows.length === 0
    ? []
    : [
        '',
        '## Before and after',
        '',
        '| What to look at | Before | After |',
        '|---|---|---|',
        ...rows.map(
          ({ caption, before, after }) => `| ${cell(caption)} | ${image(before, commit)} | ${image(after, commit)} |`,
        ),
      ];
}

export const compose = (body, receipt, screenshots) =>
  [
    body.trim(),
    '',
    '## Tests run',
    '',
    ...receipt.checks.map(testLine),
    ...lookAtLines(receipt.lookAt),
    ...screenshotLines(screenshots),
    '',
  ].join('\n');
