import { askKinds } from './ask-kind.mjs';
import { dockerSandboxes } from './kinds/docker-sandboxes.mjs';
import { docker } from './kinds/docker.mjs';
import { podman } from './kinds/podman.mjs';
import { ownershipOf } from './ownership.mjs';
import { runningRows } from './running-rows.mjs';

export async function readRunningSandboxes(project) {
  const answers = await askKinds(project, [dockerSandboxes, docker, podman]);
  const isOfProject = ownershipOf(project);
  const found = await Promise.all(
    answers.flatMap(({ kind, boxes }) =>
      boxes.map(async (box) => ({ box, kind, isOurs: await isOfProject(box.folder) })),
    ),
  );
  return runningRows(answers, found);
}
