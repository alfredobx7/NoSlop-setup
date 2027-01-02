import { hideSecretsInText } from '../hide-in-text.mjs';
import { problemsIn } from '../pull-request/description.mjs';
import { SECRETS } from '../secrets.mjs';
import { NotJudged, Stop } from './stop.mjs';

export const textOfRequest = (repository, commit) => ({
  title: repository.git('log', '-1', '--no-show-signature', '--format=%s', commit),
  body: repository.git('log', '-1', '--no-show-signature', '--format=%b', commit),
});

async function demandNoSecret(repository, settings, { title, body }) {
  if (!settings.tools.includes(SECRETS)) return;
  const { value, problem } = await hideSecretsInText(repository, [title, body]);
  if (problem) throw new NotJudged(`The commit message could not be searched for secrets. ${problem}`);
  if (value[0] !== title || value[1] !== body) {
    throw new Stop('The commit is stopped: its message has a secret in it. Write the message without the secret.');
  }
}

export async function demandReadyText({ repository, commit, settings, isCopy }) {
  if (!isCopy) return;
  const text = textOfRequest(repository, commit);
  const problems = problemsIn(text, settings);
  if (problems.length > 0) {
    throw new Stop(
      `The commit is stopped: its message becomes the text of the pull request, and it is not ready. ${problems.join(' ')} Write the message again with git commit --amend --cleanup=verbatim -F <a file outside the project>.`,
    );
  }
  await demandNoSecret(repository, settings, text);
}
