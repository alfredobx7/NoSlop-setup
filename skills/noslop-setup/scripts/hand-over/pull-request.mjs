import { writeWhole } from '../../templates/shared/checks/files.mjs';
import { placeInMemory } from '../../templates/shared/checks/gatekeeper/memory.mjs';
import { compose } from '../../templates/shared/checks/pull-request/compose.mjs';
import { fileWithNewDesign } from '../../templates/shared/checks/pull-request/design-changes.mjs';
import { saveFindings } from '../../templates/shared/checks/pull-request/findings-issue.mjs';
import { canUseGh, linkFor, openWithGh, projectOn } from '../../templates/shared/checks/pull-request/github.mjs';
import { withoutSecrets } from '../../templates/shared/checks/pull-request/open.mjs';
import { readReceipt } from '../../templates/shared/checks/receipt.mjs';

const LOOK_YOURSELF = 'The code was written in a closed sandbox without a screen. Look at the page before you merge.';

export async function describeRequest(repository, settings, { commit, text, minor, protectedFiles }) {
  const remaining = await withoutSecrets(repository, settings, minor);
  const isNewDesign = settings.screenshots && fileWithNewDesign(repository, settings, `${commit}^`, commit);
  const screens = { rows: [], videos: [], reason: isNewDesign ? LOOK_YOURSELF : undefined };
  const receipt = { ...readReceipt(repository, repository.treeOf(commit)), lookAt: [] };
  return { title: text.title, body: compose(text.body, receipt, screens, { remaining, protectedFiles }), remaining };
}

export async function openRequest(repository, settings, { source, name, title, body, remaining }) {
  const bodyFile = placeInMemory(repository, 'handoff', `${name}.md`);
  writeWhole(bodyFile, body);
  const request = { project: projectOn(source), base: 'main', branch: name, title, body, bodyFile };
  if (!(await canUseGh(source.folder))) {
    const { link, hasBody } = linkFor(request);
    const missing = hasBody ? '' : `\nThe text is too long for a link. The user pastes it from ${bodyFile}.`;
    return `The branch is pushed. Give the user this link to open the pull request:\n${link}${missing}`;
  }
  const url = await openWithGh(source.folder, request);
  const ready = `The pull request is ready: ${url}\nIt has only the files of the project. Only the user merges it.`;
  if (settings.findingsIssue !== true) return ready;
  const issueFile = bodyFile.replace(/\.md$/, '-issue.md');
  const given = { project: request.project, url, findings: remaining, bodyFile: issueFile };
  const { issue, issueProblem } = await saveFindings(source.folder, given);
  return [
    ready,
    issue && `The minor findings that remain are saved in ${issue}`,
    issueProblem && `The issue with the minor findings is not saved: ${issueProblem}`,
  ]
    .filter(Boolean)
    .join('\n');
}
