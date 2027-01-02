export async function runChain(build, steps, { save, mostTries }) {
  let now = { ...build, problem: undefined, waitsForUser: undefined };
  const change = (changes) => {
    now = { ...now, ...changes };
    save(now);
  };
  const goBack = ({ again, advice }) => {
    if (now.isHandIn && again !== 'judge') {
      change({ state: 'stopped', problem: advice, refusedCommit: now.commit });
      return;
    }
    const refused = (now.refused?.[again] ?? 0) + 1;
    const counted = { refused: { ...now.refused, [again]: refused } };
    change({
      ...counted,
      ...(refused >= mostTries ? { state: 'stopped', problem: advice } : { state: again, advice }),
    });
  };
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
