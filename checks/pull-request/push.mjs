import { beforePush } from '../hooks/before-push.mjs';

const NO_COMMIT = '0'.repeat(40);

export const commitOnRemote = (repository, ref) => repository.git('ls-remote', 'origin', ref).split('\t')[0] || null;

export async function pushSafely(repository, targets) {
  const lines = targets.map(
    ({ commit, ref }) => `${ref} ${commit} ${ref} ${commitOnRemote(repository, ref) ?? NO_COMMIT}`,
  );
  await beforePush(repository, `${lines.join('\n')}\n`);
  repository.push('--atomic', '--no-follow-tags', 'origin', ...targets.map(({ commit, ref }) => `${commit}:${ref}`));
  for (const { commit, ref } of targets.filter((target) => target.ref.startsWith('refs/heads/'))) {
    repository.git('update-ref', ref.replace('refs/heads/', 'refs/remotes/origin/'), commit);
  }
}
