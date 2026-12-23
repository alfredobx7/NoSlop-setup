import { plural, timeOf } from '../shared/html.mjs';

export function verdict({ result, mode, checks, started }) {
  const count = (state) => checks.filter((check) => check.state === state).length;
  if (result === 'running') {
    return {
      title: 'Checks are running',
      state: 'running',
      text: `${checks.filter(({ state }) => !['running', 'waiting'].includes(state)).length} of ${checks.length} done. Started ${timeOf(started)}. If nothing changes for several minutes, the check was stopped. Run it again.`,
    };
  }
  if (result === 'red') {
    return {
      title: 'Do not push',
      state: 'red',
      text: `${count('failed')} of ${plural(checks.length, 'check')} stopped.`,
    };
  }
  return mode === 'full'
    ? {
        title: 'Ready to push',
        state: 'green',
        text: `Nothing stopped.${count('warned') > 0 ? ` ${count('warned')} to look at.` : ''}`,
      }
    : { title: 'Commit check passed', state: 'green', text: 'The tests have not run. The push check runs them.' };
}
