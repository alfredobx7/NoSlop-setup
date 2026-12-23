export const ON = 'on';
export const PROBLEM = 'problem';
export const OFF = 'off';
export const UNKNOWN = 'unknown';

export const row = (name, state, { version = null, summary = '', source = '', details = [] } = {}) => ({
  name,
  state,
  version,
  summary,
  source,
  details,
});

export const nothing = (name, summary, source = '') => ({ ...row(name, OFF, { summary, source }), isNothing: true });

export const countOf = (groups) => groups.flatMap(({ rows }) => rows).filter(({ isNothing }) => !isNothing).length;

export const detail = (title, text) => ({ title, text: String(text) });

export const listOf = (names) => names.join('\n');

export const failedRow = (name, { message }) => row(name, PROBLEM, { summary: `Could not be read: ${message}` });

export function group(title, about, readRows) {
  try {
    return { title, about, rows: readRows() };
  } catch (error) {
    return { title, about, rows: [failedRow(title, error)] };
  }
}

export function groupsOf(title, readGroups) {
  try {
    return readGroups();
  } catch (error) {
    return [{ title, about: '', rows: [failedRow(title, error)] }];
  }
}

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const sentenceOf = (names) => new Intl.ListFormat('en').format(names);

export const once = (work) => {
  const done = [];
  return () => {
    if (done.length === 0) {
      done.push(work());
    }
    return done[0];
  };
};
