const NOTHING = { proofs: null, seconds: 0, exitCode: null, findings: [], output: '' };

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const outputOf = ({ stdout, stderr }) => [stdout, stderr].filter(Boolean).join('\n');

export const problemAs = (message, file = '') => ({ file, line: null, rule: '', message, code: '' });

export const skipped = (name, command, summary) => ({ ...NOTHING, name, command, state: 'skipped', summary });

export const stopped = (name, command, summary, message) => ({
  ...NOTHING,
  name,
  command,
  state: 'failed',
  summary,
  findings: [problemAs(message)],
});
