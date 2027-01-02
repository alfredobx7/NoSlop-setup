import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sbx } from '../agents/sandbox.mjs';
import { outputOf } from '../results.mjs';
import { NotJudged, warn } from './stop.mjs';

const MOST_SECONDS = 300;
const BRIEF = new URL('brief.md', import.meta.url);
const NOTHING_ASKED = 'No description was given. Judge by the commit message what the task was.\n';

const FILL_FOLDER = `set -eu
umask 077
given=$(cat; echo .)
folder=$1 base=$2 commit=$3
mkdir "$folder" "$folder/code"
cd "$folder"
printf '%s' "\${given%.}" > given
lines=$(sed -n 1p given)
sed -n "2,$((lines + 1))p" given > brief.md
sed "1,$((lines + 1))d" given > task.md
rm given
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_NO_REPLACE_OBJECTS=1
export GIT_ALTERNATE_OBJECT_DIRECTORIES=/run/sandbox/source/.git/objects
export GIT_DIR="$folder/git" GIT_WORK_TREE="$folder/code"
git init --quiet --template=
mkdir -p "$GIT_DIR/info"
echo '* -text !eol !ident !filter !working-tree-encoding !diff' > "$GIT_DIR/info/attributes"
git log --max-count=1 --no-color --format='commit %H%nauthor %an%n%n%B' "$commit" > message.txt
git diff --text --no-ext-diff --no-textconv --no-color --no-renames "$base" "$commit" > change.diff
git read-tree "$commit"
git -c core.symlinks=false checkout-index --all
rm -rf "$GIT_DIR"`;

const STOP_PROGRAMS_AND_REMOVE = `for process in /proc/[0-9]*; do
  case "$(readlink "$process/cwd" 2>/dev/null)" in "$1" | "$1"/*) kill -9 "\${process#/proc/}" ;; esac
done
rm -rf "$1"`;

const toldAbout = (protectedFiles) =>
  protectedFiles.length === 0
    ? ''
    : `\n\nThe user has read and approved the change of these protected files:\n${protectedFiles.map((path) => `- ${path}`).join('\n')}\n`;

function textsFor({ asked, protectedFiles }) {
  const brief = readFileSync(BRIEF, 'utf8');
  const lines = brief.split('\n').length - 1;
  return `${lines}\n${brief}${asked ?? NOTHING_ASKED}${toldAbout(protectedFiles)}`;
}

async function fillFolder(facts, sandbox, folder) {
  const { mainCommit, commit, signal } = facts;
  const command = ['sh', '-c', FILL_FOLDER, 'sh', folder, mainCommit, commit];
  const limits = { mostSeconds: MOST_SECONDS, input: textsFor(facts), signal };
  const result = await sbx(['exec', '-i', sandbox.name, ...command], limits);
  if (result.exitCode !== 0 || result.startError) {
    throw new NotJudged(
      `Nothing was reviewed in the sandbox "${sandbox.name}": the files could not be put there. Look at the output, check that the sandbox can start and has git, and run the command again.`,
      outputOf(result),
    );
  }
}

async function removeFolder({ name }, folder) {
  const command = ['exec', name, 'sh', '-c', STOP_PROGRAMS_AND_REMOVE, 'sh', folder];
  const { exitCode } = await sbx(command, { mostSeconds: MOST_SECONDS });
  if (exitCode !== 0) {
    warn(`The folder ${folder} could not be removed from the sandbox "${name}". Remove it there.`);
  }
}

export async function withReviewFolder(facts, sandbox, work) {
  const folder = `/tmp/noslop-review-${randomUUID()}`;
  try {
    await fillFolder(facts, sandbox, folder);
    return await work({ ...sandbox, folder });
  } finally {
    await removeFolder(sandbox, folder);
  }
}
