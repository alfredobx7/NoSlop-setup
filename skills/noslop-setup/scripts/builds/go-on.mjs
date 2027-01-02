import { isFinished } from './describe.mjs';
import { putFirstInQueue, waitingTasks } from './queue.mjs';
import { readBuild, saveBuild } from './records.mjs';

export async function goOnWithQueue(repository, name, startWaiting) {
  if (waitingTasks(repository).length === 0) return;
  const build = readBuild(repository, name);
  if (isFinished(build) || build.waitsForUser) {
    await startWaiting();
    return;
  }
  const problem = `${build.problem ?? 'The work was interrupted.'}\nThe queue is paused, because the next task would probably meet the same problem. Nothing is lost. Call build with the name ${name} to go on.`;
  saveBuild(repository, { ...build, problem });
  putFirstInQueue(repository, build);
}
