export async function runChain(build, steps, { save, mostTries }) {
  let now = { ...build, problem: undefined };
  const change = (changes) => {
    now = { ...now, ...changes };
    save(now);
  };
  const goBack = ({ again, advice }) =>
    now.tries >= mostTries
      ? change({ state: 'stopped', problem: advice })
      : change({ state: again, advice, tries: now.tries + 1 });
  while (Object.hasOwn(steps, now.state)) {
    try {
      const outcome = await steps[now.state](now, change);
      if (outcome.again) goBack(outcome);
      else change({ advice: undefined, ...outcome });
    } catch (error) {
      change({ problem: error.message });
      return now;
    }
  }
  return now;
}
