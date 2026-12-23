import { mkdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { linkOutOf, NOT_WRITABLE, whyNotWritable } from '../templates/shared/checks/places.mjs';

const MAY_BE_WRITTEN = [null, 'linked'];
const ADVICE = {
  outside:
    'An arrow is a link that leads out of the project, to something that other projects may use. Replace the link with a real file or folder in this project, for example a copy of what it points to. Never change what the link points to.',
  dangling: 'A link that points to nothing: create what it should point to, or remove the link.',
  shared: 'A hard link: replace the file with a copy of itself, so the other name is left alone.',
  protected: 'Write-protected: make the file or folder writable.',
};

function describe(project, { file, problem }) {
  const place = linkOutOf(project, file) ?? file;
  return problem === 'outside'
    ? `${place} -> ${readlinkSync(join(project, place))}`
    : `${place}${NOT_WRITABLE[problem]}`;
}

export function checkPlaces(project, files) {
  const problems = files
    .map((file) => ({ file, problem: whyNotWritable(project, join(project, file)) }))
    .filter(({ problem }) => !MAY_BE_WRITTEN.includes(problem));
  if (problems.length === 0) {
    return;
  }
  const names = [...new Set(problems.map((entry) => describe(project, entry)))];
  const advice = Object.keys(ADVICE)
    .filter((reason) => problems.some(({ problem }) => problem === reason))
    .map((reason) => ADVICE[reason]);
  throw new Error(
    `Nothing was changed. These files cannot be written safely:\n${names.map((name) => `  ${name}`).join('\n')}\n\nAsk the user before you change anything here.\n${advice.join('\n')}\nThen run this again.`,
  );
}

export function writeInside(project, files) {
  checkPlaces(
    project,
    files.map(({ file }) => file),
  );
  for (const { file, text } of files) {
    const path = join(project, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}
