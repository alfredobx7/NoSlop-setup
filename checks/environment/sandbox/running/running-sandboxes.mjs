import { askKinds } from './ask-kind.mjs';
import { dockerSandboxes } from './kinds/docker-sandboxes.mjs';
import { docker } from './kinds/docker.mjs';
import { podman } from './kinds/podman.mjs';
import { ownershipOf } from './ownership.mjs';
import { runningRows } from './running-rows.mjs';

async function firstOwn(folders, isOfProject) {
  const answers = await Promise.all(folders.map(isOfProject));
  return folders.find((_, index) => answers[index]);
}

export async function readRunningSandboxes(project) {
  const answers = await askKinds(project, [dockerSandboxes, docker, podman]);
  const isOfProject = ownershipOf(project);
  const found = await Promise.all(
    answers.flatMap(({ kind, boxes }) =>
      boxes.map(async (box) => ({ box, kind, folder: await firstOwn(box.folders, isOfProject) })),
    ),
  );
  return runningRows(
    answers,
    found.filter(({ folder }) => folder),
  );
}
