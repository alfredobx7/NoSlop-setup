import { statSync } from 'node:fs';
import { lastStart } from '../../hooks/last-starts.mjs';

const USED_BY_NOSLOP = ['pre-commit', 'pre-merge-commit', 'commit-msg', 'pre-push'];
const SIGN = /^: NoSlop$/m;
const COMMENT = /^[ \t]*#.*$/gm;
const QUOTED = /"[^"\n]*"|'[^'\n]*'/g;
const ENDS = /^(?:exit|return)\b/;
const NEXT_COMMAND = /;|&&|\|\||\bthen\b|\belse\b/;
const LEADING_WORDS = /^(?:(?:if|elif|while|until|do|!)(?:\s+|$))+/;
const STARTS_NOTHING =
  /^(?:$|(?::|fi|done|esac|read|test|echo|printf|exit|return|set|true|false|export|cd)(?:\s|$)|\[|\{|\}|\w+=\S*$)/;
const NOT_SEEN = 'It starts another script, and this page has not seen the checks start through it yet';
const WHEN = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function startsSomething(text) {
  const lines = text.replace(COMMENT, '').replace(QUOTED, 'quoted').split(/\r?\n/);
  const end = lines.findIndex((line) => ENDS.test(line));
  return lines
    .slice(0, end === -1 ? lines.length : end)
    .flatMap((line) => line.split(NEXT_COMMAND))
    .some((command) => !STARTS_NOTHING.test(command.trim().replace(LEADING_WORDS, '')));
}

function startedSinceChange(repository, { name, path }, hooksFolder) {
  const started = lastStart(repository, name, hooksFolder);
  try {
    const { mtimeMs, ctimeMs } = statSync(path);
    return started <= Date.now() && started >= Math.max(mtimeMs, ctimeMs) ? started : null;
  } catch {
    return null;
  }
}

export function throughAnotherScript(repository, hook, { hooksFolder, notRunning }) {
  const hasSign = SIGN.test(hook.text);
  const isStarter = startsSomething(hook.text);
  const started = isStarter ? startedSinceChange(repository, hook, hooksFolder) : null;
  if (started !== null) {
    const summary = `From NoSlop, through another script. The checks last started ${WHEN.format(started)}`;
    return { isOurs: true, summary, problem: notRunning, doubt: null };
  }
  if (!hasSign) {
    return null;
  }
  if (!USED_BY_NOSLOP.includes(hook.name)) {
    return { summary: 'Starts a script of its own', problem: notRunning, doubt: null };
  }
  return isStarter ? { problem: notRunning, doubt: notRunning ? null : NOT_SEEN } : null;
}
